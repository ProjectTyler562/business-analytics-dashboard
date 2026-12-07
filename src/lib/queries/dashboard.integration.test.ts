/**
 * Cross-checks the SQL metric queries against a second, deliberately simple
 * implementation: fetch the raw rows and add them up in plain TypeScript.
 * If both agree, the SQL (joins, FILTERs, date bounds) is doing what the
 * metric definitions say.
 *
 * Read-only: it never changes data. Skips itself if DATABASE_URL isn't set.
 */
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import type { Filters } from "@/lib/filters";

const hasDb = Boolean(process.env.DATABASE_URL);

type Line = {
  orderId: number;
  customerId: number;
  date: string;
  status: string;
  channel: string;
  productId: number;
  categoryId: number;
  quantity: number;
  unitPrice: number;
  unitCost: number;
};

describe.skipIf(!hasDb)("dashboard queries (database)", () => {
  let db: typeof import("@/lib/db");
  let q: typeof import("./dashboard");
  let lines: Line[];
  let firstOrder: Map<number, string>;

  beforeAll(async () => {
    db = await import("@/lib/db");
    q = await import("./dashboard");
    lines = [
      ...(await db.sql<Line[]>`
        SELECT o.id AS "orderId", o.customer_id AS "customerId", o.order_date::text AS date,
               o.status, o.channel, oi.product_id AS "productId", p.category_id AS "categoryId",
               oi.quantity, oi.unit_price::float8 AS "unitPrice", oi.unit_cost::float8 AS "unitCost"
        FROM orders o JOIN order_items oi ON oi.order_id = o.id JOIN products p ON p.id = oi.product_id
      `),
    ];
    firstOrder = new Map();
    for (const l of lines) {
      if (l.status !== "completed") continue;
      const prev = firstOrder.get(l.customerId);
      if (!prev || l.date < prev) firstOrder.set(l.customerId, l.date);
    }
  });

  afterAll(async () => {
    await db?.sql.end({ timeout: 1 });
  });

  /** The plain-TypeScript version of every metric definition. */
  function expected(f: Filters) {
    const inScope = lines.filter(
      (l) =>
        l.date >= f.from &&
        l.date <= f.to &&
        (!f.categoryId || l.categoryId === f.categoryId) &&
        (!f.productId || l.productId === f.productId) &&
        (!f.channel || l.channel === f.channel),
    );
    const done = inScope.filter((l) => l.status === "completed");
    const refunded = inScope.filter((l) => l.status === "refunded");
    const customers = new Set(done.map((l) => l.customerId));
    return {
      revenue: done.reduce((s, l) => s + l.quantity * l.unitPrice, 0),
      orders: new Set(done.map((l) => l.orderId)).size,
      units: done.reduce((s, l) => s + l.quantity, 0),
      grossProfit: done.reduce((s, l) => s + l.quantity * (l.unitPrice - l.unitCost), 0),
      customers: customers.size,
      newCustomers: [...customers].filter((c) => {
        const d = firstOrder.get(c)!;
        return d >= f.from && d <= f.to;
      }).length,
      refundedOrders: new Set(refunded.map((l) => l.orderId)).size,
      settledOrders: new Set([...done, ...refunded].map((l) => l.orderId)).size,
    };
  }

  const base: Filters = {
    preset: "custom",
    from: "2026-01-01",
    to: "2026-06-30",
    categoryId: null,
    productId: null,
    channel: null,
  };
  const cases: [string, Filters][] = [
    ["no filters", base],
    ["category filter", { ...base, categoryId: 2 }],
    ["product filter", { ...base, productId: 22 }],
    ["channel filter", { ...base, channel: "in_store" }],
    ["all filters combined", { ...base, categoryId: 1, channel: "online" }],
    ["single day", { ...base, from: "2026-03-14", to: "2026-03-14" }],
    ["range with no data", { ...base, from: "2020-01-01", to: "2020-01-31" }],
  ];

  it.each(cases)("KPIs match the reference calculation (%s)", async (_, f) => {
    const { current } = await q.getKpis(f);
    const e = expected(f);
    expect(current.revenue).toBeCloseTo(e.revenue, 2);
    expect(current.grossProfit).toBeCloseTo(e.grossProfit, 2);
    expect(current.orders).toBe(e.orders);
    expect(current.units).toBe(e.units);
    expect(current.customers).toBe(e.customers);
    expect(current.newCustomers).toBe(e.newCustomers);
    expect(current.refundedOrders).toBe(e.refundedOrders);
    expect(current.settledOrders).toBe(e.settledOrders);
  });

  it("previous-period KPIs match the reference for the earlier range", async () => {
    const { previous, previousRange } = await q.getKpis(base);
    const e = expected({ ...base, ...previousRange });
    expect(previous.revenue).toBeCloseTo(e.revenue, 2);
    expect(previous.orders).toBe(e.orders);
  });

  it.each(cases)("trend buckets add up to the KPI totals (%s)", async (_, f) => {
    const [{ current }, trend] = await Promise.all([q.getKpis(f), q.getTrend(f)]);
    const sum = trend.current.reduce((s, p) => s + p.revenue, 0);
    expect(sum).toBeCloseTo(current.revenue, 2);
    // Every bucket is present, even empty ones, in date order.
    const dates = trend.current.map((p) => p.date);
    expect(dates).toEqual([...dates].sort());
    expect(new Set(dates).size).toBe(dates.length);
  });

  it("category breakdown adds up to total revenue", async () => {
    const [{ current, previous }, categories] = await Promise.all([q.getKpis(base), q.getCategoryBreakdown(base)]);
    expect(categories.reduce((s, c) => s + c.revenue, 0)).toBeCloseTo(current.revenue, 2);
    expect(categories.reduce((s, c) => s + c.previousRevenue, 0)).toBeCloseTo(previous.revenue, 2);
  });

  it("channel breakdown adds up to total revenue", async () => {
    const [{ current }, channels] = await Promise.all([q.getKpis(base), q.getChannelBreakdown(base)]);
    expect(channels.reduce((s, c) => s + c.revenue, 0)).toBeCloseTo(current.revenue, 2);
  });

  it("top products are sorted by revenue and respect the limit", async () => {
    const top = await q.getTopProducts(base, 5);
    expect(top).toHaveLength(5);
    const revenues = top.map((p) => p.revenue);
    expect(revenues).toEqual([...revenues].sort((a, b) => b - a));
  });

  it("finds the planted March 2026 refund spike", async () => {
    const march = await q.getKpis({ ...base, from: "2026-03-01", to: "2026-03-31" });
    expect(march.current.refundRate).toBeGreaterThan(march.previous.refundRate * 2);
  });
});
