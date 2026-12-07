import { describe, expect, it } from "vitest";
import { collectNumbers, extractNumbers, matchesKnown, verifyText, type KnownNumber } from "./verify";

const values = (text: string) => extractNumbers(text).map((n) => [n.raw, n.value, n.kind]);

describe("extractNumbers", () => {
  it("reads currency, percentages, points and plain counts", () => {
    expect(values("Revenue was $12,345 (+4.2%), margin up 1.5 pts on 1,204 orders.")).toEqual([
      ["$12,345", 12345, "usd"],
      ["+4.2%", 4.2, "percent"],
      ["1.5 pts", 1.5, "points"],
      ["1,204", 1204, "plain"],
    ]);
  });

  it("understands K / M / thousand / million", () => {
    expect(values("$12.3K and $1.2M and 45 thousand")).toEqual([
      ["$12.3K", 12300, "usd"],
      ["$1.2M", 1_200_000, "usd"],
      ["45 thousand", 45000, "plain"],
    ]);
  });

  it("skips years, small counting words, dates and identifiers", () => {
    expect(values("In 2026 the top 5 products in Q3 peaked on Nov 30 and Sep 2.")).toEqual([]);
  });

  it("skips lengths of time, which describe the period rather than a metric", () => {
    expect(values("Compared with the previous 90 days, a 30-day window, 12 weeks or 18 months.")).toEqual([]);
  });

  it("still checks money, percentages and counts that sit next to time words", () => {
    expect(values("$90 a day, 15% of days, and 45 thousand days later 120 orders")).toEqual([
      ["$90", 90, "usd"],
      ["15%", 15, "percent"],
      ["45 thousand", 45000, "plain"],
      ["120", 120, "plain"],
    ]);
  });

  it("records precision as a tolerance", () => {
    const [a, b, c] = extractNumbers("$12,345 and 4.25% and $1.2M");
    expect(a.tolerance).toBe(1);
    expect(b.tolerance).toBeCloseTo(0.01);
    expect(c.tolerance).toBeCloseTo(100_000);
  });
});

describe("matchesKnown", () => {
  const known: KnownNumber[] = [
    { value: 12345.67, unit: "usd" },
    { value: -4.237, unit: "change_pct" },
    { value: 38.5, unit: "percent" },
    { value: 1204, unit: "count" },
  ];
  const match = (text: string) => matchesKnown(extractNumbers(text)[0], known);

  it("accepts a number written at a coarser precision", () => {
    expect(match("$12,346")).toBe(true);
    expect(match("$12.3K")).toBe(true);
    expect(match("4.2%")).toBe(true);
    expect(match("4%")).toBe(true);
  });

  it("ignores sign, since direction is carried by words", () => {
    expect(match("down 4.2%")).toBe(true);
  });

  it("rejects numbers that aren't in the facts", () => {
    expect(match("$13,000")).toBe(false);
    expect(match("4.5%")).toBe(false);
    expect(match("1,250")).toBe(false);
  });

  it("requires compatible units: a dollar amount can't match a percentage", () => {
    expect(match("$38.50")).toBe(false);
    expect(match("38.5%")).toBe(true);
  });
});

describe("verifyText", () => {
  it("lists invented numbers, once each", () => {
    const known: KnownNumber[] = [{ value: 500, unit: "usd" }];
    expect(verifyText("Sales hit $500, then $900, then $900 again.", known)).toEqual({ checked: 3, unmatched: ["$900"] });
  });

  it("passes text with no numbers", () => {
    expect(verifyText("Tea is growing faster than coffee.", [])).toEqual({ checked: 0, unmatched: [] });
  });
});

describe("collectNumbers", () => {
  it("finds every number in nested tool results", () => {
    const found = collectNumbers({ a: 1, b: [2, { c: 3.5 }], d: "4", e: null }).map((k) => k.value);
    expect(found).toEqual([1, 2, 3.5]);
  });
});
