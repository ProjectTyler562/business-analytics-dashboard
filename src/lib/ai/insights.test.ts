import { beforeEach, describe, expect, it, vi } from "vitest";
import type { FactSheet } from "./facts";

// No real API calls or database writes in unit tests: both are mocked.
const parse = vi.fn();
vi.mock("./client", () => ({ MODEL: "test-model", getClient: () => ({ messages: { parse } }) }));

const sqlMock = vi.fn();
vi.mock("@/lib/db", () => ({ sql: Object.assign((...args: unknown[]) => sqlMock(...args), { json: (v: unknown) => v }) }));

const { AiOutputError, checkInsights, factsHash, generateInsights } = await import("./insights");

const sheet: FactSheet = {
  period: { from: "2026-09-02", to: "2026-11-30", label: "Sep 2 – Nov 30, 2026" },
  previousPeriod: { from: "2026-06-04", to: "2026-09-01", label: "Jun 4 – Sep 1, 2026" },
  scope: "All categories · All channels",
  facts: [
    { id: "kpi.revenue", label: "Revenue", value: 11000, unit: "usd", display: "$11,000" },
    { id: "kpi.revenue.change_pct", label: "Revenue change", value: 10, unit: "change_pct", display: "+10.0%" },
    { id: "product.9.change_pct", label: "Chai revenue change", value: -50, unit: "change_pct", display: "−50.0%" },
  ],
  notes: [],
  sufficient: true,
};

const filters = { preset: "90d", from: sheet.period.from, to: sheet.period.to, categoryId: null, productId: null, channel: null } as const;

const raw = {
  summary: "Revenue reached $11,000, up 10.0% on the previous period.",
  insights: [
    { type: "trend", title: "Sales are growing", detail: "Revenue rose +10.0% to $11,000.", metric_ids: ["kpi.revenue", "kpi.revenue.change_pct"], severity: "medium" },
    { type: "problem", title: "Chai is slipping", detail: "Chai revenue fell 50.0%, losing about $450.", metric_ids: ["product.9.change_pct"], severity: "high" },
    { type: "opportunity", title: "Invented insight", detail: "Customers love scones.", metric_ids: ["made.up"], severity: "low" },
  ],
} as const;

describe("checkInsights", () => {
  it("links insights to facts, flags unmatched numbers and drops ungrounded insights", () => {
    const out = checkInsights(structuredClone(raw) as never, sheet);
    expect(out.summary.status).toBe("verified");
    expect(out.dropped).toBe(1);
    expect(out.insights).toHaveLength(2);
    expect(out.insights[0]).toMatchObject({ status: "verified", unmatched: [] });
    expect(out.insights[0].basedOn.map((f) => f.display)).toEqual(["$11,000", "+10.0%"]);
    // "$450" isn't a fact: the model did its own arithmetic, so it's labeled.
    expect(out.insights[1]).toMatchObject({ status: "unverified", unmatched: ["$450"] });
  });
});

describe("factsHash", () => {
  it("changes when the data changes", () => {
    const changed = { ...sheet, facts: [{ ...sheet.facts[0], display: "$11,001", value: 11001 }, ...sheet.facts.slice(1)] };
    expect(factsHash(sheet)).toBe(factsHash(structuredClone(sheet)));
    expect(factsHash(changed)).not.toBe(factsHash(sheet));
  });
});

describe("generateInsights", () => {
  beforeEach(() => {
    parse.mockReset();
    sqlMock.mockReset();
  });

  const reply = (over: object = {}) => ({
    stop_reason: "end_turn",
    parsed_output: structuredClone(raw),
    usage: { input_tokens: 1000, output_tokens: 500 },
    ...over,
  });

  it("calls the model on a cache miss and stores the result", async () => {
    sqlMock.mockResolvedValueOnce([]).mockResolvedValueOnce([]);
    parse.mockResolvedValue(reply());
    const report = await generateInsights(sheet, filters);
    expect(report.cached).toBe(false);
    expect(report.insights).toHaveLength(2);
    expect(parse).toHaveBeenCalledOnce();
    expect(sqlMock).toHaveBeenCalledTimes(2); // cache read + audit insert
  });

  it("reuses a cached answer without calling the model", async () => {
    sqlMock.mockResolvedValueOnce([{ response_json: raw, model: "test-model", created_at: "2026-12-01 10:00:00+00" }]);
    const report = await generateInsights(sheet, filters);
    expect(report.cached).toBe(true);
    expect(parse).not.toHaveBeenCalled();
  });

  it("still answers when the cache table is unavailable", async () => {
    const quiet = vi.spyOn(console, "error").mockImplementation(() => {});
    sqlMock.mockRejectedValue(new Error("relation ai_insights does not exist"));
    parse.mockResolvedValue(reply());
    const report = await generateInsights(sheet, filters);
    expect(report.insights).toHaveLength(2);
    quiet.mockRestore();
  });

  it.each([
    ["refusal", { stop_reason: "refusal" }],
    ["truncated output", { stop_reason: "max_tokens" }],
    ["unparseable output", { parsed_output: null }],
  ])("turns %s into a clear error", async (_, over) => {
    sqlMock.mockResolvedValue([]);
    parse.mockResolvedValue(reply(over));
    await expect(generateInsights(sheet, filters)).rejects.toBeInstanceOf(AiOutputError);
  });
});
