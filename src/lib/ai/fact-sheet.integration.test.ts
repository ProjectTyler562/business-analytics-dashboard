/**
 * The AI's fact sheet must be built from real database numbers, the same
 * ones the dashboard shows. Read-only; skips itself without DATABASE_URL.
 */
import { afterAll, describe, expect, it } from "vitest";

const hasDb = Boolean(process.env.DATABASE_URL);

describe.skipIf(!hasDb)("fact sheet (database)", () => {
  afterAll(async () => {
    const { sql } = await import("@/lib/db");
    await sql.end();
  });

  it("matches the dashboard's own KPI and category queries", async () => {
    const { resolveFilters, getKpis, getCategoryBreakdown } = await import("@/lib/queries/dashboard");
    const { getFactSheet } = await import("./fact-sheet");
    const { filters, options } = await resolveFilters({});
    const [sheet, kpis, categories] = await Promise.all([
      getFactSheet(filters, options),
      getKpis(filters),
      getCategoryBreakdown(filters),
    ]);
    const fact = (id: string) => sheet.facts.find((f) => f.id === id)?.value;

    expect(sheet.sufficient).toBe(true);
    expect(fact("kpi.revenue")).toBeCloseTo(kpis.current.revenue, 2);
    expect(fact("kpi.orders")).toBe(kpis.current.orders);
    expect(fact("kpi.refundRate")).toBeCloseTo(kpis.current.refundRate, 2);
    for (const c of categories) expect(fact(`category.${c.id}.revenue`)).toBeCloseTo(c.revenue, 2);
    // Every fact is a real, finite number with a display string.
    expect(sheet.facts.every((f) => Number.isFinite(f.value) && f.display.length > 0)).toBe(true);
  });
});
