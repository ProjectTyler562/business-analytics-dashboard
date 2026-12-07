"use client";

import {
  AlertTriangleIcon,
  BotIcon,
  CircleCheckIcon,
  CircleHelpIcon,
  HourglassIcon,
  KeyRoundIcon,
  LightbulbIcon,
  Loader2Icon,
  RefreshCwIcon,
  SendIcon,
  SparklesIcon,
  TrendingUpIcon,
} from "lucide-react";
import { useRef, useState, useTransition } from "react";
import { cn } from "cn";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardAction, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Skeleton } from "@/components/ui/skeleton";
import { askDataAction, generateInsightsAction, type AiResult } from "@/lib/actions/ai";
import type { AskAnswer } from "@/lib/ai/ask";
import type { CheckStatus, Insight, InsightsReport } from "@/lib/ai/insights";

const MAX_QUESTION = 300;
const EXAMPLES = [
  "Which products are losing the most revenue?",
  "How did online sales compare with in-store this period?",
  "What was our best month for revenue?",
  "Is the refund rate getting better or worse?",
];

/** The filters travel as the page's query string; the server re-validates them. */
const toParams = (search: string) => Object.fromEntries(new URLSearchParams(search));

export function AiPanel({ search, configured, model }: { search: string; configured: boolean; model: string }) {
  if (!configured) return <NotConfigured />;
  return (
    <div className="flex flex-col gap-4">
      <InsightsCard search={search} model={model} />
      <AskCard search={search} />
    </div>
  );
}

// ---------------------------------------------------------------------------
// Generated insights
// ---------------------------------------------------------------------------
function InsightsCard({ search, model }: { search: string; model: string }) {
  const [result, setResult] = useState<AiResult<InsightsReport> | null>(null);
  const [isPending, startTransition] = useTransition();
  // The button that started a run is replaced by the loading state, so keep
  // keyboard focus in the card instead of letting it fall back to the page.
  const contentRef = useRef<HTMLDivElement>(null);

  const run = (refresh = false) => {
    if (contentRef.current?.contains(document.activeElement)) contentRef.current.focus();
    startTransition(async () => {
      try {
        setResult(await generateInsightsAction(toParams(search), refresh));
      } catch {
        // The action itself couldn't be reached (network drop, server timeout).
        setResult({ status: "error", message: "Couldn't reach the server. Check your connection and try again." });
      }
    });
  };

  const report = result?.status === "ok" ? result.data : null;

  return (
    <Card aria-busy={isPending}>
      <CardHeader>
        <CardTitle className="flex items-center gap-2">
          <SparklesIcon className="size-4 text-muted-foreground" aria-hidden />
          AI-generated analysis
          <AiBadge />
        </CardTitle>
        <CardDescription>
          Trends, problems and opportunities for this view, written by AI. Treat it as a starting point for questions, not as
          a source of numbers: the verified figures are the metrics above.
        </CardDescription>
        {report && (
          <CardAction>
            <Button variant="ghost" size="sm" onClick={() => run(true)} disabled={isPending} focusableWhenDisabled>
              <RefreshCwIcon aria-hidden className={cn(isPending && "animate-spin")} />
              Regenerate
            </Button>
          </CardAction>
        )}
      </CardHeader>
      <CardContent
        ref={contentRef}
        tabIndex={-1}
        aria-label="AI-generated analysis"
        className="flex flex-col gap-4 outline-none"
      >
        {isPending ? (
          <InsightsLoading />
        ) : result === null ? (
          <div className="flex flex-col items-start gap-2">
            <Button onClick={() => run()}>
              <SparklesIcon aria-hidden />
              Generate insights
            </Button>
            <p className="text-xs text-muted-foreground">Usually takes 10–30 seconds. Results for unchanged data are reused.</p>
          </div>
        ) : result.status !== "ok" ? (
          <Problem result={result} onRetry={result.status === "error" ? () => run() : undefined} />
        ) : (
          report && <InsightsReportView report={report} model={model} />
        )}
      </CardContent>
    </Card>
  );
}

function InsightsLoading() {
  return (
    <div className="flex flex-col gap-3" role="status">
      <p className="flex items-center gap-2 text-sm text-muted-foreground">
        <Loader2Icon className="size-4 animate-spin" aria-hidden />
        Reading the numbers and writing the analysis…
      </p>
      <Skeleton className="h-12 w-full" />
      <div className="grid gap-3 md:grid-cols-2">
        {[0, 1, 2, 3].map((i) => (
          <Skeleton key={i} className="h-32" />
        ))}
      </div>
    </div>
  );
}

function InsightsReportView({ report, model }: { report: InsightsReport; model: string }) {
  return (
    <>
      <div className="flex flex-col gap-1.5 rounded-lg bg-muted/50 p-3">
        <p className="text-sm leading-relaxed">{report.summary.text}</p>
        <CheckBadge status={report.summary.status} unmatched={report.summary.unmatched} />
      </div>

      {report.insights.length === 0 ? (
        <p className="text-sm text-muted-foreground">
          The AI didn&apos;t produce any insights that could be tied to the data. Try regenerating.
        </p>
      ) : (
        <ul className="grid gap-3 md:grid-cols-2">
          {report.insights.map((insight, i) => (
            <InsightItem key={i} insight={insight} />
          ))}
        </ul>
      )}

      {report.dropped > 0 && (
        <p className="text-xs text-muted-foreground">
          {report.dropped} insight{report.dropped === 1 ? " was" : "s were"} hidden because{" "}
          {report.dropped === 1 ? "it" : "they"} didn&apos;t cite any of the verified figures.
        </p>
      )}

      <HowCalculated report={report} model={model} />
    </>
  );
}

