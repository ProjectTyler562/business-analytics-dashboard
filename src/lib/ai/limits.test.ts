import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { MODEL } from "./client";
import { budgetUsd, clientKey, costUsd, decide, LIMITS, NO_USAGE, PRICES_PER_MTOK, type UsageSnapshot } from "./limits";

// The pure rules below need no database; the action tests mock it.
const db = vi.hoisted(() => ({ sql: Object.assign(vi.fn(), { begin: vi.fn(), json: vi.fn() }) }));
vi.mock("@/lib/db", () => db);

const ai = vi.hoisted(() => ({ generateInsights: vi.fn(), askData: vi.fn(), getFactSheet: vi.fn() }));
vi.mock("@/lib/ai/insights", async (orig) => ({ ...(await orig<object>()), generateInsights: ai.generateInsights }));
vi.mock("@/lib/ai/ask", async (orig) => ({ ...(await orig<object>()), askData: ai.askData }));
vi.mock("@/lib/ai/fact-sheet", () => ({ getFactSheet: ai.getFactSheet }));
vi.mock("@/lib/queries/dashboard", () => ({ resolveFilters: vi.fn(async () => ({ filters: {}, options: {} })) }));
vi.mock("next/headers", () => ({ headers: vi.fn(async () => new Headers({ "x-forwarded-for": "203.0.113.7" })) }));

describe("costUsd", () => {
  it("has a price for the model the app uses", () => {
    expect(PRICES_PER_MTOK[MODEL]).toBeDefined();
  });

  it("prices each kind of token at the model's list price", () => {
    // Opus 5.5: $4 in, $20 out, $5 cache write, $0.20 cache read per million.
    expect(costUsd({ input: 1_000_000, output: 0, cacheWrite: 0, cacheRead: 0 }, "claude-opus-5-5")).toBeCloseTo(4);
    expect(costUsd({ input: 0, output: 1_000_000, cacheWrite: 0, cacheRead: 0 }, "claude-opus-5-5")).toBeCloseTo(20);
    expect(costUsd({ input: 0, output: 0, cacheWrite: 1_000_000, cacheRead: 1_000_000 }, "claude-opus-5-5")).toBeCloseTo(5.2);
    // A typical insights call: ~6K in, ~3K out = about 8 cents.
    expect(costUsd({ input: 6000, output: 3000, cacheWrite: 0, cacheRead: 0 }, "claude-opus-5-5")).toBeCloseTo(0.084);
  });

  it("errs on the high side for a model with no price", () => {
    const usage = { input: 1000, output: 1000, cacheWrite: 0, cacheRead: 0 };
    expect(costUsd(usage, "unknown-model")).toBeGreaterThan(costUsd(usage, "claude-opus-5-5"));
  });

  it("is zero for no usage", () => {
    expect(costUsd(NO_USAGE)).toBe(0);
  });
});

describe("budgetUsd", () => {
  it("defaults when unset, blank or invalid", () => {
    expect(budgetUsd({})).toBe(LIMITS.defaultBudgetUsd);
    expect(budgetUsd({ AI_DAILY_BUDGET_USD: " " })).toBe(LIMITS.defaultBudgetUsd);
    expect(budgetUsd({ AI_DAILY_BUDGET_USD: "lots" })).toBe(LIMITS.defaultBudgetUsd);
    expect(budgetUsd({ AI_DAILY_BUDGET_USD: "-3" })).toBe(LIMITS.defaultBudgetUsd);
  });

  it("reads a dollar amount, and 0 means paused", () => {
    expect(budgetUsd({ AI_DAILY_BUDGET_USD: "12.5" })).toBe(12.5);
    expect(budgetUsd({ AI_DAILY_BUDGET_USD: "0" })).toBe(0);
  });
});

describe("clientKey", () => {
  const key = (h: Record<string, string>) => clientKey(new Headers(h));

  it("never contains the IP address itself", () => {
    const k = key({ "x-forwarded-for": "203.0.113.7" });
    expect(k).toMatch(/^[0-9a-f]{32}$/);
    expect(k).not.toContain("203");
  });

  it("uses the first x-forwarded-for address, then x-real-ip", () => {
    expect(key({ "x-forwarded-for": "203.0.113.7, 10.0.0.1" })).toBe(key({ "x-forwarded-for": "203.0.113.7" }));
    expect(key({ "x-real-ip": "203.0.113.7" })).toBe(key({ "x-forwarded-for": "203.0.113.7" }));
    expect(key({ "x-forwarded-for": "203.0.113.8" })).not.toBe(key({ "x-forwarded-for": "203.0.113.7" }));
  });

  it("groups requests with no address under one key", () => {
    expect(key({})).toBe(key({ "x-forwarded-for": "" }));
  });
});

