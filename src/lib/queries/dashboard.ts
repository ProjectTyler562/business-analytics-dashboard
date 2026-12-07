import { sql } from "@/lib/db";
import {
  bucketCoverage,
  granularityFor,
  parseFilters,
  previousPeriod,
  type DateRange,
  type Filters,
  type Granularity,
} from "@/lib/filters";
import { deriveKpis, type Kpis, type RawKpis } from "@/lib/metrics";

/**
 * Dashboard queries. All math happens in SQL, close to the data, and the
 * definitions match src/lib/metrics.ts.
 *
 * Casting notes: Postgres `numeric` comes back as a string and `date` as a JS
 * Date (which shifts with time zones), so results are cast to float8 / int /
 * text before they reach JavaScript.
 */

type Scope = Pick<Filters, "categoryId" | "productId" | "channel">;

/** WHERE conditions shared by every query. Each value is a bound parameter. */
function scopeConditions(scope: Scope) {
  return sql`
    ${scope.categoryId ? sql`AND p.category_id = ${scope.categoryId}` : sql``}
    ${scope.productId ? sql`AND p.id = ${scope.productId}` : sql``}
    ${scope.channel ? sql`AND o.channel = ${scope.channel}` : sql``}
  `;
}

// ---------------------------------------------------------------------------
// Filter options
// ---------------------------------------------------------------------------
export type FilterOptions = {
  earliest: string;
  latest: string;
  categories: { id: number; name: string }[];
  products: { id: number; name: string; categoryId: number; isActive: boolean }[];
};

export async function getFilterOptions(): Promise<FilterOptions> {
  const [[bounds], categories, products] = await Promise.all([
    sql<{ earliest: string | null; latest: string | null }[]>`
      SELECT min(order_date)::text AS earliest, max(order_date)::text AS latest FROM orders
    `,
    sql<{ id: number; name: string }[]>`SELECT id, name FROM categories ORDER BY name`,
    sql<FilterOptions["products"]>`
      SELECT id, name, category_id AS "categoryId", is_active AS "isActive"
      FROM products ORDER BY name
    `,
  ]);
  const today = new Date().toISOString().slice(0, 10);
  return {
    earliest: bounds.earliest ?? today,
    latest: bounds.latest ?? today,
    categories: [...categories],
    products: [...products],
  };
}

/**
 * URL params -> validated filters, shared by the dashboard, the AI page and
 * the AI server actions so all three always agree on what's selected.
 * A hand-edited URL can name a product that doesn't exist or isn't in the
 * chosen category; it's ignored rather than shown as a raw id.
 */
export async function resolveFilters(
  params: Record<string, string | string[] | undefined>,
): Promise<{ filters: Filters; options: FilterOptions }> {
  const options = await getFilterOptions();
  // Presets are anchored to the latest order in the database, not today's date.
  const parsed = parseFilters(params, options.latest, options.earliest);
  const product = options.products.find((p) => p.id === parsed.productId);
  const productFits = product && (!parsed.categoryId || product.categoryId === parsed.categoryId);
  return { filters: productFits ? parsed : { ...parsed, productId: null }, options };
}

// ---------------------------------------------------------------------------
// KPIs
// ---------------------------------------------------------------------------
async function rawKpis(range: DateRange, scope: Scope): Promise<RawKpis> {
  const [row] = await sql<RawKpis[]>`
    WITH first_orders AS (
      SELECT customer_id, min(order_date) AS first_date
      FROM orders WHERE status = 'completed'
      GROUP BY customer_id
    ),
    lines AS (
      SELECT o.id AS order_id, o.customer_id, o.status,
             oi.quantity, oi.unit_price, oi.unit_cost
      FROM orders o
      JOIN order_items oi ON oi.order_id = o.id
      JOIN products p     ON p.id = oi.product_id
      WHERE o.order_date BETWEEN ${range.from}::date AND ${range.to}::date
      ${scopeConditions(scope)}
    )
    SELECT
      coalesce(sum(quantity * unit_price) FILTER (WHERE status = 'completed'), 0)::float8 AS revenue,
      count(DISTINCT order_id) FILTER (WHERE status = 'completed')::int                  AS orders,
      coalesce(sum(quantity) FILTER (WHERE status = 'completed'), 0)::int                 AS units,
      coalesce(sum(quantity * (unit_price - unit_cost)) FILTER (WHERE status = 'completed'), 0)::float8
                                                                                          AS "grossProfit",
      count(DISTINCT l.customer_id) FILTER (WHERE status = 'completed')::int              AS customers,
      count(DISTINCT l.customer_id) FILTER (
        WHERE status = 'completed'
          AND f.first_date BETWEEN ${range.from}::date AND ${range.to}::date
      )::int                                                                              AS "newCustomers",
      count(DISTINCT order_id) FILTER (WHERE status = 'refunded')::int                   AS "refundedOrders",
      coalesce(sum(quantity * unit_price) FILTER (WHERE status = 'refunded'), 0)::float8 AS "refundedRevenue",
      count(DISTINCT order_id) FILTER (WHERE status IN ('completed', 'refunded'))::int   AS "settledOrders"
    FROM lines l
    LEFT JOIN first_orders f ON f.customer_id = l.customer_id
  `;
  return row;
}

