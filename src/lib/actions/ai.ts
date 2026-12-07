"use server";

import { headers } from "next/headers";
import { z } from "zod";
import { askData, MAX_QUESTION_LENGTH, type AskAnswer } from "@/lib/ai/ask";
import { aiConfigured, describeAiError } from "@/lib/ai/client";
import { getFactSheet } from "@/lib/ai/fact-sheet";
import { MIN_ORDERS_FOR_INSIGHTS } from "@/lib/ai/facts";
import { AiOutputError, generateInsights, type InsightsReport } from "@/lib/ai/insights";
import { AiLimitError, clientKey, createMeter } from "@/lib/ai/limits";
import { resolveFilters } from "@/lib/queries/dashboard";

/**
 * Entry points from the browser. The browser only sends the URL's filter
 * params (and a question); the server re-validates them and loads the data
 * itself, so a tampered request can't feed the AI fake numbers.
 *
 * Every call that reaches Claude first passes the rate limits and the daily
 * cost cap in lib/ai/limits.ts. Cached insights don't call Claude, so they
 * skip the limits.
 */

export type AiResult<T> =
  | { status: "ok"; data: T }
  | { status: "not_configured"; message: string }
  | { status: "insufficient"; message: string }
  | { status: "limited"; message: string }
  | { status: "error"; message: string };

const NOT_CONFIGURED = {
  status: "not_configured",
  message: "AI analysis isn't set up on this server. Add ANTHROPIC_API_KEY to the environment to enable it.",
} as const;

const Params = z.record(z.string(), z.union([z.string().max(100), z.array(z.string().max(100)).max(5)]).optional());

function toError(e: unknown): { status: "limited" | "error"; message: string } {
  if (e instanceof AiLimitError) return { status: "limited", message: e.message };
  if (e instanceof AiOutputError) return { status: "error", message: e.message };
  return { status: "error", message: describeAiError(e) };
}

export async function generateInsightsAction(params: unknown, refresh = false): Promise<AiResult<InsightsReport>> {
  if (!aiConfigured()) return NOT_CONFIGURED;
  const parsed = Params.safeParse(params);
  if (!parsed.success) return { status: "error", message: "Invalid filters." };

  const meter = createMeter("insights", clientKey(await headers()));
  try {
    const { filters, options } = await resolveFilters(parsed.data);
    const sheet = await getFactSheet(filters, options);
    if (!sheet.sufficient) {
      return {
        status: "insufficient",
        message: `There are fewer than ${MIN_ORDERS_FOR_INSIGHTS} completed orders in this view, which is too little data for a meaningful analysis. Widen the date range or remove a filter.`,
      };
    }
    const report = await generateInsights(sheet, filters, {
      refresh: refresh === true,
      beforeCall: meter.reserve,
      onUsage: meter.add,
    });
    return { status: "ok", data: report };
  } catch (e) {
    return toError(e);
  } finally {
    await meter.save();
  }
}

const Question = z.string().trim().min(3, "Type a question first.").max(MAX_QUESTION_LENGTH, `Keep questions under ${MAX_QUESTION_LENGTH} characters.`);

export async function askDataAction(params: unknown, question: unknown): Promise<AiResult<AskAnswer>> {
  if (!aiConfigured()) return NOT_CONFIGURED;
  const p = Params.safeParse(params);
  if (!p.success) return { status: "error", message: "Invalid filters." };
  const q = Question.safeParse(question);
  if (!q.success) return { status: "error", message: q.error.issues[0]?.message ?? "Invalid question." };

  const meter = createMeter("ask", clientKey(await headers()));
  try {
    const { filters, options } = await resolveFilters(p.data);
    await meter.reserve();
    return { status: "ok", data: await askData(q.data, filters, options, { onUsage: meter.add }) };
  } catch (e) {
    return toError(e);
  } finally {
    await meter.save();
  }
}
