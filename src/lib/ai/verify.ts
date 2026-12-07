import type { FactUnit } from "./facts";

/**
 * The guardrail: every number the AI writes is checked against the numbers
 * the server actually gave it. Language models can produce confident,
 * plausible, wrong numbers ("hallucinations"), so we don't trust, we check.
 *
 * How it works:
 *  1. Pull every number out of the AI's text ("$12.3K", "4.2%", "1,204").
 *  2. Each one must match a known number within its displayed precision
 *     ("$12.3K" matches 12,345; "4%" matches 4.2).
 *  3. Anything that doesn't match is reported, and the UI labels that
 *     insight "unverified" instead of presenting it as fact.
 *
 * Signs are ignored ("down 4.2%" is how you'd write a change of −4.2%).
 * This file is pure, so it's unit tested.
 */

export type NumberKind = "usd" | "percent" | "points" | "plain";

export type ExtractedNumber = {
  raw: string;
  value: number;
  kind: NumberKind;
  /** How far off the true value can be and still round to what was written. */
  tolerance: number;
};

/** A number the AI is allowed to use. "any" = from a tool result, unit unknown. */
export type KnownNumber = { value: number; unit: FactUnit | "any" };

const MONTH_BEFORE = /\b(jan|feb|mar|apr|may|jun|jul|aug|sep|sept|oct|nov|dec)[a-z]*\.?\s*$/i;
/** A length of time right after a number ("90 days", "a 30-day period", "12 weeks"). */
const DURATION_AFTER = /^\s?-?\s?(days?|weeks?|months?|quarters?|years?)\b/i;

const MULTIPLIERS: Record<string, number> = {
  k: 1e3,
  thousand: 1e3,
  m: 1e6,
  mm: 1e6,
  million: 1e6,
  b: 1e9,
  bn: 1e9,
  billion: 1e9,
};

// [sign][$]digits[.decimals][ multiplier][ %|percent|pts|points|pp]
const NUMBER =
  /([+\-−]?)(\$)?(\d{1,3}(?:,\d{3})+|\d+)(?:\.(\d+))?(?:\s?(k|thousand|mm|m|million|bn|b|billion)\b)?(\s?(?:%|percent\b|percentage points?\b|pts\b|points?\b|pp\b))?/gi;

export function extractNumbers(text: string): ExtractedNumber[] {
  const out: ExtractedNumber[] = [];
  for (const m of text.matchAll(NUMBER)) {
    const [raw, , dollar, intPart, decimals = "", multWord, suffixRaw] = m;
    const start = m.index ?? 0;
    const before = text.slice(Math.max(0, start - 12), start);
    const after = text[start + raw.length] ?? "";

    // Part of a word or identifier ("Q3", "H2", "v2", "3x", "2nd"): not a metric.
    if (/[A-Za-z0-9_.]$/.test(before) && !dollar) continue;
    if (/[A-Za-z]/.test(after) && !multWord && !suffixRaw) continue;
    // A day of the month ("Nov 30").
    if (MONTH_BEFORE.test(before) && !dollar && !suffixRaw) continue;
    // The length of a period ("the previous 90 days"): describes the date range, not a metric.
    if (!dollar && !suffixRaw && !multWord && DURATION_AFTER.test(text.slice(start + raw.length))) continue;

    const multiplier = multWord ? MULTIPLIERS[multWord.toLowerCase()] : 1;
    const value = Number(`${intPart.replaceAll(",", "")}.${decimals || "0"}`) * multiplier;
    const suffix = suffixRaw?.trim().toLowerCase() ?? "";
    const kind: NumberKind = dollar
      ? "usd"
      : suffix === "%" || suffix === "percent"
        ? "percent"
        : suffix
          ? "points"
          : "plain";

    // Bare years and small counting words ("top 5", "3 categories") are
    // structure, not metrics. They're only flagged if they look like claims.
    if (kind === "plain" && !decimals && !multWord && !intPart.includes(",")) {
      if (value <= 10) continue;
      if (value >= 1900 && value <= 2100) continue;
    }

    out.push({ raw: raw.trim(), value, kind, tolerance: 10 ** -decimals.length * multiplier });
  }
  return out;
}

const COMPATIBLE: Record<NumberKind, (FactUnit | "any")[]> = {
  usd: ["usd", "any"],
  percent: ["percent", "change_pct", "change_pp", "any"],
  points: ["change_pp", "percent", "any"],
  plain: ["count", "usd", "percent", "change_pct", "change_pp", "any"],
};

export function matchesKnown(n: ExtractedNumber, known: KnownNumber[]): boolean {
  const allowed = COMPATIBLE[n.kind];
  // A tiny epsilon absorbs floating point noise (0.1 + 0.2 and friends).
  const tol = n.tolerance + 1e-9;
  return known.some((k) => allowed.includes(k.unit) && Math.abs(Math.abs(k.value) - n.value) <= tol);
}

export type Verification = { checked: number; unmatched: string[] };

export function verifyText(text: string, known: KnownNumber[]): Verification {
  const numbers = extractNumbers(text);
  const unmatched = numbers.filter((n) => !matchesKnown(n, known)).map((n) => n.raw);
  return { checked: numbers.length, unmatched: [...new Set(unmatched)] };
}

/** Every finite number anywhere in a JSON value (used for tool results). */
export function collectNumbers(value: unknown, into: KnownNumber[] = []): KnownNumber[] {
  if (typeof value === "number" && Number.isFinite(value)) into.push({ value, unit: "any" });
  else if (Array.isArray(value)) value.forEach((v) => collectNumbers(v, into));
  else if (value && typeof value === "object") Object.values(value).forEach((v) => collectNumbers(v, into));
  return into;
}
