import { describe, expect, it } from "vitest";
import type { Filters } from "@/lib/filters";
import { deriveKpis, EMPTY_RAW_KPIS, type RawKpis } from "@/lib/metrics";
import type { TrendPoint } from "@/lib/queries/dashboard";
import { buildFactSheet, describeScope, displayFor, type FactInputs } from "./facts";

const filters: Filters = { preset: "90d", from: "2026-09-02", to: "2026-11-30", categoryId: null, productId: null, channel: null };

const kpis = (raw: Partial<RawKpis>) => deriveKpis({ ...EMPTY_RAW_KPIS, ...raw });

const week = (date: string, revenue: number, days = 7): TrendPoint => ({
  date,
  revenue,
  orders: 10,
  grossProfit: revenue / 2,
  days,
  totalDays: 7,
});

function inputs(overrides: Partial<FactInputs> = {}): FactInputs {
  return {
    filters,
    scope: "All categories · All channels",
    kpis: {
      current: kpis({ revenue: 11000, orders: 400, grossProfit: 4400, settledOrders: 410, refundedOrders: 10 }),
      previous: kpis({ revenue: 10000, orders: 380, grossProfit: 4200, settledOrders: 400, refundedOrders: 20 }),
      previousRange: { from: "2026-06-04", to: "2026-09-01" },
    },
    trend: {
      granularity: "week",
      current: [
        week("2026-08-31", 300, 5), // partial at the start
        week("2026-09-07", 800),
        week("2026-09-14", 900),
        week("2026-09-21", 1000),
        week("2026-09-28", 1200),
        week("2026-11-30", 100, 1), // partial at the end
      ],
      previous: [],
    },
    categories: [
      { id: 1, name: "Coffee", revenue: 7000, previousRevenue: 6000, units: 900, grossProfit: 2800 },
      { id: 2, name: "Tea", revenue: 4000, previousRevenue: 4000, units: 500, grossProfit: 1600 },
    ],
    channels: [
      { channel: "in_store", revenue: 8000, orders: 300 },
      { channel: "online", revenue: 3000, orders: 100 },
    ],
    topProducts: [{ id: 7, name: "Latte", category: "Coffee", units: 300, revenue: 2500, previousRevenue: 2000, grossProfit: 1500 }],
    declining: [{ id: 9, name: "Chai", category: "Tea", units: 50, revenue: 300, previousRevenue: 600, grossProfit: 150 }],
    growing: [{ id: 7, name: "Latte", category: "Coffee", units: 300, revenue: 2500, previousRevenue: 2000, grossProfit: 1500 }],
    ...overrides,
  } as FactInputs;
}

const byId = (sheet: ReturnType<typeof buildFactSheet>) => Object.fromEntries(sheet.facts.map((f) => [f.id, f]));

describe("buildFactSheet", () => {
  it("includes KPIs, previous values and the change between them", () => {
    const f = byId(buildFactSheet(inputs()));
    expect(f["kpi.revenue"]).toMatchObject({ value: 11000, display: "$11,000" });
    expect(f["kpi.revenue.previous"].value).toBe(10000);
    expect(f["kpi.revenue.change_pct"]).toMatchObject({ value: 10, display: "+10.0%" });
    // Percentage metrics change in points, not percent.
    expect(f["kpi.grossMargin"].display).toBe("40.0%");
    expect(f["kpi.grossMargin.change_pp"]).toMatchObject({ value: -2, display: "−2.0 pts" });
  });

  it("adds category shares, channel shares and product movers", () => {
    const f = byId(buildFactSheet(inputs()));
    expect(f["category.1.share_pct"].display).toBe("63.6%");
    expect(f["category.2.change_pct"].display).toBe("0.0%");
    expect(f["channel.online.share_pct"].display).toBe("27.3%");
    expect(f["product.9.change_usd"].value).toBe(-300);
    expect(f["product.9.change_pct"].display).toBe("−50.0%");
    expect(f["product.7.rank"].value).toBe(1);
  });

  it("lists a product that is both top and growing only once", () => {
    const ids = buildFactSheet(inputs()).facts.map((f) => f.id);
    expect(ids.filter((id) => id === "product.7.revenue")).toHaveLength(1);
  });

  it("leaves partial weeks out of the trend and says so", () => {
    const sheet = buildFactSheet(inputs());
    const f = byId(sheet);
    expect(f["trend.best_week"].value).toBe(1200);
    expect(f["trend.worst_week"].value).toBe(800); // not the 100 from the 1-day stub
    expect(f["trend.early_avg"].value).toBe(850);
    expect(f["trend.late_avg"].value).toBe(1100);
    expect(sheet.notes.some((n) => n.includes("Partial weeks"))).toBe(true);
  });

  it("has no comparisons when there's no previous-period data", () => {
    const sheet = buildFactSheet(
      inputs({ kpis: { ...inputs().kpis, previous: kpis({}) } }),
    );
    expect(sheet.facts.some((f) => f.id.includes("change") || f.id.includes("previous"))).toBe(false);
    expect(sheet.notes.join(" ")).toMatch(/no period-over-period comparisons/);
  });

  it("flags too little data", () => {
    const few = inputs({ kpis: { ...inputs().kpis, current: kpis({ revenue: 50, orders: 3 }) } });
    expect(buildFactSheet(few).sufficient).toBe(false);
    expect(buildFactSheet(inputs()).sufficient).toBe(true);
  });

  it("never includes NaN or infinite values", () => {
    const sheet = buildFactSheet(inputs({ categories: [{ id: 3, name: "Pastries", revenue: 0, previousRevenue: 0, units: 0, grossProfit: 0 }] }));
    expect(sheet.facts.every((f) => Number.isFinite(f.value))).toBe(true);
    expect(byId(sheet)["category.3.change_pct"]).toBeUndefined(); // 0 -> 0 has no % change
  });
});

describe("displayFor", () => {
  it("shows cents only for small dollar amounts", () => {
    expect(displayFor(4.5, "usd")).toBe("$4.50");
    expect(displayFor(12345.6, "usd")).toBe("$12,346");
  });
});

describe("describeScope", () => {
  it("names the active filters", () => {
    const names = { categories: [{ id: 2, name: "Tea" }], products: [] };
    expect(describeScope({ categoryId: 2, productId: null, channel: "online" }, names)).toBe("Category: Tea · Channel: Online");
    expect(describeScope({ categoryId: null, productId: null, channel: null }, names)).toBe("All categories · All channels");
  });
});