const TYPE_META = {
  trend: { label: "Trend", icon: TrendingUpIcon },
  problem: { label: "Problem", icon: AlertTriangleIcon },
  opportunity: { label: "Opportunity", icon: LightbulbIcon },
} as const;

const SEVERITY_LABEL = { high: "High priority", medium: "Medium priority", low: "Low priority" } as const;

function InsightItem({ insight }: { insight: Insight }) {
  const meta = TYPE_META[insight.type];
  const Icon = meta.icon;
  return (
    <li className="flex flex-col gap-2 rounded-lg p-3 ring-1 ring-foreground/10">
      <div className="flex flex-wrap items-center gap-1.5">
        <Badge variant={insight.type === "problem" ? "destructive" : "secondary"}>
          <Icon aria-hidden />
          {meta.label}
        </Badge>
        <Badge variant="outline">{SEVERITY_LABEL[insight.severity]}</Badge>
      </div>
      <h3 className="font-medium leading-snug">{insight.title}</h3>
      <p className="text-sm leading-relaxed text-muted-foreground">{insight.detail}</p>
      <div className="mt-auto flex flex-col gap-1.5 pt-1">
        <div className="flex flex-wrap items-center gap-1">
          <span className="text-xs text-muted-foreground">Based on:</span>
          {insight.basedOn.map((f) => (
            <span key={f.id} className="rounded bg-muted px-1.5 py-0.5 text-xs tabular-nums" title={f.id}>
              {f.label}: <span className="font-medium">{f.display}</span>
            </span>
          ))}
        </div>
        <CheckBadge status={insight.status} unmatched={insight.unmatched} />
      </div>
    </li>
  );
}

function HowCalculated({ report, model }: { report: InsightsReport; model: string }) {
  const when = new Date(report.generatedAt).toLocaleString("en-US", { dateStyle: "medium", timeStyle: "short" });
  return (
    <details className="group rounded-lg bg-muted/30 p-3 text-xs text-muted-foreground">
      <summary className="flex cursor-pointer items-center gap-1.5 font-medium text-foreground">
        <CircleHelpIcon className="size-3.5" aria-hidden />
        How this was calculated
      </summary>
      <ol className="mt-2 flex list-decimal flex-col gap-1 pl-5">
        <li>
          The server ran the dashboard&apos;s own database queries for this view and produced {report.factCount} labeled
          figures (revenue, margins, top and declining products, channel split, trend).
        </li>
        <li>
          Only those figures were sent to the AI model ({model}). It never sees the database, customer details or individual
          orders.
        </li>
        <li>The AI had to answer in a fixed format and cite the figures behind each insight.</li>
        <li>
          Every number in the response was checked against those figures. Anything that didn&apos;t match is labeled
          &ldquo;unverified&rdquo;; insights citing no real figures are hidden.
        </li>
        <li>Explanations of <em>why</em> something happened are the AI&apos;s hypotheses, not facts from the data.</li>
      </ol>
      {report.notes.length > 0 && (
        <p className="mt-2">Caveats passed to the AI: {report.notes.join(" ")}</p>
      )}
      <p className="mt-2">
        Generated {when}
        {report.cached ? " (reused, because the underlying data hasn't changed)" : ""}.
      </p>
    </details>
  );
}

