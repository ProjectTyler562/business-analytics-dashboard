/**
 * Full retest against the database (Stage 5, step 3).
 *
 * 1. Every dashboard number is recomputed with a second, deliberately plain
 *    SQL query (no FILTER clauses, NULL-parameter scoping, exact cents) and
 *    compared with what the app shows, for many filter combinations.
 * 2. The record screens (lists, search, sort, paging, detail pages) are
 *    checked the same way.
 * 3. The Server Actions that save and delete are run for real, then the
 *    database is inspected directly.
 *
 * Part 3 writes to the database. It only touches rows it creates (SKUs
 * starting ZZTEST-, emails at example.test), dated 2025-06-20, a day no other
 * test file reads, and it removes them afterwards. Everything lives in one
 * file because Vitest runs a file's tests one at a time, so the writes can't
 * land in the middle of a comparison. Skips itself without DATABASE_URL.
 */
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import type { Filters } from "@/lib/filters";

const hasDb = Boolean(process.env.DATABASE_URL);

// The actions call these after saving; outside Next they need stand-ins.
class Redirected extends Error {
  constructor(public url: string) {
    super(`redirect ${url}`);
  }
}
vi.mock("next/cache", () => ({ revalidatePath: vi.fn() }));
vi.mock("next/navigation", () => ({
  redirect: (url: string) => {
    throw new Redirected(url);
  },
}));

type Sql = typeof import("@/lib/db").sql;
let sql: Sql;

/** Money from the app (float) and from the reference (exact cents) compared in cents. */
const cents = (v: number) => Math.round(v * 100);

