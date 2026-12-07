/**
 * Metric definitions: the single source of truth for what each number means.
 * The AI features in Stage 4 will quote these same definitions.
 *
 * Revenue        sum(quantity x unit_price) over COMPLETED orders. Refunded,
 *                cancelled and pending orders are excluded. unit_price is the
 *                price at the time of sale, not today's price.
 * Orders         number of completed orders.
 * AOV            average order value = revenue / orders.
 * Units sold     sum of quantities on completed orders.
 * Gross profit   sum(quantity x (unit_price - unit_cost)) on completed orders.
 * Gross margin   gross profit / revenue.
 * Customers      distinct customers with at least one completed order.
 * New customers  customers whose first-ever completed order is in the range.
 * Refund rate    refunded orders / (completed + refunded) orders. Cancelled
 *                and pending orders never had a settled payment, so they're
 *                left out of both sides.
 *
 * With a category/product filter, every metric is limited to matching line
 * items, so "orders" means orders that contain a matching item.
 */

export type RawKpis = {
  revenue: number;
  orders: number;
  units: number;
  grossProfit: number;
  customers: number;
  newCustomers: number;
  refundedOrders: number;
  refundedRevenue: number;
  settledOrders: number;
};

export type Kpis = RawKpis & {
  aov: number;
  grossMargin: number; // percent
  refundRate: number; // percent
};

const safeDivide = (a: number, b: number) => (b === 0 ? 0 : a / b);

/** Add the ratio metrics. Kept separate from SQL so it can be unit tested. */
export function deriveKpis(raw: RawKpis): Kpis {
  return {
    ...raw,
    aov: safeDivide(raw.revenue, raw.orders),
    grossMargin: safeDivide(raw.grossProfit, raw.revenue) * 100,
    refundRate: safeDivide(raw.refundedOrders, raw.settledOrders) * 100,
  };
}

export const EMPTY_RAW_KPIS: RawKpis = {
  revenue: 0,
  orders: 0,
  units: 0,
  grossProfit: 0,
  customers: 0,
  newCustomers: 0,
  refundedOrders: 0,
  refundedRevenue: 0,
  settledOrders: 0,
};