// ---------------------------------------------------------------------------
// Ask your data
// ---------------------------------------------------------------------------
function AskCard({ search }: { search: string }) {
  const [question, setQuestion] = useState("");
  const [asked, setAsked] = useState("");
  const [result, setResult] = useState<AiResult<AskAnswer> | null>(null);
  const [isPending, startTransition] = useTransition();
  const inputRef = useRef<HTMLInputElement>(null);

  const ask = (q: string) => {
    const trimmed = q.trim();
    if (trimmed.length < 3 || isPending) return;
    setQuestion(trimmed);
    setAsked(trimmed);
    startTransition(async () => {
      try {
        setResult(await askDataAction(toParams(search), trimmed));
      } catch {
        setResult({ status: "error", message: "Couldn't reach the server. Check your connection and try again." });
      }
    });
  };

  return (
    <Card aria-busy={isPending}>
      <CardHeader>
        <CardTitle className="flex items-center gap-2">
          <BotIcon className="size-4 text-muted-foreground" aria-hidden />
          Ask your data
          <AiBadge />
        </CardTitle>
        <CardDescription>
          Ask a question in plain English. The AI looks up the answer using read-only queries on the sales data and shows
          which lookups it used.
        </CardDescription>
      </CardHeader>
      <CardContent className="flex flex-col gap-3">
        <form
          className="flex gap-2"
          onSubmit={(e) => {
            e.preventDefault();
            ask(question);
          }}
        >
          <label htmlFor="ask-question" className="sr-only">
            Your question
          </label>
          <Input
            id="ask-question"
            ref={inputRef}
            value={question}
            maxLength={MAX_QUESTION}
            placeholder="e.g. Which category grew the most?"
            onChange={(e) => setQuestion(e.target.value)}
            // readOnly, not disabled: disabling the focused field would drop keyboard focus.
            readOnly={isPending}
            aria-busy={isPending}
          />
          <Button type="submit" disabled={isPending || question.trim().length < 3} focusableWhenDisabled>
            {isPending ? <Loader2Icon className="animate-spin" aria-hidden /> : <SendIcon aria-hidden />}
            Ask
          </Button>
        </form>

        <div className="flex flex-wrap gap-1.5">
          {EXAMPLES.map((q) => (
            <Button key={q} variant="outline" size="xs" onClick={() => ask(q)} disabled={isPending} focusableWhenDisabled>
              {q}
            </Button>
          ))}
        </div>

        {(isPending || result) && (
          <div className="flex flex-col gap-2 rounded-lg bg-muted/50 p-3" aria-live="polite">
            <p className="text-xs font-medium text-muted-foreground">Q: {asked}</p>
            {isPending ? (
              <p className="flex items-center gap-2 text-sm text-muted-foreground" role="status">
                <Loader2Icon className="size-4 animate-spin" aria-hidden />
                Looking it up…
              </p>
            ) : result?.status === "ok" ? (
              <>
                <p className="text-sm leading-relaxed whitespace-pre-line">{result.data.answer}</p>
                {result.data.basedOn.length > 0 ? (
                  <div className="text-xs text-muted-foreground">
                    <span>Based on:</span>
                    <ul className="mt-0.5 list-disc pl-5">
                      {result.data.basedOn.map((b) => (
                        <li key={b}>{b}</li>
                      ))}
                    </ul>
                  </div>
                ) : (
                  <p className="text-xs text-muted-foreground">No data lookups were needed for this answer.</p>
                )}
                <CheckBadge status={result.data.status} unmatched={result.data.unmatched} />
              </>
            ) : (
              result && <Problem result={result} onRetry={
                    result.status === "error"
                      ? () => {
                          inputRef.current?.focus();
                          ask(asked);
                        }
                      : undefined
                  } />
            )}
          </div>
        )}
      </CardContent>
    </Card>
  );
}

// ---------------------------------------------------------------------------
// Shared bits
// ---------------------------------------------------------------------------
function AiBadge() {
  return (
    <Badge variant="outline" className="font-normal text-muted-foreground">
      AI-generated
    </Badge>
  );
}

/** Verification result. Icon + text, never color alone. */
function CheckBadge({ status, unmatched }: { status: CheckStatus; unmatched: string[] }) {
  if (status === "verified") {
    return (
      <p className="flex items-center gap-1 text-xs text-delta-good">
        <CircleCheckIcon className="size-3.5" aria-hidden />
        Numbers checked against the database
      </p>
    );
  }
  return (
    <p className="flex items-start gap-1 text-xs text-status-warning">
      <AlertTriangleIcon className="mt-px size-3.5 shrink-0" aria-hidden />
      <span>
        Unverified: {unmatched.join(", ")} {unmatched.length === 1 ? "doesn't" : "don't"} match any figure from the
        database. Double-check before relying on {unmatched.length === 1 ? "it" : "them"}.
      </span>
    </p>
  );
}

function Problem({ result, onRetry }: { result: Exclude<AiResult<unknown>, { status: "ok" }>; onRetry?: () => void }) {
  // A usage limit isn't a fault: show it as a calm notice, with no retry button.
  const limited = result.status === "limited";
  const Icon = limited ? HourglassIcon : AlertTriangleIcon;
  return (
    <div role={limited ? "status" : "alert"} className="flex flex-col items-start gap-2 text-sm">
      <p className="flex items-start gap-2">
        <Icon
          className={cn("mt-0.5 size-4 shrink-0", limited ? "text-muted-foreground" : "text-status-warning")}
          aria-hidden
        />
        {result.message}
      </p>
      {onRetry && (
        <Button variant="outline" size="sm" onClick={onRetry}>
          <RefreshCwIcon aria-hidden />
          Try again
        </Button>
      )}
    </div>
  );
}

function NotConfigured() {
  return (
    <Card>
      <CardContent className="flex flex-col items-center gap-3 py-10 text-center">
        <KeyRoundIcon className="size-8 text-muted-foreground" aria-hidden />
        <div className="max-w-md">
          <p className="font-medium">AI analysis isn&apos;t set up yet</p>
          <p className="text-sm text-muted-foreground">
            The verified metrics above work without it. To turn on AI insights and questions, add an Anthropic API key as{" "}
            <code className="rounded bg-muted px-1">ANTHROPIC_API_KEY</code> in the server environment (for local
            development, in <code className="rounded bg-muted px-1">.env.local</code>) and restart the server.
          </p>
        </div>
      </CardContent>
    </Card>
  );
}
