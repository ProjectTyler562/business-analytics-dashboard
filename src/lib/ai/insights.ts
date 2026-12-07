import { createHash } from "node:crypto";
import { zodOutputFormat } from "@anthropic-ai/sdk/helpers/zod";
import { z } from "zod";
import { sql } from "@/lib/db";
import type { Filters } from "@/lib/filters";
import { getClient, MODEL } from "./client";
import { METRIC_DEFINITIONS, type Fact, type FactSheet } from "./facts";
import { fromApiUsage, type TokenUsage } from "./limits";
import { verifyText } from "./verify";

/**
 * "Generate insights": one structured request to Claude.
 *
 *   fact sheet (from SQL) ──► Claude ──► JSON insights ──► number check ──► UI
 *
 * Claude only sees the fact sheet, must answer in a fixed JSON shape, and
 * must cite the fact ids each insight relies on. The server then checks every
 * number it wrote. Results are cached by a hash of the facts, so asking again
 * about unchanged data is instant and free, and any data change (a new order,
 * an edited price) automatically produces a fresh analysis.
 */

/** Bump when the prompt or schema changes, so old cached answers aren't reused. */
const PROMPT_VERSION = 1;

export const InsightSchema = z.object({
  summary: z.string().describe("Two or three sentences: the overall story of this period, in plain English."),
  insights: z
    .array(
      z.object({
        type: z.enum(["trend", "problem", "opportunity"]),
        title: z.string().describe("Short headline, under 10 words."),
        detail: z.string().describe("Two to four sentences. Numbers copied exactly from the facts' display values."),
        metric_ids: z.array(z.string()).describe("Ids of the facts this insight relies on."),
        severity: z.enum(["low", "medium", "high"]).describe("How much attention the owner should pay to this."),
      }),
    )
    .describe("Three to six insights, most important first."),
});
type RawInsights = z.infer<typeof InsightSchema>;

export type CheckStatus = "verified" | "unverified";

export type Insight = {
  type: "trend" | "problem" | "opportunity";
  title: string;
  detail: string;
  severity: "low" | "medium" | "high";
  basedOn: Pick<Fact, "id" | "label" | "display">[];
  status: CheckStatus;
  /** Numbers in the text that don't match any fact. */
  unmatched: string[];
};

export type InsightsReport = {
  summary: { text: string; status: CheckStatus; unmatched: string[] };
  insights: Insight[];
  /** Insights removed because they cited no real facts. */
  dropped: number;
  factCount: number;
  notes: string[];
  model: string;
  generatedAt: string;
  cached: boolean;
};

const SYSTEM_PROMPT = `You are a business analyst for Northside Coffee & Tea, a small coffee and tea shop that sells in store and online. You are writing for the owner, who is not a data person.

You will receive a fact sheet as JSON: verified numbers from the shop's database for one period, with the previous period of equal length for comparison. Write a short analysis of trends, problems and opportunities.

Rules, all mandatory:
- Use ONLY numbers that appear in the fact sheet. Copy each number exactly as its "display" value shows it. Do not calculate new numbers (no differences, ratios, sums, averages or projections), and do not round to a different precision.
- Every insight must list in metric_ids the ids of the facts it relies on. Only use ids that exist in the fact sheet.
- Respect every entry in "notes". If there is no previous-period data, do not describe anything as growing or declining.
- The data says what happened, not why. Phrase any cause as a hypothesis ("may be", "worth checking whether"), never as fact.
- A "problem" is something getting worse or underperforming; an "opportunity" is a concrete, low-cost action the owner could take, tied to the facts.
- Plain English, no jargon, no markdown. Say "the previous period" rather than repeating its dates.
- Write 3 to 6 insights, most important first. Fewer, well-supported insights are better than many weak ones.`;

/** What gets sent to Claude: the facts plus definitions, nothing else. */
export function buildPrompt(sheet: FactSheet): string {
  return JSON.stringify({
    period: sheet.period,
    previous_period: sheet.previousPeriod,
    scope: sheet.scope,
    definitions: METRIC_DEFINITIONS,
    notes: sheet.notes,
    facts: sheet.facts.map(({ id, label, display }) => ({ id, label, display })),
  });
}

export function factsHash(sheet: FactSheet): string {
  return createHash("sha256")
    .update(JSON.stringify({ v: PROMPT_VERSION, model: MODEL, prompt: buildPrompt(sheet) }))
    .digest("hex");
}

/**
 * The guardrail step: link each insight to real facts and check its numbers.
 * Pure function, unit tested.
 */
