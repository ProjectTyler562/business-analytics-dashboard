import { describe, expect, it } from "vitest";
import { deriveKpis, EMPTY_RAW_KPIS } from "./metrics";

describe("deriveKpis", () => {
  it("computes AOV, gross margin and refund rate", () => {
    const k = deriveKpis({
      ...EMPTY_RAW_KPIS,
      revenue: 1000,
      orders: 40,
      grossProfit: 600,
      refundedOrders: 2,
      settledOrders: 42,
    });
    expect(k.aov).toBe(25);
    expect(k.grossMargin).toBe(60);
    expect(k.refundRate).toBeCloseTo(4.76, 2);
  });

  it("returns 0 instead of NaN/Infinity when there is no data", () => {
    const k = deriveKpis(EMPTY_RAW_KPIS);
    expect(k.aov).toBe(0);
    expect(k.grossMargin).toBe(0);
    expect(k.refundRate).toBe(0);
  });
});
