import { CHANNELS, percentChange, type Filters } from "@/lib/filters";
import {
  formatCurrency,
  formatDate,
  formatDateRange,
  formatNumber,
  formatPercent,
  formatSignedPercent,
} from "@/lib/format";
import type { Kpis } from "@/lib/metrics";
import type { CategoryRow, ChannelRow, KpiComparison, ProductRow, Trend } from "@/lib/queries/dashboard";

/**
 * The "fact sheet": every number the AI is allowed to talk about.
 *
 * The AI never sees the database. The server runs the same verified queries
 * as the dashboard, turns the results into a flat list of labeled facts, and
 * sends only that. Each fact has a stable id so an insight can cite it, and a
 * pre-formatted `display` string so the model copies numbers instead of doing
 * its own math (language models are bad at arithmetic; SQL isn't).
 *
 * This file is pure (no database), so it's unit tested.
 */

export type FactUnit = "usd" | "count" | "percent" | "change_pct" | "change_pp";

export type Fact = {
  id: string;
  label: string;
  value: number;
  unit: FactUnit;
  /** How the number should appear in text, e.g. "$12,345" or "+4.2%". */
  display: string;
};

export type FactSheet = {
  period: { from: string; to: string; label: string };
  previousPeriod: { from: string; to: string; label: string };
  scope: string;
  facts: Fact[];
  /** Caveats the model must respect, e.g. "no previous-period data". */
  notes: string[];
  /** False when there's too little data to analyze honestly. */
  sufficient: boolean;
};

/** Below this many completed orders, trends are mostly noise. */
export const MIN_ORDERS_FOR_INSIGHTS = 10;

/** Plain-English definitions, matching src/lib/metrics.ts. Sent with every request. */
export const METRIC_DEFINITIONS = {
  revenue: "Sum of quantity x price at time of sale, completed orders only (refunded, cancelled and pending excluded).",
  orders: "Number of completed orders.",
  aov: "Average order value = revenue / orders.",
  units: "Units sold on completed orders.",
  grossProfit: "Revenue minus product cost, completed orders only.",
  grossMargin: "Gross profit / revenue.",
  customers: "Distinct customers with at least one completed order in the period.",
  newCustomers: "Customers whose first-ever completed order falls in the period.",
  refundRate: "Refunded orders / (completed + refunded orders).",
  previousPeriod: "The period of equal length immediately before the selected one.",
} as const;

const round2 = (n: number) => Math.round(n * 100) / 100;

export function displayFor(value: number, unit: FactUnit): string {
  switch (unit) {
    case "usd":
      return formatCurrency(value, Math.abs(value) < 100);
    case "count":
      return formatNumber(value);
    case "percent":
      return formatPercent(value);
    case "change_pct":
      return formatSignedPercent(value);
    case "change_pp": {
      const abs = Math.abs(value).toFixed(1);
      return Number(abs) === 0 ? "0.0 pts" : `${value > 0 ? "+" : "−"}${abs} pts`;
    }
  }
}

class FactList {
  readonly items: Fact[] = [];
  private ids = new Set<string>();
  add(id: string, label: string, value: number | null | undefined, unit: FactUnit) {
    if (value === null || value === undefined || !Number.isFinite(value) || this.ids.has(id)) return;
    this.ids.add(id);
    this.items.push({ id, label, value: round2(value), unit, display: displayFor(value, unit) });
  }
}

const KPI_FACTS: { key: keyof Kpis; label: string; unit: "usd" | "count" | "percent" }[] = [
  { key: "revenue", label: "Revenue", unit: "usd" },
  { key: "orders", label: "Completed orders", unit: "count" },
  { key: "aov", label: "Average order value", unit: "usd" },
  { key: "units", label: "Units sold", unit: "count" },
  { key: "grossProfit", label: "Gross profit", unit: "usd" },
  { key: "grossMargin", label: "Gross margin", unit: "percent" },
  { key: "customers", label: "Customers", unit: "count" },
  { key: "newCustomers", label: "New customers", unit: "count" },
  { key: "refundRate", label: "Refund rate", unit: "percent" },
  { key: "refundedOrders", label: "Refunded orders", unit: "count" },
];

export type FactInputs = {
  filters: Filters;
  scope: string;
  kpis: KpiComparison;
  trend: Trend;
  categories: CategoryRow[];
  channels: ChannelRow[];
  topProducts: ProductRow[];
  declining: ProductRow[];
  growing: ProductRow[];
};