describe("decide", () => {
  const now = new Date("2026-12-04T12:00:00Z");
  const fresh: UsageSnapshot = { recent: 0, oldestRecentAt: null, today: 0, spentToday: 0 };

  it("allows a visitor under every limit", () => {
    expect(decide({ ...fresh, recent: LIMITS.burst.max - 1, today: LIMITS.perDay - 1, spentToday: 4.99 }, 5, now)).toEqual({ ok: true });
  });

  it("stops a burst and says roughly how long to wait", () => {
    const oldest = new Date(now.getTime() - 7 * 60_000); // frees up in 3 minutes
    const d = decide({ ...fresh, recent: LIMITS.burst.max, oldestRecentAt: oldest, today: LIMITS.burst.max }, 5, now);
    expect(d).toMatchObject({ ok: false, reason: "burst" });
    expect(!d.ok && d.message).toContain("about 3 minutes");
  });

  it("never asks for less than a minute", () => {
    const oldest = new Date(now.getTime() - 9.9 * 60_000);
    const d = decide({ ...fresh, recent: LIMITS.burst.max, oldestRecentAt: oldest }, 5, now);
    expect(!d.ok && d.message).toContain("about 1 minute and");
  });

  it("stops a visitor who has used today's allowance", () => {
    expect(decide({ ...fresh, today: LIMITS.perDay }, 5, now)).toMatchObject({ ok: false, reason: "daily" });
  });

  it("pauses everyone once today's spend reaches the budget, and says the rest still works", () => {
    const d = decide({ ...fresh, spentToday: 5 }, 5, now);
    expect(d).toMatchObject({ ok: false, reason: "budget" });
    expect(!d.ok && d.message).toMatch(/midnight UTC.*rest of the dashboard still work/);
  });

  it("treats a budget of 0 as paused", () => {
    expect(decide(fresh, 0, now)).toMatchObject({ ok: false, reason: "budget" });
  });
});

describe("AI actions", () => {
  // A fake transaction: the first query is the advisory lock, the second the usage counts.
  function mockUsage(snapshot: { recent?: number; today?: number; spent_today?: string }) {
    const tx = vi.fn();
    tx.mockResolvedValueOnce([]);
    tx.mockResolvedValueOnce([{ recent: 0, oldest_recent: null, today: 0, spent_today: "0", ...snapshot }]);
    tx.mockResolvedValueOnce([{ id: 42 }]);
    db.sql.begin.mockImplementation(async (fn: (t: typeof tx) => unknown) => fn(tx));
    db.sql.mockResolvedValue([]);
    return tx;
  }

  beforeEach(() => {
    vi.stubEnv("ANTHROPIC_API_KEY", "test-key");
    ai.getFactSheet.mockResolvedValue({ sufficient: true, facts: [] });
  });
  afterEach(() => {
    vi.unstubAllEnvs();
    vi.clearAllMocks();
  });

  it("a cached insight never touches the limits", async () => {
    ai.generateInsights.mockResolvedValue({ cached: true });
    const { generateInsightsAction } = await import("@/lib/actions/ai");
    await expect(generateInsightsAction({})).resolves.toMatchObject({ status: "ok" });
    expect(db.sql.begin).not.toHaveBeenCalled();
    expect(db.sql).not.toHaveBeenCalled();
  });

  it("a new insight is reserved before Claude is called and its cost recorded after", async () => {
    mockUsage({});
    ai.generateInsights.mockImplementation(async (_s, _f, opts) => {
      await opts.beforeCall();
      opts.onUsage({ input: 6000, output: 3000, cacheWrite: 0, cacheRead: 0 });
      return { cached: false };
    });
    const { generateInsightsAction } = await import("@/lib/actions/ai");
    await expect(generateInsightsAction({})).resolves.toMatchObject({ status: "ok" });
    expect(db.sql.begin).toHaveBeenCalledOnce();
    // The UPDATE that writes the real cost onto reservation 42.
    const update = db.sql.mock.calls.at(-1)!;
    expect(update.join(" ")).toContain("UPDATE ai_usage");
    expect(update).toContain(42);
    expect(update).toContain("0.084000");
  });

  it("a limited insight returns a friendly notice", async () => {
    mockUsage({ spent_today: "999" });
    ai.generateInsights.mockImplementation(async (_s, _f, opts) => {
      await opts.beforeCall();
      throw new Error("Claude should not be called");
    });
    const { generateInsightsAction } = await import("@/lib/actions/ai");
    const result = await generateInsightsAction({});
    expect(result).toMatchObject({ status: "limited" });
    expect(result.status !== "ok" && result.message).toContain("paused for today");
  });

  it("a limited question never reaches Claude", async () => {
    mockUsage({ recent: LIMITS.burst.max });
    const { askDataAction } = await import("@/lib/actions/ai");
    await expect(askDataAction({}, "How were sales?")).resolves.toMatchObject({ status: "limited" });
    expect(ai.askData).not.toHaveBeenCalled();
  });

  it("an invalid question is refused before any limit is spent", async () => {
    const { askDataAction } = await import("@/lib/actions/ai");
    await expect(askDataAction({}, "")).resolves.toMatchObject({ status: "error" });
    expect(db.sql.begin).not.toHaveBeenCalled();
  });
});
