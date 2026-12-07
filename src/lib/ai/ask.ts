import { betaZodTool } from "@anthropic-ai/sdk/helpers/beta/zod";
import { z } from "zod";
import { CHANNELS, percentChange, type Channel, type Filters } from "@/lib/filters";
import { formatDate, formatDateRange } from "@/lib/format";
import {
  getCategoryBreakdown,
  getChannelBreakdown,
  getKpis,
  getProductMovers,
  getTopProducts,
  getTrend,
  type FilterOptions,
} from "@/lib/queries/dashboard";
import { getClient, MODEL } from "./client";
import { describeScope, METRIC_DEFINITIONS } from "./facts";
import { AiOutputError, type CheckStatus } from "./insights";
import { fromApiUsage, type TokenUsage } from "./limits";
import { collectNumbers, verifyText, type KnownNumber } from "./verify";

/**
 * "Ask your data": plain-English questions answered with tool use.
 *
 * Claude can't run SQL. It can only call a handful of read-only functions
 * that wrap the dashboard's existing, tested queries. Each call is validated
 * (dates in range, ids that exist), logged, and its result is the only
 * source of numbers Claude may quote. The final answer goes through the same
 * number check as the insights.
 */

export const MAX_QUESTION_LENGTH = 300;
const MAX_TOOL_ROUNDS = 8;

export type AskAnswer = {
  answer: string;
  status: CheckStatus;
  unmatched: string[];
  /** Plain-English list of the data lookups the answer is based on. */
  basedOn: string[];
  model: string;
};

const round = (n: number) => Math.round(n * 100) / 100;
const roundAll = <T extends Record<string, unknown>>(row: T): T =>
  Object.fromEntries(Object.entries(row).map(([k, v]) => [k, typeof v === "number" ? round(v) : v])) as T;

const isoDate = z.string().regex(/^\d{4}-\d{2}-\d{2}$/, "Use YYYY-MM-DD");
const scopeFields = {
  category_id: z.number().int().nullable().optional().describe("Category id. Omit to keep the current view's category, null for all categories."),
  product_id: z.number().int().nullable().optional().describe("Product id (see find_products). Omit to keep the current view's product, null for all products."),
  channel: z.enum(["online", "in_store"]).nullable().optional().describe("Sales channel. Omit to keep the current view's channel, null for both."),
};
const rangeFields = {
  from: isoDate.describe("Start date, inclusive (YYYY-MM-DD)"),
  to: isoDate.describe("End date, inclusive (YYYY-MM-DD)"),
};

class ToolInputError extends Error {}

