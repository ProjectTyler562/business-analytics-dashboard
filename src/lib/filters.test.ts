import { describe, expect, it } from "vitest";
import {
  addDays,
  bucketCoverage,
  daysInRange,
  filtersToSearch,
  granularityFor,
  parseFilters,
  percentChange,
  previousPeriod,
} from "./filters";

const ANCHOR = "2026-11-30";
const EARLIEST = "2025-06-01";

describe("bucketCoverage", () => {
  const range = { from: "2026-09-02", to: "2026-11-30" };
  it("flags a week cut off by the end of the range", () => {
    // Week starting Mon Nov 30 only has 1 of its 7 days in range.
    expect(bucketCoverage("2026-11-30", "week", range)).toEqual({ days: 1, totalDays: 7 });
  });
  it("flags a week cut off by the start of the range", () => {
    // Week starting Mon Aug 31: Sep 2-6 are in range.
    expect(bucketCoverage("2026-08-31", "week", range)).toEqual({ days: 5, totalDays: 7 });
  });
  it("treats full buckets as full, including month lengths", () => {
    expect(bucketCoverage("2026-10-05", "week", range)).toEqual({ days: 7, totalDays: 7 });
    expect(bucketCoverage("2026-02-01", "month", { from: "2026-01-01", to: "2026-12-31" })).toEqual({
      days: 28,
      totalDays: 28,
    });
    expect(bucketCoverage("2026-11-14", "day", range)).toEqual({ days: 1, totalDays: 1 });
  });
});

describe("parseFilters", () => {
  it("defaults to the last 90 days ending on the latest data date", () => {
    const f = parseFilters({}, ANCHOR, EARLIEST);
    expect(f).toMatchObject({ preset: "90d", from: "2026-09-02", to: ANCHOR });
    expect(daysInRange(f)).toBe(90);
    expect(f.categoryId).toBeNull();
    expect(f.channel).toBeNull();
  });

  it("supports every preset", () => {
    expect(parseFilters({ range: "30d" }, ANCHOR, EARLIEST)).toMatchObject({ from: "2026-11-01" });
    expect(parseFilters({ range: "ytd" }, ANCHOR, EARLIEST)).toMatchObject({ from: "2026-01-01" });
    expect(parseFilters({ range: "all" }, ANCHOR, EARLIEST)).toMatchObject({ from: EARLIEST });
    expect(daysInRange(parseFilters({ range: "12m" }, ANCHOR, EARLIEST))).toBe(365);
  });

  it("uses a valid custom date range", () => {
    const f = parseFilters({ from: "2026-03-01", to: "2026-03-31" }, ANCHOR, EARLIEST);
    expect(f).toMatchObject({ preset: "custom", from: "2026-03-01", to: "2026-03-31" });
  });

  it("ignores bad input instead of crashing", () => {
    const f = parseFilters(
      { from: "2026-03-31", to: "2026-03-01", category: "abc", product: "-4", channel: "fax", range: "1000y" },
      ANCHOR,
      EARLIEST,
    );
    expect(f).toMatchObject({ preset: "90d", categoryId: null, productId: null, channel: null });
    expect(parseFilters({ from: "2026-02-30", to: "2026-03-01" }, ANCHOR, EARLIEST).preset).toBe("90d");
    expect(parseFilters({ from: "'; DROP TABLE orders;--", to: "x" }, ANCHOR, EARLIEST).preset).toBe("90d");
  });

  it("reads ids, channel and repeated params", () => {
    const f = parseFilters({ category: ["2", "5"], product: "17", channel: "in_store" }, ANCHOR, EARLIEST);
    expect(f).toMatchObject({ categoryId: 2, productId: 17, channel: "in_store" });
  });
});

describe("date helpers", () => {
  it("adds days across month and year boundaries", () => {
    expect(addDays("2026-02-28", 1)).toBe("2026-03-01");
    expect(addDays("2025-12-31", 1)).toBe("2026-01-01");
    expect(addDays("2026-03-01", -1)).toBe("2026-02-28");
  });

  it("previous period has the same length and ends the day before", () => {
    const range = { from: "2026-03-01", to: "2026-03-31" };
    const prev = previousPeriod(range);
    expect(prev).toEqual({ from: "2026-01-29", to: "2026-02-28" });
    expect(daysInRange(prev)).toBe(daysInRange(range));
  });

  it("picks a sensible chart granularity", () => {
    expect(granularityFor({ from: "2026-11-01", to: "2026-11-30" })).toBe("day");
    expect(granularityFor({ from: "2026-09-02", to: "2026-11-30" })).toBe("week");
    expect(granularityFor({ from: "2025-06-01", to: "2026-11-30" })).toBe("month");
  });
});

describe("percentChange", () => {
  it("calculates growth and decline", () => {
    expect(percentChange(120, 100)).toBeCloseTo(20);
    expect(percentChange(75, 100)).toBeCloseTo(-25);
  });
  it("returns null when there is no baseline", () => {
    expect(percentChange(50, 0)).toBeNull();
  });
});

describe("filtersToSearch", () => {
  it("drops empty values", () => {
    expect(filtersToSearch({ range: "30d", category: null, channel: "" })).toBe("?range=30d");
    expect(filtersToSearch({})).toBe("");
  });
});
