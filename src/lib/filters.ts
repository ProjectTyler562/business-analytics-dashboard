import { z } from "zod";

/**
 * Dashboard filters live in the URL (?range=90d&category=2&channel=online).
 * That makes every view shareable and bookmarkable, and the server can read
 * them directly. Anything invalid in the URL falls back to a safe default
 * instead of crashing the page.
 *
 * This file is pure logic (no database), so it's fully unit tested.
 */

export const RANGE_PRESETS = {
  "30d": "Last 30 days",
  "90d": "Last 90 days",
  "12m": "Last 12 months",
  ytd: "Year to date",
  all: "All time",
} as const;
export type RangePreset = keyof typeof RANGE_PRESETS;
export const DEFAULT_PRESET: RangePreset = "90d";

export const CHANNELS = { online: "Online", in_store: "In store" } as const;
export type Channel = keyof typeof CHANNELS;

export type DateRange = { from: string; to: string }; // inclusive, YYYY-MM-DD

export type Filters = DateRange & {
  preset: RangePreset | "custom";
  categoryId: number | null;
  productId: number | null;
  channel: Channel | null;
};

export type Granularity = "day" | "week" | "month";

const isoDate = z.iso.date();
const positiveId = z.coerce.number().int().positive();

/** Read one value from Next's searchParams object (values can be arrays). */
function first(value: string | string[] | undefined): string | undefined {
  return Array.isArray(value) ? value[0] : value;
}

// ---------------------------------------------------------------------------
// Date helpers (UTC, so results never depend on the server's time zone)
// ---------------------------------------------------------------------------
const DAY_MS = 86_400_000;
const toTime = (d: string) => Date.parse(`${d}T00:00:00Z`);
const fromTime = (t: number) => new Date(t).toISOString().slice(0, 10);

export function addDays(date: string, days: number): string {
  return fromTime(toTime(date) + days * DAY_MS);
}

/** Number of days in an inclusive range: 2026-01-01..2026-01-01 is 1 day. */
export function daysInRange({ from, to }: DateRange): number {
  return Math.round((toTime(to) - toTime(from)) / DAY_MS) + 1;
}

export function presetRange(preset: RangePreset, anchor: string, earliest: string): DateRange {
  switch (preset) {
    case "30d":
      return { from: addDays(anchor, -29), to: anchor };
    case "90d":
      return { from: addDays(anchor, -89), to: anchor };
    case "12m":
      return { from: addDays(anchor, -364), to: anchor };
    case "ytd":
      return { from: `${anchor.slice(0, 4)}-01-01`, to: anchor };
    case "all":
      return { from: earliest, to: anchor };
  }
}

/**
 * Turn raw URL search params into validated filters.
 *
 * @param anchor   the "today" of the dataset (latest order date), so presets
 *                 like "last 90 days" always show data even as the demo ages
 * @param earliest the first order date, used by the "all" preset
 */
export function parseFilters(
  params: Record<string, string | string[] | undefined>,
  anchor: string,
  earliest: string,
): Filters {
  const categoryId = positiveId.safeParse(first(params.category));
  const productId = positiveId.safeParse(first(params.product));
  const channelRaw = first(params.channel);
  const channel = channelRaw && channelRaw in CHANNELS ? (channelRaw as Channel) : null;
  const common = {
    categoryId: categoryId.success ? categoryId.data : null,
    productId: productId.success ? productId.data : null,
    channel,
  };

  // A custom range needs both dates, valid, and in the right order.
  const from = isoDate.safeParse(first(params.from));
  const to = isoDate.safeParse(first(params.to));
  if (from.success && to.success && from.data <= to.data) {
    return { preset: "custom", from: from.data, to: to.data, ...common };
  }

  const presetRaw = first(params.range);
  const preset =
    presetRaw && presetRaw in RANGE_PRESETS ? (presetRaw as RangePreset) : DEFAULT_PRESET;
  return { preset, ...presetRange(preset, anchor, earliest), ...common };
}

/** The period of equal length immediately before `range`, for comparisons. */
export function previousPeriod(range: DateRange): DateRange {
  const to = addDays(range.from, -1);
  return { from: addDays(to, -(daysInRange(range) - 1)), to };
}

/** Pick a chart bucket size so charts have a readable number of points. */
export function granularityFor(range: DateRange): Granularity {
  const days = daysInRange(range);
  if (days <= 45) return "day";
  if (days <= 200) return "week";
  return "month";
}

/**
 * How many days of a chart bucket fall inside the selected range. A weekly
 * chart for Sep 2 – Nov 30 has a last "week" containing only Nov 30; plotted
 * as-is it looks like sales collapsed. Knowing the bucket is partial lets the
 * chart draw it differently and say so.
 */
export function bucketCoverage(
  bucketStart: string,
  granularity: Granularity,
  range: DateRange,
): { days: number; totalDays: number } {
  let bucketEnd = bucketStart;
  if (granularity === "week") bucketEnd = addDays(bucketStart, 6);
  if (granularity === "month") {
    const [y, m] = bucketStart.split("-").map(Number);
    bucketEnd = fromTime(Date.UTC(y, m, 0)); // day 0 of next month = last day of this one
  }
  const from = bucketStart > range.from ? bucketStart : range.from;
  const to = bucketEnd < range.to ? bucketEnd : range.to;
  return {
    days: to < from ? 0 : daysInRange({ from, to }),
    totalDays: daysInRange({ from: bucketStart, to: bucketEnd }),
  };
}

/** % change from previous to current. null when there's no baseline. */
export function percentChange(current: number, previous: number): number | null {
  if (previous === 0) return null;
  return ((current - previous) / Math.abs(previous)) * 100;
}

/**
 * The URL query string for a set of filters (the inverse of parseFilters).
 * The default range is left out so the plain URL stays clean.
 */
export function filtersToUrl(f: Filters): string {
  return filtersToSearch({
    range: f.preset === "custom" || f.preset === DEFAULT_PRESET ? null : f.preset,
    from: f.preset === "custom" ? f.from : null,
    to: f.preset === "custom" ? f.to : null,
    category: f.categoryId,
    product: f.productId,
    channel: f.channel,
  });
}

/** Build a query string for links, dropping empty values. */
export function filtersToSearch(
  filters: Partial<Record<"range" | "from" | "to" | "category" | "product" | "channel", string | number | null | undefined>>,
): string {
  const search = new URLSearchParams();
  for (const [key, value] of Object.entries(filters)) {
    if (value !== null && value !== undefined && value !== "") search.set(key, String(value));
  }
  const s = search.toString();
  return s ? `?${s}` : "";
}