function buildAskTools(view: Filters, options: FilterOptions, trail: string[], known: KnownNumber[]) {
  /** Validate model-supplied arguments against real data before any query runs. */
  function toFilters(input: { from: string; to: string; category_id?: number | null; product_id?: number | null; channel?: Channel | null }): Filters {
    const { from, to } = input;
    if (Number.isNaN(Date.parse(from)) || Number.isNaN(Date.parse(to))) throw new ToolInputError("Invalid date.");
    if (from > to) throw new ToolInputError("'from' must be on or before 'to'.");
    if (to < options.earliest || from > options.latest) {
      throw new ToolInputError(`No data in that range. Data covers ${options.earliest} to ${options.latest}.`);
    }
    const categoryId = input.category_id === undefined ? view.categoryId : input.category_id;
    const productId = input.product_id === undefined ? view.productId : input.product_id;
    if (categoryId && !options.categories.some((c) => c.id === categoryId)) throw new ToolInputError(`Unknown category_id ${categoryId}.`);
    if (productId && !options.products.some((p) => p.id === productId)) throw new ToolInputError(`Unknown product_id ${productId}.`);
    return {
      preset: "custom",
      from,
      to,
      categoryId,
      productId,
      channel: input.channel === undefined ? view.channel : input.channel,
    };
  }

  const describe = (f: Filters) => `${formatDateRange(f.from, f.to)}, ${describeScope(f, options)}`;

  /** Wrap a tool body: validation errors go back to Claude as data it can correct. */
  const respond = (label: string, result: unknown) => {
    trail.push(label);
    collectNumbers(result, known);
    return JSON.stringify(result);
  };
  const safely =
    <I>(fn: (input: I) => Promise<string>) =>
    async (input: I) => {
      try {
        return await fn(input);
      } catch (e) {
        if (e instanceof ToolInputError) return JSON.stringify({ error: e.message });
        throw e; // a database failure is a real error, not something to retry
      }
    };

  return [
    betaZodTool({
      name: "find_products",
      description: "Look up product and category ids by name (case-insensitive substring match). Use before filtering by a product or category.",
      inputSchema: z.object({ query: z.string().max(60) }),
      run: safely(async ({ query }) => {
        const q = query.toLowerCase();
        const categories = options.categories.filter((c) => c.name.toLowerCase().includes(q));
        const products = options.products
          .filter((p) => p.name.toLowerCase().includes(q))
          .slice(0, 15)
          .map((p) => ({ id: p.id, name: p.name, category_id: p.categoryId, active: p.isActive }));
        trail.push(`Looked up "${query}" in the product list`);
        return JSON.stringify({ categories, products });
      }),
    }),
    betaZodTool({
      name: "get_kpis",
      description:
        "Headline metrics (revenue, completed orders, average order value, units, gross profit, gross margin %, customers, new customers, refund rate %) for a date range, plus the same metrics for the previous period of equal length and the % change.",
      inputSchema: z.object({ ...rangeFields, ...scopeFields }),
      run: safely(async (input) => {
        const f = toFilters(input);
        const k = await getKpis(f);
        const change = Object.fromEntries(
          (["revenue", "orders", "aov", "units", "grossProfit", "customers", "newCustomers"] as const).map((key) => [
            `${key}_change_pct`,
            percentChange(k.current[key], k.previous[key]),
          ]),
        );
        return respond(`Headline metrics for ${describe(f)}`, {
          current: roundAll(k.current),
          previous_period: { ...k.previousRange, ...roundAll(k.previous) },
          change: { ...roundAll(change), grossMargin_change_pts: round(k.current.grossMargin - k.previous.grossMargin) },
        });
      }),
    }),
    betaZodTool({
      name: "compare_periods",
      description: "Compare headline metrics between two arbitrary date ranges (e.g. this December vs last December). Returns both and the % change from period_b to period_a.",
      inputSchema: z.object({
        period_a: z.object(rangeFields),
        period_b: z.object(rangeFields).describe("The baseline period."),
        ...scopeFields,
      }),
      run: safely(async ({ period_a, period_b, ...scope }) => {
        const fa = toFilters({ ...period_a, ...scope });
        const fb = toFilters({ ...period_b, ...scope });
        const [a, b] = await Promise.all([getKpis(fa), getKpis(fb)]);
        const keys = ["revenue", "orders", "aov", "grossProfit", "customers"] as const;
        return respond(`Comparison of ${formatDateRange(fa.from, fa.to)} with ${formatDateRange(fb.from, fb.to)} (${describeScope(fa, options)})`, {
          period_a: { from: fa.from, to: fa.to, ...roundAll(a.current) },
          period_b: { from: fb.from, to: fb.to, ...roundAll(b.current) },
          change_pct: roundAll(Object.fromEntries(keys.map((key) => [key, percentChange(a.current[key], b.current[key])]))),
        });
      }),
    }),
    betaZodTool({
      name: "get_revenue_trend",
      description: "Revenue, orders and gross profit over time, bucketed by day, week or month depending on range length. Partial buckets at the edges are flagged.",
      inputSchema: z.object({ ...rangeFields, ...scopeFields }),
      run: safely(async (input) => {
        const f = toFilters(input);
        const t = await getTrend(f);
        return respond(`Revenue trend by ${t.granularity} for ${describe(f)}`, {
          granularity: t.granularity,
          buckets: t.current.map((b) => ({
            start: b.date,
            revenue: round(b.revenue),
            orders: b.orders,
            gross_profit: round(b.grossProfit),
            partial: b.days < b.totalDays,
          })),
        });
      }),
    }),
    betaZodTool({
      name: "get_products",
      description:
        "Product ranking for a date range. 'top' = highest revenue; 'declining' / 'growing' = biggest dollar drop / rise vs the previous period of equal length.",
      inputSchema: z.object({
        ...rangeFields,
        ...scopeFields,
        ranking: z.enum(["top", "declining", "growing"]),
        limit: z.number().int().min(1).max(10).default(5),
      }),
      run: safely(async ({ ranking, limit, ...input }) => {
        const f = toFilters(input);
        const rows = ranking === "top" ? await getTopProducts(f, limit) : await getProductMovers(f, ranking, limit);
        const label = ranking === "top" ? "Top products" : ranking === "declining" ? "Declining products" : "Growing products";
        return respond(`${label} for ${describe(f)}`, {
          products: rows.map((p) => ({
            ...roundAll(p),
            change_pct: p.previousRevenue ? round(percentChange(p.revenue, p.previousRevenue) ?? 0) : null,
          })),
        });
      }),
    }),
    betaZodTool({
      name: "get_breakdown",
      description: "Revenue split by category (with previous-period revenue) or by sales channel for a date range.",
      inputSchema: z.object({ ...rangeFields, ...scopeFields, by: z.enum(["category", "channel"]) }),
      run: safely(async ({ by, ...input }) => {
        const f = toFilters(input);
        if (by === "category") {
          const rows = await getCategoryBreakdown(f);
          const total = rows.reduce((s, r) => s + r.revenue, 0);
          return respond(`Revenue by category for ${describe(f)}`, {
            categories: rows.map((r) => ({ ...roundAll(r), share_pct: total ? round((r.revenue / total) * 100) : null })),
          });
        }
        const rows = await getChannelBreakdown(f);
        const total = rows.reduce((s, r) => s + r.revenue, 0);
        return respond(`Revenue by channel for ${describe(f)}`, {
          channels: rows.map((r) => ({ ...roundAll(r), name: CHANNELS[r.channel], share_pct: total ? round((r.revenue / total) * 100) : null })),
        });
      }),
    }),
  ];
}

