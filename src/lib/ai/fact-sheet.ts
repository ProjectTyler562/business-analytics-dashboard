import type { Filters } from "@/lib/filters";
import {
  getCategoryBreakdown,
  getChannelBreakdown,
  getKpis,
  getProductMovers,
  getTopProducts,
  getTrend,
  type FilterOptions,
} from "@/lib/queries/dashboard";
import { buildFactSheet, describeScope, type FactSheet } from "./facts";

/** Run the dashboard's own verified queries and turn them into a fact sheet. */
export async function getFactSheet(filters: Filters, options: FilterOptions): Promise<FactSheet> {
  const [kpis, trend, categories, channels, topProducts, declining, growing] = await Promise.all([
    getKpis(filters),
    getTrend(filters),
    getCategoryBreakdown(filters),
    getChannelBreakdown(filters),
    getTopProducts(filters, 5),
    getProductMovers(filters, "declining", 5),
    getProductMovers(filters, "growing", 5),
  ]);
  return buildFactSheet({
    filters,
    scope: describeScope(filters, options),
    kpis,
    trend,
    categories,
    channels,
    topProducts,
    declining,
    growing,
  });
}