export type KpiComparison = { current: Kpis; previous: Kpis; previousRange: DateRange };

/** KPIs for the selected range and for the period of equal length before it. */
export async function getKpis(filters: Filters): Promise<KpiComparison> {
  const previousRange = previousPeriod(filters);
  const [current, previous] = await Promise.all([
    rawKpis(filters, filters),
    rawKpis(previousRange, filters),
  ]);
  return { current: deriveKpis(current), previous: deriveKpis(previous), previousRange };
}

// ---------------------------------------------------------------------------
// Trend over time
// ---------------------------------------------------------------------------
export type TrendPoint = {
  date: string;
  revenue: number;
  orders: number;
  grossProfit: number;
  /** Days of this bucket inside the range, vs. its full length (partial edges). */
  days: number;
  totalDays: number;
};

async function trendFor(range: DateRange, scope: Scope, granularity: Granularity): Promise<TrendPoint[]> {
  const rows = await sql<Omit<TrendPoint, "days" | "totalDays">[]>`
    WITH buckets AS (
      -- One row per day/week/month, so periods with no sales show as 0
      -- instead of disappearing from the chart.
      SELECT generate_series(
        date_trunc(${granularity}, ${range.from}::date::timestamp),
        ${range.to}::date::timestamp,
        ${`1 ${granularity}`}::interval
      )::date AS bucket
    ),
    totals AS (
      SELECT date_trunc(${granularity}, o.order_date::timestamp)::date AS bucket,
             sum(oi.quantity * oi.unit_price)                   AS revenue,
             count(DISTINCT o.id)                               AS orders,
             sum(oi.quantity * (oi.unit_price - oi.unit_cost))  AS gross_profit
      FROM orders o
      JOIN order_items oi ON oi.order_id = o.id
      JOIN products p     ON p.id = oi.product_id
      WHERE o.status = 'completed'
        AND o.order_date BETWEEN ${range.from}::date AND ${range.to}::date
        ${scopeConditions(scope)}
      GROUP BY 1
    )
    SELECT b.bucket::text                         AS date,
           coalesce(t.revenue, 0)::float8         AS revenue,
           coalesce(t.orders, 0)::int             AS orders,
           coalesce(t.gross_profit, 0)::float8    AS "grossProfit"
    FROM buckets b
    LEFT JOIN totals t ON t.bucket = b.bucket
    ORDER BY b.bucket
  `;
  return rows.map((r) => ({ ...r, ...bucketCoverage(r.date, granularity, range) }));
}

export type Trend = {
  granularity: Granularity;
  current: TrendPoint[];
  previous: TrendPoint[];
};

/** Revenue/orders per bucket, plus the previous period for an overlay line. */
export async function getTrend(filters: Filters): Promise<Trend> {
  const granularity = granularityFor(filters);
  const [current, previous] = await Promise.all([
    trendFor(filters, filters, granularity),
    trendFor(previousPeriod(filters), filters, granularity),
  ]);
  return { granularity, current, previous };
}

// ---------------------------------------------------------------------------
// Breakdowns
// ---------------------------------------------------------------------------
export type CategoryRow = {
  id: number;
  name: string;
  revenue: number;
  previousRevenue: number;
  units: number;
  grossProfit: number;
};

export async function getCategoryBreakdown(filters: Filters): Promise<CategoryRow[]> {
  const prev = previousPeriod(filters);
  const rows = await sql<CategoryRow[]>`
    SELECT c.id, c.name,
      coalesce(sum(oi.quantity * oi.unit_price) FILTER (WHERE o.order_date >= ${filters.from}::date), 0)::float8 AS revenue,
      coalesce(sum(oi.quantity * oi.unit_price) FILTER (WHERE o.order_date <= ${prev.to}::date), 0)::float8    AS "previousRevenue",
      coalesce(sum(oi.quantity) FILTER (WHERE o.order_date >= ${filters.from}::date), 0)::int                   AS units,
      coalesce(sum(oi.quantity * (oi.unit_price - oi.unit_cost)) FILTER (WHERE o.order_date >= ${filters.from}::date), 0)::float8
                                                                                                                AS "grossProfit"
    FROM orders o
    JOIN order_items oi ON oi.order_id = o.id
    JOIN products p     ON p.id = oi.product_id
    JOIN categories c   ON c.id = p.category_id
    WHERE o.status = 'completed'
      AND o.order_date BETWEEN ${prev.from}::date AND ${filters.to}::date
      ${scopeConditions(filters)}
    GROUP BY c.id, c.name
    ORDER BY revenue DESC, c.name
  `;
  return [...rows];
}