describe.skipIf(!hasDb)("full retest against SQL", () => {
  let dash: typeof import("@/lib/queries/dashboard");
  let rec: typeof import("@/lib/queries/records");

  beforeAll(async () => {
    sql = (await import("@/lib/db")).sql;
    dash = await import("@/lib/queries/dashboard");
    rec = await import("@/lib/queries/records");
  });

  afterAll(async () => {
    await sql?.end({ timeout: 1 });
  });

  // -------------------------------------------------------------------------
  // Reference queries
  // -------------------------------------------------------------------------
  type Range = { from: string; to: string };
  type Scope = Pick<Filters, "categoryId" | "productId" | "channel">;

  /** Scope written a different way from the app: NULL parameters, not optional fragments. */
  const scopeRef = (s: Scope) => sql`
    (${s.categoryId}::int IS NULL OR p.category_id = ${s.categoryId}::int)
    AND (${s.productId}::int IS NULL OR p.id = ${s.productId}::int)
    AND (${s.channel}::text IS NULL OR o.channel = ${s.channel}::text)
  `;

  /** Line items in range and scope, with a given set of order statuses. */
  const linesRef = (r: Range, s: Scope, statuses: string[]) => sql`
    SELECT o.id AS order_id, o.customer_id, o.order_date, o.status, o.channel,
           p.id AS product_id, p.category_id, oi.quantity AS q, oi.unit_price AS up, oi.unit_cost AS uc
    FROM order_items oi
    JOIN orders o   ON o.id = oi.order_id
    JOIN products p ON p.id = oi.product_id
    WHERE o.order_date >= ${r.from}::date AND o.order_date <= ${r.to}::date
      AND o.status = ANY(${statuses}::text[])
      AND ${scopeRef(s)}
  `;

  async function previousRef(r: Range): Promise<Range> {
    const [row] = await sql<{ from: string; to: string }[]>`
      SELECT (${r.from}::date - (${r.to}::date - ${r.from}::date + 1))::text AS from,
             (${r.from}::date - 1)::text AS to
    `;
    return row;
  }

  async function kpisRef(r: Range, s: Scope) {
    const [row] = await sql<
      {
        revenue: string;
        orders: number;
        units: number;
        grossProfit: string;
        customers: number;
        newCustomers: number;
        refundedOrders: number;
        refundedRevenue: string;
        settledOrders: number;
      }[]
    >`
      WITH c AS (${linesRef(r, s, ["completed"])}),
           rf AS (${linesRef(r, s, ["refunded"])}),
           buyers AS (SELECT DISTINCT customer_id FROM c)
      SELECT
        (SELECT coalesce(sum(q * up), 0) * 100 FROM c)::bigint::text               AS revenue,
        (SELECT count(*) FROM (SELECT DISTINCT order_id FROM c) x)::int             AS orders,
        (SELECT coalesce(sum(q), 0) FROM c)::int                                    AS units,
        (SELECT coalesce(sum(q * (up - uc)), 0) * 100 FROM c)::bigint::text         AS "grossProfit",
        (SELECT count(*) FROM buyers)::int                                          AS customers,
        -- New: bought in range, and never completed an order before it.
        (SELECT count(*) FROM buyers b WHERE NOT EXISTS (
           SELECT 1 FROM orders o2
           WHERE o2.customer_id = b.customer_id AND o2.status = 'completed' AND o2.order_date < ${r.from}::date
        ))::int                                                                     AS "newCustomers",
        (SELECT count(*) FROM (SELECT DISTINCT order_id FROM rf) x)::int            AS "refundedOrders",
        (SELECT coalesce(sum(q * up), 0) * 100 FROM rf)::bigint::text               AS "refundedRevenue",
        (SELECT count(*) FROM (SELECT order_id FROM c UNION SELECT order_id FROM rf) x)::int AS "settledOrders"
    `;
    return row;
  }

  async function trendRef(r: Range, s: Scope, g: string) {
    return sql<{ date: string; days: number; totalDays: number; revenue: string; orders: number; grossProfit: string }[]>`
      WITH days AS (
        SELECT d::date AS day FROM generate_series(${r.from}::date, ${r.to}::date, interval '1 day') d
      ),
      b AS (
        SELECT date_trunc(${g}::text, day::timestamp)::date AS bucket, count(*)::int AS days
        FROM days GROUP BY 1
      ),
      c AS (${linesRef(r, s, ["completed"])}),
      t AS (
        SELECT date_trunc(${g}::text, order_date::timestamp)::date AS bucket,
               sum(q * up) AS rev, count(DISTINCT order_id) AS n, sum(q * (up - uc)) AS gp
        FROM c GROUP BY 1
      )
      SELECT b.bucket::text AS date, b.days,
             ((b.bucket + ('1 ' || ${g}::text)::interval)::date - b.bucket)::int AS "totalDays",
             (coalesce(t.rev, 0) * 100)::bigint::text AS revenue,
             coalesce(t.n, 0)::int AS orders,
             (coalesce(t.gp, 0) * 100)::bigint::text AS "grossProfit"
      FROM b LEFT JOIN t USING (bucket)
      ORDER BY b.bucket
    `;
  }

  /** Per-group revenue now and in the previous period, ordered and filtered in SQL. */
  async function groupedRef(
    by: "category" | "product",
    r: Range,
    prev: Range,
    s: Scope,
    pick: "all" | "top" | "declining" | "growing",
    limit: number,
  ) {
    const key = by === "category" ? sql`category_id` : sql`product_id`;
    const named =
      by === "category"
        ? sql`SELECT id, name, NULL::text AS category FROM categories`
        : sql`SELECT p.id, p.name, c.name AS category FROM products p JOIN categories c ON c.id = p.category_id`;
    const where = {
      all: sql`true`,
      top: sql`coalesce(cur.units, 0) > 0`,
      declining: sql`coalesce(cur.rev, 0) < coalesce(prv.rev, 0)`,
      growing: sql`coalesce(cur.rev, 0) > coalesce(prv.rev, 0)`,
    }[pick];
    const order = {
      all: sql`coalesce(cur.rev, 0) DESC, g.name`,
      top: sql`coalesce(cur.rev, 0) DESC, g.name`,
      declining: sql`coalesce(cur.rev, 0) - coalesce(prv.rev, 0), g.name`,
      growing: sql`coalesce(prv.rev, 0) - coalesce(cur.rev, 0), g.name`,
    }[pick];
    return sql<{ id: number; name: string; category: string | null; revenue: string; previousRevenue: string; units: number; grossProfit: string }[]>`
      WITH cur AS (
        SELECT ${key} AS id, sum(q * up) AS rev, sum(q) AS units, sum(q * (up - uc)) AS gp
        FROM (${linesRef(r, s, ["completed"])}) l GROUP BY 1
      ),
      prv AS (
        SELECT ${key} AS id, sum(q * up) AS rev
        FROM (${linesRef(prev, s, ["completed"])}) l GROUP BY 1
      )
      SELECT g.id, g.name, g.category,
             (coalesce(cur.rev, 0) * 100)::bigint::text AS revenue,
             (coalesce(prv.rev, 0) * 100)::bigint::text AS "previousRevenue",
             coalesce(cur.units, 0)::int AS units,
             (coalesce(cur.gp, 0) * 100)::bigint::text AS "grossProfit"
      FROM (${named}) g
      LEFT JOIN cur ON cur.id = g.id
      LEFT JOIN prv ON prv.id = g.id
      WHERE (cur.id IS NOT NULL OR prv.id IS NOT NULL) AND ${where}
      ORDER BY ${order}
      LIMIT ${limit}
    `;
  }

  async function channelsRef(r: Range, s: Scope) {
    return sql<{ channel: string; revenue: string; orders: number }[]>`
      SELECT channel, (sum(q * up) * 100)::bigint::text AS revenue, count(DISTINCT order_id)::int AS orders
      FROM (${linesRef(r, s, ["completed"])}) l
      GROUP BY channel
      ORDER BY sum(q * up) DESC
    `;
  }

  const moneyRows = <T extends { revenue: number; previousRevenue?: number; grossProfit?: number }>(rows: T[]) =>
    rows.map((row) => ({
      ...row,
      revenue: String(cents(row.revenue)),
      ...(row.previousRevenue === undefined ? {} : { previousRevenue: String(cents(row.previousRevenue)) }),
      ...(row.grossProfit === undefined ? {} : { grossProfit: String(cents(row.grossProfit)) }),
    }));

  // -------------------------------------------------------------------------
  // 1. Dashboard numbers
  // -------------------------------------------------------------------------
  describe("dashboard numbers", () => {
    type Case = [label: string, params: Record<string, string>];
    const cases: Case[] = [
      ["default view (last 90 days)", {}],
      ["last 30 days", { range: "30d" }],
      ["last 12 months", { range: "12m" }],
      ["year to date", { range: "ytd" }],
      ["all time", { range: "all" }],
      ...[1, 2, 3, 4, 5, 6].map((c): Case => [`category ${c}`, { category: String(c) }]),
      ["online only, 12 months", { range: "12m", channel: "online" }],
      ["in store only, 12 months", { range: "12m", channel: "in_store" }],
      ["one product, all time", { range: "all", product: "22" }],
      ["category + channel", { category: "1", channel: "online", range: "12m" }],
      ["single day", { from: "2026-03-14", to: "2026-03-14" }],
      ["45 days (daily buckets)", { from: "2026-01-01", to: "2026-02-14" }],
      ["46 days (weekly buckets)", { from: "2026-01-01", to: "2026-02-15" }],
      ["201 days (monthly buckets)", { from: "2026-01-01", to: "2026-07-20" }],
      ["March 2026 refund spike", { from: "2026-03-01", to: "2026-03-31" }],
      ["first month of data (no previous period)", { from: "2025-06-01", to: "2025-06-30" }],
      ["range with no data", { from: "2020-01-01", to: "2020-01-31" }],
    ];

    it("presets are anchored to the data's first and last order dates", async () => {
      const [b] = await sql<{ first: string; last: string }[]>`
        SELECT min(order_date)::text AS first, max(order_date)::text AS last FROM orders`;
      const [expected] = await sql<Record<string, string>[]>`
        SELECT (${b.last}::date - 29)::text AS d30, (${b.last}::date - 89)::text AS d90,
               (${b.last}::date - 364)::text AS m12, date_trunc('year', ${b.last}::date)::date::text AS ytd`;
      const from = async (range: string) => (await dash.resolveFilters({ range })).filters;
      expect(await from("30d")).toMatchObject({ from: expected.d30, to: b.last });
      expect(await from("90d")).toMatchObject({ from: expected.d90, to: b.last });
      expect(await from("12m")).toMatchObject({ from: expected.m12, to: b.last });
      expect(await from("ytd")).toMatchObject({ from: expected.ytd, to: b.last });
      expect(await from("all")).toMatchObject({ from: b.first, to: b.last });
    });

    it("ignores a product from another category, unknown ids and a backwards custom range", async () => {
      const [mismatch] = await sql<{ id: number; category_id: number }[]>`
        SELECT id, category_id FROM products WHERE category_id <> 1 ORDER BY id LIMIT 1`;
      const a = await dash.resolveFilters({ category: "1", product: String(mismatch.id) });
      expect(a.filters).toMatchObject({ categoryId: 1, productId: null });
      const b = await dash.resolveFilters({ product: "999999" });
      expect(b.filters.productId).toBeNull();
      const c = await dash.resolveFilters({ from: "2026-05-01", to: "2026-04-01" });
      expect(c.filters.preset).toBe("90d");
    });

    it.each(cases)("KPIs, trend, breakdowns and movers match SQL: %s", async (_, params) => {
      const { filters: f } = await dash.resolveFilters(params);
      const prev = await previousRef(f);

      const [kpis, trend, categories, top, declining, growing, channels] = await Promise.all([
        dash.getKpis(f),
        dash.getTrend(f),
        dash.getCategoryBreakdown(f),
        dash.getTopProducts(f, 10),
        dash.getProductMovers(f, "declining", 5),
        dash.getProductMovers(f, "growing", 5),
        dash.getChannelBreakdown(f),
      ]);
      expect(kpis.previousRange).toEqual(prev);

      // KPIs, both periods, every field, money to the cent.
      for (const [app, range] of [[kpis.current, f], [kpis.previous, prev]] as const) {
        const ref = await kpisRef(range, f);
        expect({
          revenue: String(cents(app.revenue)),
          orders: app.orders,
          units: app.units,
          grossProfit: String(cents(app.grossProfit)),
          customers: app.customers,
          newCustomers: app.newCustomers,
          refundedOrders: app.refundedOrders,
          refundedRevenue: String(cents(app.refundedRevenue)),
          settledOrders: app.settledOrders,
        }).toEqual(ref);
        // Ratios from the reference numbers.
        const rev = Number(ref.revenue) / 100;
        expect(app.aov).toBeCloseTo(ref.orders ? rev / ref.orders : 0, 6);
        expect(app.grossMargin).toBeCloseTo(rev ? (Number(ref.grossProfit) / 100 / rev) * 100 : 0, 6);
        expect(app.refundRate).toBeCloseTo(ref.settledOrders ? (ref.refundedOrders / ref.settledOrders) * 100 : 0, 6);
      }

      // Trend: bucket size by the documented rule, then every bucket of both periods.
      const days = (await sql<{ n: number }[]>`SELECT (${f.to}::date - ${f.from}::date + 1)::int AS n`)[0].n;
      expect(trend.granularity).toBe(days <= 45 ? "day" : days <= 200 ? "week" : "month");
      for (const [points, range] of [[trend.current, f], [trend.previous, prev]] as const) {
        const ref = await trendRef(range, f, trend.granularity);
        expect(
          points.map((p) => ({
            date: p.date,
            days: p.days,
            totalDays: p.totalDays,
            revenue: String(cents(p.revenue)),
            orders: p.orders,
            grossProfit: String(cents(p.grossProfit)),
          })),
        ).toEqual([...ref]);
      }

      // Category breakdown: every category with sales in either period.
      const catRef = await groupedRef("category", f, prev, f, "all", 100);
      expect(moneyRows(categories)).toEqual(
        catRef.map(({ category: _, ...r }) => r),
      );

      // Top products and the biggest movers each way.
      const strip = (rows: Awaited<ReturnType<typeof groupedRef>>) => rows.map((r) => ({ ...r }));
      expect(moneyRows(top)).toEqual(strip(await groupedRef("product", f, prev, f, "top", 10)));
      expect(moneyRows(declining)).toEqual(strip(await groupedRef("product", f, prev, f, "declining", 5)));
      expect(moneyRows(growing)).toEqual(strip(await groupedRef("product", f, prev, f, "growing", 5)));

      // Channels.
      expect(moneyRows(channels)).toEqual([...(await channelsRef(f, f))]);
    });

    it("the AI fact sheet quotes the same numbers as the dashboard", async () => {
      const { getFactSheet } = await import("@/lib/ai/fact-sheet");
      const { filters, options } = await dash.resolveFilters({ range: "12m", channel: "online" });
      const [sheet, kpis, ref] = await Promise.all([
        getFactSheet(filters, options),
        dash.getKpis(filters),
        kpisRef(filters, filters),
      ]);
      const fact = (id: string) => sheet.facts.find((x) => x.id === id)?.value;
      expect(cents(fact("kpi.revenue")!)).toBe(Number(ref.revenue));
      expect(fact("kpi.orders")).toBe(ref.orders);
      // The fact sheet gives money to the cent.
      expect(fact("kpi.aov")).toBeCloseTo(kpis.current.aov, 2);
    });
  });

  // -------------------------------------------------------------------------
  // 2. Record screens
  // -------------------------------------------------------------------------
  describe("record screens", () => {
    /** Read every page of a list. */
    async function allPages<T>(load: (page: number) => Promise<{ rows: T[]; total: number }>) {
      const first = await load(1);
      const rows = [...first.rows];
      for (let page = 2; rows.length < first.total; page++) {
        const next = await load(page);
        if (next.rows.length === 0) break;
        rows.push(...next.rows);
      }
      return { rows, total: first.total };
    }
    const isSorted = (values: number[], dir: "asc" | "desc") =>
      values.every((v, i) => i === 0 || (dir === "asc" ? values[i - 1] <= v : values[i - 1] >= v));

    it("data integrity: every order has lines, keys resolve, costs are sane", async () => {
      const [row] = await sql<Record<string, number>[]>`
        SELECT
          (SELECT count(*) FROM orders o WHERE NOT EXISTS (SELECT 1 FROM order_items WHERE order_id = o.id))::int AS empty_orders,
          (SELECT count(*) FROM order_items oi LEFT JOIN products p ON p.id = oi.product_id WHERE p.id IS NULL)::int AS orphan_lines,
          (SELECT count(*) FROM orders o LEFT JOIN customers c ON c.id = o.customer_id WHERE c.id IS NULL)::int AS orphan_orders,
          (SELECT count(*) FROM products WHERE cost > price)::int AS cost_above_price,
          (SELECT count(*) FROM order_items WHERE unit_cost > unit_price)::int AS lines_cost_above_price
      `;
      expect(row).toEqual({ empty_orders: 0, orphan_lines: 0, orphan_orders: 0, cost_above_price: 0, lines_cost_above_price: 0 });
    });

    it("products: every page, every sort, units sold and status filters match SQL", async () => {
      const ref = await sql<{ id: number; units: number; price: string; margin: number | null; active: boolean }[]>`
        SELECT p.id, p.price::text AS price, p.is_active AS active,
               ((p.price - p.cost) / NULLIF(p.price, 0))::float8 AS margin,
               coalesce((SELECT sum(oi.quantity) FROM order_items oi JOIN orders o ON o.id = oi.order_id
                         WHERE oi.product_id = p.id AND o.status = 'completed'), 0)::int AS units
        FROM products p`;
      const byId = new Map(ref.map((r) => [r.id, r]));

      for (const sort of rec.PRODUCT_SORTS) {
        for (const dir of ["asc", "desc"] as const) {
          const { rows, total } = await allPages((page) => rec.listProducts({ q: "", sort, dir, page, status: "all" }));
          expect(total).toBe(ref.length);
          expect(new Set(rows.map((r) => r.id)).size).toBe(ref.length); // no row twice, none missing
          if (sort === "units") expect(isSorted(rows.map((r) => r.units), dir)).toBe(true);
          if (sort === "price") expect(isSorted(rows.map((r) => r.price), dir)).toBe(true);
          if (sort === "margin") expect(isSorted(rows.map((r) => byId.get(r.id)!.margin ?? -Infinity), dir)).toBe(true);
          for (const r of rows) {
            expect(r.units).toBe(byId.get(r.id)!.units);
            expect(r.price.toFixed(2)).toBe(byId.get(r.id)!.price);
          }
        }
      }
      const active = await rec.listProducts({ q: "", sort: "name", dir: "asc", page: 1, status: "active" });
      const inactive = await rec.listProducts({ q: "", sort: "name", dir: "asc", page: 1, status: "inactive" });
      expect(active.total).toBe(ref.filter((r) => r.active).length);
      expect(inactive.total).toBe(ref.filter((r) => !r.active).length);
    });

    it("products: search matches name or SKU, case-insensitively, with wildcards taken literally", async () => {
      const [p] = await sql<{ id: number; sku: string; name: string }[]>`SELECT id, sku, name FROM products ORDER BY id LIMIT 1`;
      const bySku = await rec.listProducts({ q: p.sku.toLowerCase(), sort: "name", dir: "asc", page: 1, status: "all" });
      expect(bySku.rows.map((r) => r.id)).toContain(p.id);
      const word = p.name.split(" ")[0].toUpperCase();
      const [{ n }] = await sql<{ n: number }[]>`
        SELECT count(*)::int AS n FROM products WHERE position(lower(${word}) in lower(name)) > 0 OR position(lower(${word}) in lower(sku)) > 0`;
      expect((await rec.listProducts({ q: word, sort: "name", dir: "asc", page: 1, status: "all" })).total).toBe(n);
      // "%" and "_" are wildcards in SQL LIKE; a search must treat them as plain characters
      // (one product really is called "... 70%"), not match everything.
      for (const ch of ["%", "_"]) {
        const [{ literal }] = await sql<{ literal: number }[]>`
          SELECT count(*)::int AS literal FROM products WHERE position(${ch} in name) > 0 OR position(${ch} in sku) > 0`;
        const found = await rec.listProducts({ q: ch, sort: "name", dir: "asc", page: 1, status: "all" });
        expect(found.total).toBe(literal);
        expect(literal).toBeLessThan(5);
      }
    });

    it("product detail: sales-line count matches SQL", async () => {
      const [p] = await sql<{ id: number; n: number }[]>`
        SELECT product_id AS id, count(*)::int AS n FROM order_items GROUP BY 1 ORDER BY 2 DESC LIMIT 1`;
      expect((await rec.getProduct(p.id))?.salesLines).toBe(p.n);
      expect(await rec.getProduct(999999)).toBeNull();
    });

    it("customers: every page matches SQL for orders, revenue and last order", async () => {
      const ref = await sql<{ id: number; orders: number; revenue: string; last: string | null }[]>`
        SELECT c.id,
               (SELECT count(*) FROM orders o WHERE o.customer_id = c.id AND o.status = 'completed')::int AS orders,
               (SELECT coalesce(sum(oi.quantity * oi.unit_price), 0) * 100 FROM orders o JOIN order_items oi ON oi.order_id = o.id
                 WHERE o.customer_id = c.id AND o.status = 'completed')::bigint::text AS revenue,
               (SELECT max(order_date)::text FROM orders o WHERE o.customer_id = c.id) AS last
        FROM customers c`;
      const byId = new Map(ref.map((r) => [r.id, r]));
      const { rows, total } = await allPages((page) => rec.listCustomers({ q: "", sort: "revenue", dir: "desc", page }));
      expect(total).toBe(ref.length);
      expect(new Set(rows.map((r) => r.id)).size).toBe(ref.length);
      expect(isSorted(rows.map((r) => r.revenue), "desc")).toBe(true);
      for (const r of rows) {
        const e = byId.get(r.id)!;
        expect({ orders: r.orders, revenue: String(cents(r.revenue)), last: r.lastOrder }).toEqual({
          orders: e.orders,
          revenue: e.revenue,
          last: e.last,
        });
      }
    });

    it("customers: search, the other sorts and the detail page", async () => {
      const [c] = await sql<{ id: number; first: string; last: string; email: string }[]>`
        SELECT id, first_name AS first, last_name AS last, email FROM customers ORDER BY id LIMIT 1`;
      const byName = await rec.listCustomers({ q: `${c.first} ${c.last}`.toUpperCase(), sort: "name", dir: "asc", page: 1 });
      expect(byName.rows.map((r) => r.id)).toContain(c.id);
      const byEmail = await rec.listCustomers({ q: c.email, sort: "name", dir: "asc", page: 1 });
      expect(byEmail.rows.map((r) => r.id)).toEqual([c.id]);
      for (const sort of rec.CUSTOMER_SORTS) {
        const page = await rec.listCustomers({ q: "", sort, dir: "asc", page: 1 });
        expect(page.rows).toHaveLength(20);
        if (sort === "orders") expect(isSorted(page.rows.map((r) => r.orders), "asc")).toBe(true);
      }

      // Detail: one customer of each kind (big spender, with a refund, with no orders if any).
      const sample = await sql<{ id: number }[]>`
        (SELECT customer_id AS id FROM orders WHERE status = 'completed' GROUP BY 1 ORDER BY count(*) DESC LIMIT 1)
        UNION (SELECT customer_id FROM orders WHERE status = 'refunded' LIMIT 1)
        UNION (SELECT id FROM customers c WHERE NOT EXISTS (SELECT 1 FROM orders WHERE customer_id = c.id) LIMIT 1)`;
      for (const { id } of sample) {
        const [e] = await sql<Record<string, unknown>[]>`
          SELECT count(*)::int AS orders,
                 count(*) FILTER (WHERE status = 'completed')::int AS "completedOrders",
                 min(order_date)::text AS "firstOrder", max(order_date)::text AS "lastOrder",
                 (SELECT coalesce(sum(oi.quantity * oi.unit_price), 0) * 100 FROM orders o JOIN order_items oi ON oi.order_id = o.id
                   WHERE o.customer_id = ${id} AND o.status = 'completed')::bigint::text AS revenue
          FROM orders WHERE customer_id = ${id}`;
        const d = (await rec.getCustomer(id))!;
        expect({ orders: d.orders, completedOrders: d.completedOrders, firstOrder: d.firstOrder, lastOrder: d.lastOrder, revenue: String(cents(d.revenue)) }).toEqual(e);
      }
    });

    it("orders: totals, status and customer filters, order-number search and detail match SQL", async () => {
      const [{ n }] = await sql<{ n: number }[]>`SELECT count(*)::int AS n FROM orders`;
      expect((await rec.listOrders({ q: "", sort: "date", dir: "desc", page: 1, status: null, customerId: null })).total).toBe(n);

      for (const { status, count } of await sql<{ status: "completed"; count: number }[]>`
        SELECT status, count(*)::int AS count FROM orders GROUP BY 1`) {
        expect((await rec.listOrders({ q: "", sort: "date", dir: "desc", page: 1, status, customerId: null })).total).toBe(count);
      }

      // Biggest orders first: each total and item count matches its line items.
      const big = await rec.listOrders({ q: "", sort: "total", dir: "desc", page: 1, status: null, customerId: null });
      expect(isSorted(big.rows.map((r) => r.total), "desc")).toBe(true);
      const ids = big.rows.map((r) => r.id);
      const ref = new Map(
        (
          await sql<{ id: number; total: string; items: number }[]>`
            SELECT order_id AS id, (sum(quantity * unit_price) * 100)::bigint::text AS total, sum(quantity)::int AS items
            FROM order_items WHERE order_id = ANY(${ids}::int[]) GROUP BY 1`
        ).map((r) => [r.id, r]),
      );
      for (const r of big.rows) expect({ total: String(cents(r.total)), items: r.items }).toEqual({ total: ref.get(r.id)!.total, items: ref.get(r.id)!.items });

      // Order number search, and the detail page agrees with the list.
      const o = big.rows[0];
      for (const q of [`#${o.id}`, String(o.id)]) {
        expect((await rec.listOrders({ q, sort: "date", dir: "desc", page: 1, status: null, customerId: null })).rows.map((r) => r.id)).toEqual([o.id]);
      }
      const detail = (await rec.getOrder(o.id))!;
      expect(cents(detail.items.reduce((s, i) => s + i.quantity * i.unitPrice, 0))).toBe(cents(o.total));
      expect(await rec.getOrder(999999)).toBeNull();

      // One customer's orders.
      const [{ cnt }] = await sql<{ cnt: number }[]>`SELECT count(*)::int AS cnt FROM orders WHERE customer_id = ${o.customerId}`;
      expect((await rec.listOrders({ q: "", sort: "date", dir: "desc", page: 1, status: null, customerId: o.customerId })).total).toBe(cnt);
    });
  });

  // -------------------------------------------------------------------------
  // 3. Saving and deleting (writes, cleaned up afterwards)
  // -------------------------------------------------------------------------
  describe("saving and deleting", () => {
    const DAY = "2025-06-20";
    let products: typeof import("@/lib/actions/products");
    let customers: typeof import("@/lib/actions/customers");
    let orders: typeof import("@/lib/actions/orders");
    let categoryId: number;

    const form = (fields: Record<string, string | string[]>) => {
      const fd = new FormData();
      for (const [k, v] of Object.entries(fields)) for (const one of [v].flat()) fd.append(k, one);
      return fd;
    };
    /** Run an action that redirects on success; return the id in the redirect URL. */
    async function createdId(run: Promise<unknown>): Promise<number> {
      const e = await run.then(
        (r) => {
          throw new Error(`expected a redirect, got ${JSON.stringify(r)}`);
        },
        (err: unknown) => err,
      );
      expect(e).toBeInstanceOf(Redirected);
      const id = Number(/\/(\d+)\?notice=created$/.exec((e as Redirected).url)?.[1]);
      expect(id).toBeGreaterThan(0);
      return id;
    }
    async function cleanUp() {
      await sql`DELETE FROM orders WHERE customer_id IN (SELECT id FROM customers WHERE email LIKE '%@example.test')`;
      await sql`DELETE FROM order_items WHERE product_id IN (SELECT id FROM products WHERE sku LIKE 'ZZTEST-%')`;
      await sql`DELETE FROM orders o WHERE NOT EXISTS (SELECT 1 FROM order_items WHERE order_id = o.id) AND o.order_date = ${DAY}::date`;
      await sql`DELETE FROM products WHERE sku LIKE 'ZZTEST-%'`;
      await sql`DELETE FROM customers WHERE email LIKE '%@example.test'`;
    }

    beforeAll(async () => {
      products = await import("@/lib/actions/products");
      customers = await import("@/lib/actions/customers");
      orders = await import("@/lib/actions/orders");
      categoryId = (await sql<{ id: number }[]>`SELECT id FROM categories ORDER BY id LIMIT 1`)[0].id;
      await cleanUp(); // leftovers from an interrupted run
    });
    beforeEach(() => {
      vi.stubEnv("READ_ONLY_DEMO", "");
    });
    afterAll(async () => {
      vi.unstubAllEnvs();
      await cleanUp();
      const [left] = await sql<{ n: number }[]>`
        SELECT ((SELECT count(*) FROM products WHERE sku LIKE 'ZZTEST-%') + (SELECT count(*) FROM customers WHERE email LIKE '%@example.test'))::int AS n`;
      expect(left.n).toBe(0);
    });

    it("read-only mode refuses every change and writes nothing", async () => {
      vi.stubEnv("READ_ONLY_DEMO", "true");
      const r = await customers.saveCustomer(null, form({ firstName: "Read", lastName: "Only", email: "ro@example.test" }));
      expect(r).toMatchObject({ ok: false, message: expect.stringContaining("read-only") });
      expect(await products.deleteProduct(1)).toMatchObject({ ok: false });
      expect(await orders.deleteOrder(1)).toMatchObject({ ok: false });
      const [{ n }] = await sql<{ n: number }[]>`SELECT count(*)::int AS n FROM customers WHERE email = 'ro@example.test'`;
      expect(n).toBe(0);
    });

    it("customers: create, normalize, reject a duplicate email in any case, update", async () => {
      const id = await createdId(
        customers.saveCustomer(null, form({ firstName: "  Test ", lastName: "Buyer", email: "Buyer@Example.test", city: "Spokane", state: "wa" })),
      );
      const [row] = await sql`SELECT first_name, email, city, state FROM customers WHERE id = ${id}`;
      expect(row).toEqual({ first_name: "Test", email: "Buyer@Example.test", city: "Spokane", state: "WA" });

      const dup = await customers.saveCustomer(null, form({ firstName: "Other", lastName: "Person", email: "buyer@example.TEST" }));
      expect(dup).toMatchObject({ ok: false, errors: { email: [expect.stringContaining("already uses")] } });

      const bad = await customers.saveCustomer(null, form({ firstName: "", lastName: "X", email: "nope", state: "Washington" }));
      expect(bad.ok).toBe(false);
      expect(Object.keys((bad as { errors: object }).errors).sort()).toEqual(["email", "firstName", "state"]);

      const upd = await customers.saveCustomer(id, form({ firstName: "Test", lastName: "Buyer", email: "buyer@example.test", city: "", state: "" }));
      expect(upd).toEqual({ ok: true, message: "Customer saved." });
      const [after] = await sql`SELECT email, city, state FROM customers WHERE id = ${id}`;
      expect(after).toEqual({ email: "buyer@example.test", city: null, state: null });
    });

    it("products: create with exact money, reject duplicate SKU and cost above price, deactivate", async () => {
      const id = await createdId(
        products.saveProduct(null, form({ sku: "zztest-a1", name: "Test Kettle", categoryId: String(categoryId), price: "$1,234.50", cost: "0.10", isActive: "on" })),
      );
      const [row] = await sql`SELECT sku, price::text AS price, cost::text AS cost, is_active FROM products WHERE id = ${id}`;
      expect(row).toEqual({ sku: "ZZTEST-A1", price: "1234.50", cost: "0.10", is_active: true });

      const dup = await products.saveProduct(null, form({ sku: "ZZTEST-A1", name: "Copy", categoryId: String(categoryId), price: "1", cost: "1" }));
      expect(dup).toMatchObject({ ok: false, errors: { sku: [expect.stringContaining("already uses")] } });

      const costly = await products.saveProduct(null, form({ sku: "ZZTEST-A2", name: "Bad", categoryId: String(categoryId), price: "1.00", cost: "1.01" }));
      expect(costly).toMatchObject({ ok: false, errors: { cost: [expect.any(String)] } });

      const noCategory = await products.saveProduct(null, form({ sku: "ZZTEST-A3", name: "Lost", categoryId: "999999", price: "1", cost: "1" }));
      expect(noCategory).toMatchObject({ ok: false, errors: { categoryId: [expect.stringContaining("no longer exists")] } });

      expect(await products.setProductActive(id, false)).toMatchObject({ ok: true });
      expect((await sql`SELECT is_active FROM products WHERE id = ${id}`)[0].is_active).toBe(false);
      expect(await products.setProductActive(id, true)).toMatchObject({ ok: true });
    });

    it("orders: prices come from the server, old lines keep their price, the dashboard sees the sale", async () => {
      const [cust] = await sql<{ id: number }[]>`SELECT id FROM customers WHERE email = 'buyer@example.test'`;
      const pA = (await sql<{ id: number }[]>`SELECT id FROM products WHERE sku = 'ZZTEST-A1'`)[0].id;
      const pB = await createdId(
        products.saveProduct(null, form({ sku: "ZZTEST-B1", name: "Test Filter", categoryId: String(categoryId), price: "10.00", cost: "4.00", isActive: "on" })),
      );
      const order = (items: [number, number][], status = "completed") =>
        form({
          customerId: String(cust.id),
          orderDate: DAY,
          status,
          channel: "online",
          productId: items.map(([p]) => String(p)),
          quantity: items.map(([, q]) => String(q)),
          // A tampered request can't set prices: these fields are ignored.
          unitPrice: "0.01",
          price: "0.01",
        });

      const id = await createdId(orders.saveOrder(null, order([[pA, 2]])));
      const lines = () =>
        sql<{ product_id: number; quantity: number; unit_price: string; unit_cost: string }[]>`
          SELECT product_id, quantity, unit_price::text, unit_cost::text FROM order_items WHERE order_id = ${id} ORDER BY product_id`;
      expect([...(await lines())]).toEqual([{ product_id: pA, quantity: 2, unit_price: "1234.50", unit_cost: "0.10" }]);

      // Raise A's price, then edit the order: A keeps its sale price, new line B gets today's price.
      await products.saveProduct(pA, form({ sku: "ZZTEST-A1", name: "Test Kettle", categoryId: String(categoryId), price: "2000.00", cost: "0.10", isActive: "on" }));
      expect(await orders.saveOrder(id, order([[pA, 3], [pB, 1]]))).toEqual({ ok: true, message: "Order saved." });
      expect([...(await lines())]).toEqual([
        { product_id: pA, quantity: 3, unit_price: "1234.50", unit_cost: "0.10" },
        { product_id: pB, quantity: 1, unit_price: "10.00", unit_cost: "4.00" },
      ]);

      // The dashboard, scoped to the test product on that day, shows exactly this sale.
      const { filters } = await dash.resolveFilters({ from: DAY, to: DAY, product: String(pA) });
      const { current } = await dash.getKpis(filters);
      expect({ revenue: current.revenue, orders: current.orders, units: current.units, grossProfit: current.grossProfit, newCustomers: current.newCustomers }).toEqual({
        revenue: 3703.5,
        orders: 1,
        units: 3,
        grossProfit: 3703.2,
        newCustomers: 1,
      });

      // Remove line B; deactivate A: it may stay on this order, but can't go on a new one.
      expect(await orders.saveOrder(id, order([[pA, 1]]))).toMatchObject({ ok: true });
      expect((await lines()).map((l) => l.product_id)).toEqual([pA]);
      await products.setProductActive(pA, false);
      expect(await orders.saveOrder(id, order([[pA, 1]]))).toMatchObject({ ok: true });
      const [{ before }] = await sql<{ before: number }[]>`SELECT count(*)::int AS before FROM orders WHERE customer_id = ${cust.id}`;
      const refused = await orders.saveOrder(null, order([[pB, 1], [pA, 1]]));
      expect(refused).toMatchObject({ ok: false, errors: { items: [expect.stringContaining("Test Kettle")] } });
      // All or nothing: the refused order left no half-saved row behind.
      const [{ after }] = await sql<{ after: number }[]>`SELECT count(*)::int AS after FROM orders WHERE customer_id = ${cust.id}`;
      expect(after).toBe(before);

      // Bad input never reaches the database.
      expect(await orders.saveOrder(null, order([[pB, 1], [pB, 2]]))).toMatchObject({ ok: false });
      expect(await orders.saveOrder(null, order([[pB, 0]]))).toMatchObject({ ok: false });
      expect(await orders.saveOrder(null, order([[pB, 1]], "shipped"))).toMatchObject({ ok: false });
      const ghost = form({ customerId: "999999", orderDate: DAY, status: "completed", channel: "online", productId: String(pB), quantity: "1" });
      expect(await orders.saveOrder(null, ghost)).toMatchObject({ ok: false, errors: { customerId: [expect.stringContaining("no longer exists")] } });
      expect(await orders.saveOrder(999999, order([[pB, 1]]))).toMatchObject({ ok: false, message: expect.stringContaining("deleted") });
    });

    it("deletes: sold products and customers with orders are protected; deleting an order removes its lines", async () => {
      const [cust] = await sql<{ id: number }[]>`SELECT id FROM customers WHERE email = 'buyer@example.test'`;
      const pA = (await sql<{ id: number }[]>`SELECT id FROM products WHERE sku = 'ZZTEST-A1'`)[0].id;
      const [order] = await sql<{ id: number }[]>`SELECT id FROM orders WHERE customer_id = ${cust.id}`;

      expect(await products.deleteProduct(pA)).toMatchObject({ ok: false, message: expect.stringContaining("sales history") });
      expect(await customers.deleteCustomer(cust.id)).toMatchObject({ ok: false, message: expect.stringContaining("has orders") });
      expect(await orders.deleteOrder("1" as unknown as number)).toMatchObject({ ok: false, message: "Order not found." });

      await expect(orders.deleteOrder(order.id)).rejects.toBeInstanceOf(Redirected);
      const [{ n }] = await sql<{ n: number }[]>`SELECT count(*)::int AS n FROM order_items WHERE order_id = ${order.id}`;
      expect(n).toBe(0);

      // Now nothing references them, so they can go.
      await expect(products.deleteProduct(pA)).rejects.toBeInstanceOf(Redirected);
      const pB = (await sql<{ id: number }[]>`SELECT id FROM products WHERE sku = 'ZZTEST-B1'`)[0].id;
      await expect(products.deleteProduct(pB)).rejects.toBeInstanceOf(Redirected);
      await expect(customers.deleteCustomer(cust.id)).rejects.toBeInstanceOf(Redirected);
      const [{ left }] = await sql<{ left: number }[]>`
        SELECT ((SELECT count(*) FROM products WHERE sku LIKE 'ZZTEST-%') + (SELECT count(*) FROM customers WHERE email LIKE '%@example.test'))::int AS left`;
      expect(left).toBe(0);
    });

    it("the database's own constraints catch what slips past the app", async () => {
      const attempt = (q: Promise<unknown>) => q.then(() => "saved", (e: { code?: string }) => e.code);
      expect(await attempt(sql`INSERT INTO products (sku, name, category_id, price, cost) VALUES ('bad sku', 'X', ${categoryId}, 1, 1)`)).toBe("23514");
      expect(await attempt(sql`INSERT INTO products (sku, name, category_id, price, cost) VALUES ('ZZTEST-NEG', 'X', ${categoryId}, -1, 0)`)).toBe("23514");
      expect(await attempt(sql`INSERT INTO customers (first_name, last_name, email) VALUES ('A', 'B', 'not-an-email')`)).toBe("23514");
      expect(await attempt(sql`INSERT INTO orders (customer_id, order_date, status) VALUES (1, ${DAY}, 'shipped')`)).toBe("23514");
      expect(await attempt(sql`INSERT INTO order_items (order_id, product_id, quantity, unit_price, unit_cost) VALUES (1, 1, 0, 1, 1)`)).toBe("23514");
    });
  });
});
