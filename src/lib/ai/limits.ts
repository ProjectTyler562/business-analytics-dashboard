import { createHash } from "node:crypto";
import { sql } from "@/lib/db";
import { MODEL } from "./client";

/**
 * Rate limits and a daily cost cap for the AI features.
 *
 * Vercel runs the app as short-lived serverless functions, so nothing can be
 * counted in memory. Every AI call is recorded in the ai_usage table instead
 * (see db/migrations/003_ai_usage.sql), and the limits are checked against it.
 *
 * Order of events for one AI call:
 *   1. reserve: check the limits and, if allowed, insert a row (in one transaction)
 *   2. call Claude
 *   3. save: write the real token counts and cost onto that row
 * Cached insights skip all three, so they're free and unlimited.
 */

export const LIMITS = {
  /** Per visitor: a short burst... */
  burst: { max: 6, windowMinutes: 10 },
  /** ...and a ceiling for the whole day (UTC). */
  perDay: 30,
  /** Shared by everyone, in US dollars per UTC day. Override with AI_DAILY_BUDGET_USD. */
  defaultBudgetUsd: 5,
} as const;

export type AiKind = "insights" | "ask";

export type TokenUsage = { input: number; output: number; cacheWrite: number; cacheRead: number };

export const NO_USAGE: TokenUsage = { input: 0, output: 0, cacheWrite: 0, cacheRead: 0 };

/** US dollars per million tokens (list price). Add a row when MODEL changes. */
export const PRICES_PER_MTOK: Record<string, { input: number; output: number; cacheWrite: number; cacheRead: number }> = {
  "claude-opus-5-5": { input: 4, output: 20, cacheWrite: 5, cacheRead: 0.2 },
};

export function costUsd(usage: TokenUsage, model: string = MODEL): number {
  const price = PRICES_PER_MTOK[model];
  // An unpriced model is a bug: count it at a deliberately high rate so the cap still bites.
  if (!price) return ((usage.input + usage.cacheWrite + usage.cacheRead) * 15 + usage.output * 75) / 1_000_000;
  return (
    (usage.input * price.input +
      usage.output * price.output +
      usage.cacheWrite * price.cacheWrite +
      usage.cacheRead * price.cacheRead) /
    1_000_000
  );
}

/** Read the daily budget from the environment. 0 pauses new AI calls; anything invalid uses the default. */
export function budgetUsd(env: Record<string, string | undefined> = process.env): number {
  const raw = env.AI_DAILY_BUDGET_USD?.trim();
  if (!raw) return LIMITS.defaultBudgetUsd;
  const n = Number(raw);
  return Number.isFinite(n) && n >= 0 ? n : LIMITS.defaultBudgetUsd;
}

/**
 * Identify a visitor without storing their IP address: a shortened hash of it.
 * On Vercel, x-forwarded-for is set by the platform, so it can't be spoofed
 * to dodge the limit. Locally there's no proxy and everyone shares "unknown".
 */
export function clientKey(headers: Pick<Headers, "get">): string {
  const ip = headers.get("x-forwarded-for")?.split(",")[0]?.trim() || headers.get("x-real-ip")?.trim() || "unknown";
  return createHash("sha256").update(`northside-ai:${ip}`).digest("hex").slice(0, 32);
}

export type UsageSnapshot = {
  /** This visitor's calls in the burst window, and when the oldest of them was made. */
  recent: number;
  oldestRecentAt: Date | null;
  /** This visitor's calls today (UTC). */
  today: number;
  /** Everyone's estimated spend today (UTC), in dollars. */
  spentToday: number;
};

export type Decision = { ok: true } | { ok: false; reason: "burst" | "daily" | "budget"; message: string };

const plural = (n: number, word: string) => `${n} ${word}${n === 1 ? "" : "s"}`;

/** Pure decision, so every rule can be tested without a database. */
export function decide(usage: UsageSnapshot, budget: number, now: Date = new Date()): Decision {
  if (usage.spentToday >= budget) {
    return {
      ok: false,
      reason: "budget",
      message:
        "New AI analyses are paused for today because this demo has reached its daily AI budget. They'll be back after midnight UTC. Saved analyses and the rest of the dashboard still work.",
    };
  }
  if (usage.today >= LIMITS.perDay) {
    return {
      ok: false,
      reason: "daily",
      message: `You've used all ${LIMITS.perDay} AI requests for today. They reset at midnight UTC. Saved analyses and the rest of the dashboard still work.`,
    };
  }
  if (usage.recent >= LIMITS.burst.max) {
    const windowMs = LIMITS.burst.windowMinutes * 60_000;
    const freeAt = (usage.oldestRecentAt?.getTime() ?? now.getTime()) + windowMs;
    const minutes = Math.min(LIMITS.burst.windowMinutes, Math.max(1, Math.ceil((freeAt - now.getTime()) / 60_000)));
    return {
      ok: false,
      reason: "burst",
      message: `That's a lot of AI requests in a short time. Please wait about ${plural(minutes, "minute")} and try again.`,
    };
  }
  return { ok: true };
}