export function buildFactSheet(input: FactInputs): FactSheet {
  const { kpis, filters } = input;
  const facts = new FactList();
  const notes: string[] = [];
  const cur = kpis.current;
  const prev = kpis.previous;
  const hasPrevious = prev.orders > 0;

  // --- Headline KPIs, previous period, and the change between them --------
  for (const { key, label, unit } of KPI_FACTS) {
    facts.add(`kpi.${key}`, label, cur[key], unit);
    if (!hasPrevious) continue;
    facts.add(`kpi.${key}.previous`, `${label}, previous period`, prev[key], unit);
    if (unit === "percent") {
      facts.add(`kpi.${key}.change_pp`, `${label} change vs previous period`, cur[key] - prev[key], "change_pp");
    } else {
      facts.add(`kpi.${key}.change_pct`, `${label} change vs previous period`, percentChange(cur[key], prev[key]), "change_pct");
    }
  }
  if (!hasPrevious) {
    notes.push("There are no completed orders in the previous period, so no period-over-period comparisons are available. Do not describe anything as growing or declining.");
  }

  // --- Categories ----------------------------------------------------------
  const categoryTotal = input.categories.reduce((s, c) => s + c.revenue, 0);
  for (const c of input.categories) {
    const id = `category.${c.id}`;
    facts.add(`${id}.revenue`, `${c.name} revenue`, c.revenue, "usd");
    if (categoryTotal > 0) facts.add(`${id}.share_pct`, `${c.name} share of revenue`, (c.revenue / categoryTotal) * 100, "percent");
    if (c.revenue > 0) facts.add(`${id}.gross_margin`, `${c.name} gross margin`, (c.grossProfit / c.revenue) * 100, "percent");
    if (hasPrevious) {
      facts.add(`${id}.previous_revenue`, `${c.name} revenue, previous period`, c.previousRevenue, "usd");
      facts.add(`${id}.change_pct`, `${c.name} revenue change vs previous period`, percentChange(c.revenue, c.previousRevenue), "change_pct");
    }
  }

  // --- Channels ------------------------------------------------------------
  const channelTotal = input.channels.reduce((s, c) => s + c.revenue, 0);
  for (const c of input.channels) {
    const name = CHANNELS[c.channel];
    facts.add(`channel.${c.channel}.revenue`, `${name} revenue`, c.revenue, "usd");
    facts.add(`channel.${c.channel}.orders`, `${name} completed orders`, c.orders, "count");
    if (channelTotal > 0) facts.add(`channel.${c.channel}.share_pct`, `${name} share of revenue`, (c.revenue / channelTotal) * 100, "percent");
  }

  // --- Products: top sellers plus the biggest movers -----------------------
  const products = new Map<number, ProductRow>();
  for (const p of [...input.topProducts, ...input.declining, ...input.growing]) products.set(p.id, p);
  input.topProducts.forEach((p, i) => facts.add(`product.${p.id}.rank`, `${p.name} revenue rank`, i + 1, "count"));
  for (const p of products.values()) {
    const id = `product.${p.id}`;
    const name = `${p.name} (${p.category})`;
    facts.add(`${id}.revenue`, `${name} revenue`, p.revenue, "usd");
    facts.add(`${id}.units`, `${name} units sold`, p.units, "count");
    if (p.revenue > 0) facts.add(`${id}.gross_margin`, `${name} gross margin`, (p.grossProfit / p.revenue) * 100, "percent");
    if (hasPrevious) {
      facts.add(`${id}.previous_revenue`, `${name} revenue, previous period`, p.previousRevenue, "usd");
      facts.add(`${id}.change_usd`, `${name} revenue change in dollars`, p.revenue - p.previousRevenue, "usd");
      facts.add(`${id}.change_pct`, `${name} revenue change vs previous period`, percentChange(p.revenue, p.previousRevenue), "change_pct");
    }
  }

  // --- Trend inside the period (complete buckets only) ---------------------
  const unit = input.trend.granularity;
  const full = input.trend.current.filter((b) => b.days === b.totalDays);
  if (full.length < input.trend.current.length) {
    notes.push(`Partial ${unit}s at the edges of the range are left out of the trend facts, because a partial ${unit} would look like a drop in sales.`);
  }
  if (full.length >= 4) {
    const bucketLabel = (date: string) => (unit === "month" ? formatDate(date, "month") : unit === "week" ? `week of ${formatDate(date)}` : formatDate(date));
    const best = full.reduce((a, b) => (b.revenue > a.revenue ? b : a));
    const worst = full.reduce((a, b) => (b.revenue < a.revenue ? b : a));
    facts.add(`trend.best_${unit}`, `Best ${unit} (${bucketLabel(best.date)}) revenue`, best.revenue, "usd");
    facts.add(`trend.worst_${unit}`, `Weakest ${unit} (${bucketLabel(worst.date)}) revenue`, worst.revenue, "usd");
    const half = Math.floor(full.length / 2);
    const avg = (xs: typeof full) => xs.reduce((s, b) => s + b.revenue, 0) / xs.length;
    const early = avg(full.slice(0, half));
    const late = avg(full.slice(full.length - half));
    facts.add(`trend.early_avg`, `Average revenue per ${unit}, first half of the period`, early, "usd");
    facts.add(`trend.late_avg`, `Average revenue per ${unit}, second half of the period`, late, "usd");
    facts.add(`trend.momentum_pct`, `Second half vs first half, average revenue per ${unit}`, percentChange(late, early), "change_pct");
  } else {
    notes.push(`Fewer than 4 complete ${unit}s in this range, so there are no within-period trend facts.`);
  }

  const sufficient = cur.orders >= MIN_ORDERS_FOR_INSIGHTS;
  return {
    period: { from: filters.from, to: filters.to, label: formatDateRange(filters.from, filters.to) },
    previousPeriod: {
      from: kpis.previousRange.from,
      to: kpis.previousRange.to,
      label: formatDateRange(kpis.previousRange.from, kpis.previousRange.to),
    },
    scope: input.scope,
    facts: facts.items,
    notes,
    sufficient,
  };
}

/** "All categories · All channels" or "Category: Tea · Channel: Online". */
export function describeScope(
  filters: Pick<Filters, "categoryId" | "productId" | "channel">,
  names: { categories: { id: number; name: string }[]; products: { id: number; name: string }[] },
): string {
  const category = names.categories.find((c) => c.id === filters.categoryId)?.name;
  const product = names.products.find((p) => p.id === filters.productId)?.name;
  return [
    category ? `Category: ${category}` : "All categories",
    product ? `Product: ${product}` : null,
    filters.channel ? `Channel: ${CHANNELS[filters.channel]}` : "All channels",
  ]
    .filter(Boolean)
    .join(" · ");
}