function systemPrompt(view: Filters, options: FilterOptions): string {
  return `You answer questions about sales data for Northside Coffee & Tea, a small coffee and tea shop, for its owner (not a data person).

Data available: orders from ${options.earliest} to ${options.latest}. "Today" for this dataset is ${options.latest} (${formatDate(options.latest)}); interpret "this month", "last quarter" and so on relative to that date.
The owner is currently looking at ${formatDateRange(view.from, view.to)} (${view.from} to ${view.to}), ${describeScope(view, options)}. Use that view unless the question says otherwise.
Categories: ${options.categories.map((c) => `${c.name} (id ${c.id})`).join(", ")}. Channels: online, in_store.
Metric definitions: ${JSON.stringify(METRIC_DEFINITIONS)}

Rules, all mandatory:
- Get every number from the tools. Never estimate, extrapolate or invent figures.
- Quote numbers as the tools return them (you may round, e.g. 12345.67 to $12,346). Avoid calculating new numbers; if you need a change or a comparison, use a tool that returns it.
- If the data can't answer the question (e.g. weather, staff, competitors, anything outside the date range), say so plainly and suggest what the data can show instead.
- Explain causes only as possibilities, not facts.
- Answer in 2 to 5 sentences of plain English, no markdown, no tables. Lead with the direct answer.
- Questions are only about this business's sales data. Politely decline anything else.`;
}

export async function askData(
  question: string,
  view: Filters,
  options: FilterOptions,
  hooks: { onUsage?: (usage: TokenUsage) => void } = {},
): Promise<AskAnswer> {
  const trail: string[] = [];
  const known: KnownNumber[] = [];
  const runner = getClient().beta.messages.toolRunner({
    model: MODEL,
    max_tokens: 4000,
    system: systemPrompt(view, options),
    tools: buildAskTools(view, options, trail, known),
    messages: [{ role: "user", content: question }],
    max_iterations: MAX_TOOL_ROUNDS,
  });
  // Step through each round (tool calls, then the answer) so every round's
  // tokens are counted, not just the last one's.
  let final;
  for await (const message of runner) {
    hooks.onUsage?.(fromApiUsage(message.usage));
    final = message;
  }
  if (!final) throw new AiOutputError("The AI didn't return an answer. Try rephrasing the question.");

  if (final.stop_reason === "refusal") throw new AiOutputError("The AI declined to answer that question.");
  if (final.stop_reason === "tool_use") throw new AiOutputError("That question needed too many lookups. Try asking something more specific.");
  const answer = final.content
    .flatMap((b) => (b.type === "text" ? [b.text] : []))
    .join("\n")
    .trim();
  if (!answer) throw new AiOutputError("The AI didn't return an answer. Try rephrasing the question.");

  const check = verifyText(answer, known);
  return {
    answer,
    status: check.unmatched.length ? "unverified" : "verified",
    unmatched: check.unmatched,
    basedOn: [...new Set(trail)],
    model: MODEL,
  };
}