/** Thrown when a limit stops a call. Its message is safe to show to the user. */
export class AiLimitError extends Error {}

/**
 * Check the limits and, if allowed, record a reservation row. The advisory
 * lock makes one visitor's simultaneous requests queue up here, so they can't
 * all pass the check before any of them is counted.
 *
 * Known limit: different visitors aren't serialized against each other, so
 * the shared budget can be overshot by roughly one call per visitor arriving
 * at the same moment. Each call costs cents, so the cap is still effective.
 */
export async function reserveAiCall(kind: AiKind, key: string): Promise<{ ok: true; id: number } | { ok: false; message: string }> {
  return sql.begin(async (tx) => {
    await tx`SELECT pg_advisory_xact_lock(hashtext(${`ai_usage:${key}`}))`;
    const [row] = await tx<{ recent: number; oldest_recent: Date | null; today: number; spent_today: string }[]>`
      SELECT
        (SELECT count(*)::int FROM ai_usage
          WHERE client_key = ${key} AND created_at > now() - make_interval(mins => ${LIMITS.burst.windowMinutes})) AS recent,
        (SELECT min(created_at) FROM ai_usage
          WHERE client_key = ${key} AND created_at > now() - make_interval(mins => ${LIMITS.burst.windowMinutes})) AS oldest_recent,
        (SELECT count(*)::int FROM ai_usage
          WHERE client_key = ${key} AND created_at >= date_trunc('day', now(), 'UTC')) AS today,
        (SELECT coalesce(sum(cost_usd), 0)::text FROM ai_usage
          WHERE created_at >= date_trunc('day', now(), 'UTC')) AS spent_today
    `;
    const decision = decide(
      {
        recent: row.recent,
        oldestRecentAt: row.oldest_recent ? new Date(row.oldest_recent) : null,
        today: row.today,
        spentToday: Number(row.spent_today),
      },
      budgetUsd(),
    );
    if (!decision.ok) return { ok: false as const, message: decision.message };

    const [inserted] = await tx<{ id: number }[]>`
      INSERT INTO ai_usage (kind, client_key, model) VALUES (${kind}, ${key}, ${MODEL}) RETURNING id
    `;
    return { ok: true as const, id: inserted.id };
  });
}

/** Write the real cost onto a reservation. Never throws: the user already has their answer. */
export async function recordAiUsage(id: number, usage: TokenUsage): Promise<void> {
  try {
    await sql`
      UPDATE ai_usage SET
        input_tokens = ${usage.input},
        output_tokens = ${usage.output},
        cache_write_tokens = ${usage.cacheWrite},
        cache_read_tokens = ${usage.cacheRead},
        cost_usd = ${costUsd(usage).toFixed(6)}
      WHERE id = ${id}
    `;
  } catch (e) {
    console.error("Recording AI usage failed:", e);
  }
}

/**
 * One AI request's meter: reserve before calling Claude, add usage from each
 * response (a question can take several rounds), save once at the end, also
 * after a failure, since a failed call can still have cost tokens.
 */
export function createMeter(kind: AiKind, key: string) {
  let id: number | null = null;
  const total: TokenUsage = { ...NO_USAGE };
  return {
    async reserve() {
      const r = await reserveAiCall(kind, key);
      if (!r.ok) throw new AiLimitError(r.message);
      id = r.id;
    },
    add(usage: TokenUsage) {
      total.input += usage.input;
      total.output += usage.output;
      total.cacheWrite += usage.cacheWrite;
      total.cacheRead += usage.cacheRead;
    },
    async save() {
      if (id !== null) await recordAiUsage(id, total);
    },
  };
}

/** Convert the SDK's usage object (cache fields may be null) to ours. */
export function fromApiUsage(u: {
  input_tokens: number;
  output_tokens: number;
  cache_creation_input_tokens?: number | null;
  cache_read_input_tokens?: number | null;
}): TokenUsage {
  return {
    input: u.input_tokens,
    output: u.output_tokens,
    cacheWrite: u.cache_creation_input_tokens ?? 0,
    cacheRead: u.cache_read_input_tokens ?? 0,
  };
}