export type ProductRow = {
  id: number;
  name: string;
  category: string;
  units: number;
  revenue: number;
  previousRevenue: number;
  grossProfit: number;
};

export async function getTopProducts(filters: Filters, limit = 10): Promise<ProductRow[]> {
  const prev = previousPeriod(filters);
  const rows = await sql<ProductRow[]>`
    SELECT p.id, p.name, c.name AS category,
      coalesce(sum(oi.quantity) FILTER (WHERE o.order_date >= ${filters.from}::date), 0)::int                   AS units,
      coalesce(sum(oi.quantity * oi.unit_price) FILTER (WHERE o.order_date >= ${filters.from}::date), 0)::float8 AS revenue,
      coalesce(sum(oi.quantity * oi.unit_price) FILTER (WHERE o.order_date <= ${prev.to}::date), 0)::float8    AS "previousRevenue",
      coalesce(sum(oi.quantity * (oi.unit_price - oi.unit_cost)) FILTER (WHERE o.order_date >= ${filters.from}::date), 0)::float8
                                                                                                                AS "grossProfit"
    FROM orders o
    JOIN order_items oi ON oi.order_id = o.id
    JOIN products p     ON p.id = oi.product_id
    JOIN categories c   ON c.id = p.category_id
    WHERE o.status = 'completed'
      AND o.order_date BETWEEN ${prev.from}::date AND ${filters.to}::date
      ${scopeConditions(filters)}
    GROUP BY p.id, p.name, c.name
    HAVING sum(oi.quantity) FILTER (WHERE o.order_date >= ${filters.from}::date) > 0
    ORDER BY revenue DESC, p.name
    LIMIT ${limit}
  `;
  return [...rows];
}

/**
 * Products whose revenue moved the most against the previous period, in
 * dollars. "declining" includes products that sold before but not at all now.
 */
export async function getProductMovers(
  filters: Filters,
  direction: "declining" | "growing",
  limit = 5,
): Promise<ProductRow[]> {
  const prev = previousPeriod(filters);
  const rows = await sql<ProductRow[]>`
    WITH per_product AS (
      SELECT p.id, p.name, c.name AS category,
        coalesce(sum(oi.quantity) FILTER (WHERE o.order_date >= ${filters.from}::date), 0)::int                   AS units,
        coalesce(sum(oi.quantity * oi.unit_price) FILTER (WHERE o.order_date >= ${filters.from}::date), 0)::float8 AS revenue,
        coalesce(sum(oi.quantity * oi.unit_price) FILTER (WHERE o.order_date <= ${prev.to}::date), 0)::float8    AS "previousRevenue",
        coalesce(sum(oi.quantity * (oi.unit_price - oi.unit_cost)) FILTER (WHERE o.order_date >= ${filters.from}::date), 0)::float8
                                                                                                                  AS "grossProfit"
      FROM orders o
      JOIN order_items oi ON oi.order_id = o.id
      JOIN products p     ON p.id = oi.product_id
      JOIN categories c   ON c.id = p.category_id
      WHERE o.status = 'completed'
        AND o.order_date BETWEEN ${prev.from}::date AND ${filters.to}::date
        ${scopeConditions(filters)}
      GROUP BY p.id, p.name, c.name
    )
    SELECT * FROM per_product
    WHERE ${direction === "declining" ? sql`revenue < "previousRevenue"` : sql`revenue > "previousRevenue"`}
    ORDER BY ${direction === "declining" ? sql`revenue - "previousRevenue"` : sql`"previousRevenue" - revenue`}, name
    LIMIT ${limit}
  `;
  return [...rows];
}

export type ChannelRow ={ channel: "online" | "in_store"; revenue: number; orders: number };

export async function getChannelBreakdown(filters: Filters): Promise<ChannelRow[]> {
  const rows = await sql<ChannelRow[]>`
    SELECT o.channel,
           sum(oi.quantity * oi.unit_price)::float8 AS revenue,
           count(DISTINCT o.id)::int                AS orders
    FROM orders o
    JOIN order_items oi ON oi.order_id = o.id
    JOIN products p     ON p.id = oi.product_id
    WHERE o.status = 'completed'
      AND o.order_date BETWEEN ${filters.from}::date AND ${filters.to}::date
      ${scopeConditions(filters)}
    GROUP BY o.channel
    ORDER BY revenue DESC
  `;
  return [...rows];
}