export function checkInsights(raw: RawInsights, sheet: FactSheet): Pick<InsightsReport, "summary" | "insights" | "dropped"> {
  const byId = new Map(sheet.facts.map((f) => [f.id, f]));
  const known = sheet.facts.map((f) => ({ value: f.value, unit: f.unit }));

  const insights: Insight[] = [];
  let dropped = 0;
  for (const item of raw.insights) {
    const basedOn = [...new Set(item.metric_ids)].flatMap((id) => {
      const f = byId.get(id);
      return f ? [{ id: f.id, label: f.label, display: f.display }] : [];
    });
    // An insight that can't point at a single real fact isn't grounded in the data.
    if (basedOn.length === 0) {
      dropped++;
      continue;
    }
    const check = verifyText(`${item.title} ${item.detail}`, known);
    insights.push({
      type: item.type,
      title: item.title,
      detail: item.detail,
      severity: item.severity,
      basedOn,
      status: check.unmatched.length ? "unverified" : "verified",
      unmatched: check.unmatched,
    });
  }

  const summaryCheck = verifyText(raw.summary, known);
  return {
    summary: {
      text: raw.summary,
      status: summaryCheck.unmatched.length ? "unverified" : "verified",
      unmatched: summaryCheck.unmatched,
    },
    insights,
    dropped,
  };
}

export class AiOutputError extends Error {}

async function askClaude(
  sheet: FactSheet,
  onUsage?: (usage: TokenUsage) => void,
): Promise<{ raw: RawInsights; usage: TokenUsage }> {
  const response = await getClient().messages.parse({
    model: MODEL,
    max_tokens: 8000,
    system: SYSTEM_PROMPT,
    messages: [{ role: "user", content: buildPrompt(sheet) }],
    output_config: { format: zodOutputFormat(InsightSchema) },
  });
  // Report cost before checking the output: a rejected answer was still paid for.
  const usage = fromApiUsage(response.usage);
  onUsage?.(usage);
  if (response.stop_reason === "refusal") throw new AiOutputError("The AI declined to analyze this data.");
  if (response.stop_reason === "max_tokens") throw new AiOutputError("The AI's answer was cut off. Try again.");
  if (!response.parsed_output) throw new AiOutputError("The AI returned an answer in an unexpected format. Try again.");
  return {
    raw: response.parsed_output,
    usage,
  };
}

type CacheRow = { response_json: RawInsights; model: string; created_at: string };

export type GenerateOptions = {
  /** Skip the cache and ask Claude again. */
  refresh?: boolean;
  /** Runs only when Claude is about to be called, never on a cache hit. Throw to stop the call. */
  beforeCall?: () => Promise<void>;
  /** Receives the call's token usage, including for answers that are then rejected. */
  onUsage?: (usage: TokenUsage) => void;
};

export async function generateInsights(sheet: FactSheet, filters: Filters, opts: GenerateOptions = {}): Promise<InsightsReport> {
  const hash = factsHash(sheet);
  const finish = (raw: RawInsights, generatedAt: string, cached: boolean): InsightsReport => ({
    ...checkInsights(raw, sheet),
    factCount: sheet.facts.length,
    notes: sheet.notes,
    model: MODEL,
    generatedAt,
    cached,
  });

  // The cache is an optimization: if the table is unreachable we still answer.
  if (!opts.refresh) {
    try {
      const [hit] = await sql<CacheRow[]>`
        SELECT response_json, model, created_at::text FROM ai_insights
        WHERE facts_hash = ${hash} AND model = ${MODEL}
        ORDER BY created_at DESC LIMIT 1
      `;
      const parsed = hit && InsightSchema.safeParse(hit.response_json);
      if (hit && parsed?.success) return finish(parsed.data, hit.created_at, true);
    } catch (e) {
      console.error("AI cache read failed (continuing without cache):", e);
    }
  }

  await opts.beforeCall?.();
  const { raw, usage } = await askClaude(sheet, opts.onUsage);
  const generatedAt = new Date().toISOString();
  try {
    // Also an audit log: what we sent, what came back, and what it cost.
    await sql`
      INSERT INTO ai_insights (facts_hash, model, filter_snapshot, facts_json, response_json, input_tokens, output_tokens)
      VALUES (${hash}, ${MODEL}, ${sql.json(filters)}, ${sql.json(sheet)}, ${sql.json(raw)}, ${usage.input}, ${usage.output})
    `;
  } catch (e) {
    console.error("AI cache write failed (answer still returned):", e);
  }
  return finish(raw, generatedAt, false);
}
