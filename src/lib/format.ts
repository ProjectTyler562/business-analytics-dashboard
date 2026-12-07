/**
 * Display formatting in one place, so every screen shows numbers the same way.
 * All dates are YYYY-MM-DD strings interpreted in UTC, so the server and the
 * browser never disagree about which day it is.
 */

const currency0 = new Intl.NumberFormat("en-US", { style: "currency", currency: "USD", maximumFractionDigits: 0 });
const currency2 = new Intl.NumberFormat("en-US", { style: "currency", currency: "USD", minimumFractionDigits: 2 });
const compactCurrency = new Intl.NumberFormat("en-US", {
  style: "currency",
  currency: "USD",
  notation: "compact",
  maximumFractionDigits: 1,
});
const integer = new Intl.NumberFormat("en-US", { maximumFractionDigits: 0 });
const compactNumber = new Intl.NumberFormat("en-US", { notation: "compact", maximumFractionDigits: 1 });

/** $12,345 for headline numbers, $12,345.67 when cents matter. */
export function formatCurrency(value: number, cents = false): string {
  return (cents ? currency2 : currency0).format(value);
}

/** $12.3K, for axis ticks where space is tight. */
export function formatCompactCurrency(value: number): string {
  return compactCurrency.format(value);
}

export function formatNumber(value: number): string {
  return integer.format(value);
}

export function formatCompactNumber(value: number): string {
  return compactNumber.format(value);
}

/** 12.3% (input is already a percentage, e.g. 12.3, not 0.123). */
export function formatPercent(value: number, digits = 1): string {
  return `${value.toFixed(digits)}%`;
}

/** +12.3% / −4.0%, with a real minus sign. */
export function formatSignedPercent(value: number, digits = 1): string {
  const abs = Math.abs(value).toFixed(digits);
  if (Number(abs) === 0) return `0.${"0".repeat(digits)}%`;
  return `${value > 0 ? "+" : "−"}${abs}%`;
}

const dateFormats = {
  short: new Intl.DateTimeFormat("en-US", { month: "short", day: "numeric", timeZone: "UTC" }),
  medium: new Intl.DateTimeFormat("en-US", { month: "short", day: "numeric", year: "numeric", timeZone: "UTC" }),
  month: new Intl.DateTimeFormat("en-US", { month: "short", year: "numeric", timeZone: "UTC" }),
};

/** Format a YYYY-MM-DD string: "Nov 30" (short), "Nov 30, 2026" (medium), "Nov 2026" (month). */
export function formatDate(date: string, style: keyof typeof dateFormats = "medium"): string {
  return dateFormats[style].format(new Date(`${date}T00:00:00Z`));
}

export function formatDateRange(from: string, to: string): string {
  if (from === to) return formatDate(from);
  const sameYear = from.slice(0, 4) === to.slice(0, 4);
  return `${sameYear ? formatDate(from, "short") : formatDate(from)} – ${formatDate(to)}`;
}
