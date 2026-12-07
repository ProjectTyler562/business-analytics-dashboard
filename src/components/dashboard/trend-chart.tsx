"use client";

import { useState } from "react";
import { CartesianGrid, Line, LineChart, ResponsiveContainer, Tooltip, XAxis, YAxis } from "recharts";
import { cn } from "cn";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { percentChange } from "@/lib/filters";
import {
  formatCompactCurrency,
  formatCompactNumber,
  formatCurrency,
  formatDate,
  formatNumber,
} from "@/lib/format";
import type { Trend } from "@/lib/queries/dashboard";
import { Delta } from "./delta";

type Metric = "revenue" | "orders";
type View = "chart" | "table";

/**
 * Revenue (or orders) over time, with the previous period as a gray overlay.
 * The two periods are aligned by position (day 1 vs day 1, week 1 vs week 1),
 * which is what makes "are we ahead of last period?" readable at a glance.
 * One y-axis only: revenue and orders are separate views, never dual axes.
 */
export function TrendChart({ trend }: { trend: Trend }) {
  const [metric, setMetric] = useState<Metric>("revenue");
  const [view, setView] = useState<View>("chart");

  const bucketLabel = trend.granularity === "month" ? "Month" : trend.granularity === "week" ? "Week of" : "Day";
  const dateStyle = trend.granularity === "month" ? "month" : "short";
  const isPartial = (i: number) => {
    const p = trend.current[i];
    return p !== undefined && p.days < p.totalDays;
  };
  const data = trend.current.map((point, i) => ({
    date: point.date,
    previousDate: trend.previous[i]?.date ?? null,
    value: point[metric],
    partialNote: isPartial(i) ? `partial: ${point.days} of ${point.totalDays} days` : null,
    // Full buckets draw as the solid line. Partial buckets (cut off by the
    // range edges) draw as a faded segment joined to their neighbour, so a
    // 1-day "week" isn't mistaken for a sales collapse.
    current: isPartial(i) ? null : point[metric],
    partial: isPartial(i) || isPartial(i - 1) || isPartial(i + 1) ? point[metric] : null,
    previous: trend.previous[i]?.[metric] ?? null,
  }));
  const hasPartial = data.some((d) => d.partialNote);
  const fmt = metric === "revenue" ? (v: number) => formatCurrency(v) : formatNumber;
  const fmtAxis = metric === "revenue" ? formatCompactCurrency : formatCompactNumber;

  return (
    <Card>
      <CardHeader>
        <CardTitle>{metric === "revenue" ? "Revenue" : "Orders"} over time</CardTitle>
        <CardDescription>
          Per {trend.granularity}, completed orders. Gray line is the previous period.
        </CardDescription>
      </CardHeader>
      <CardContent className="flex flex-col gap-3">
        {/* Controls sit in their own row so they never squeeze the title on phones. */}
        <div className="flex flex-wrap items-center justify-between gap-2">
          {view === "chart" ? (
            <div className="flex flex-wrap gap-x-4 gap-y-1 text-xs text-muted-foreground" aria-hidden>
              <LegendKey className="bg-chart-1" label="This period" />
              <LegendKey className="bg-chart-muted" label="Previous period" />
              {hasPartial && <LegendKey className="bg-chart-1/35" label={`Partial ${trend.granularity}`} />}
            </div>
          ) : (
            <span />
          )}
          <div className="flex gap-2">
            <Toggle
              label="Metric"
              value={metric}
              onChange={setMetric}
              options={[
                ["revenue", "Revenue"],
                ["orders", "Orders"],
              ]}
            />
            <Toggle
              label="View"
              value={view}
              onChange={setView}
              options={[
                ["chart", "Chart"],
                ["table", "Table"],
              ]}
            />
          </div>
        </div>
        {view === "chart" ? (
          <>
            <div className="h-72">
              <ResponsiveContainer width="100%" height="100%">
                <LineChart data={data} margin={{ top: 8, right: 12, bottom: 0, left: 0 }}>
                  <CartesianGrid vertical={false} stroke="var(--chart-grid)" />
                  <XAxis
                    dataKey="date"
                    tickFormatter={(d: string) => formatDate(d, dateStyle)}
                    tick={{ fill: "var(--muted-foreground)", fontSize: 12 }}
                    tickLine={false}
                    axisLine={{ stroke: "var(--chart-grid)" }}
                    minTickGap={24}
                  />
                  <YAxis
                    tickFormatter={fmtAxis}
                    tick={{ fill: "var(--muted-foreground)", fontSize: 12 }}
                    tickLine={false}
                    axisLine={false}
                    width={56}
                  />
                  <Tooltip
                    cursor={{ stroke: "var(--chart-muted)", strokeWidth: 1 }}
                    content={({ active, payload }) => {
                      const row = active ? payload?.[0]?.payload : null;
                      if (!row) return null;
                      return (
                        <div className="rounded-lg bg-popover px-3 py-2 text-xs text-popover-foreground shadow-md ring-1 ring-foreground/10">
                          <TooltipRow color="bg-chart-1" label={formatDate(row.date)} value={fmt(row.value)} />
                          {row.partialNote && <p className="pt-0.5 text-muted-foreground">({row.partialNote})</p>}
                          {row.previousDate && row.previous !== null && (
                            <TooltipRow
                              color="bg-chart-muted"
                              label={formatDate(row.previousDate)}
                              value={fmt(row.previous)}
                            />
                          )}
                        </div>
                      );
                    }}
                  />
                  <Line
                    dataKey="previous"
                    name="Previous period"
                    stroke="var(--chart-muted)"
                    strokeWidth={1.5}
                    dot={false}
                    activeDot={{ r: 4, strokeWidth: 2, stroke: "var(--card)" }}
                    isAnimationActive={false}
                  />
                  <Line
                    dataKey="partial"
                    name="Partial bucket"
                    stroke="var(--chart-1)"
                    strokeOpacity={0.35}
                    strokeWidth={2}
                    dot={false}
                    activeDot={false}
                    isAnimationActive={false}
                  />
                  <Line
                    dataKey="current"
                    name="This period"
                    stroke="var(--chart-1)"
                    strokeWidth={2}
                    dot={false}
                    activeDot={{ r: 4, strokeWidth: 2, stroke: "var(--card)" }}
                    isAnimationActive={false}
                  />
                </LineChart>
              </ResponsiveContainer>
            </div>
          </>
        ) : (
          <div className="max-h-80 overflow-y-auto">
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead>{bucketLabel}</TableHead>
                  <TableHead className="text-right">This period</TableHead>
                  <TableHead className="text-right">Previous</TableHead>
                  <TableHead className="text-right">Change</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody className="tabular-nums">
                {data.map((row) => (
                  <TableRow key={row.date}>
                    <TableCell>
                      {formatDate(row.date, trend.granularity === "month" ? "month" : "medium")}
                      {row.partialNote && (
                        <span className="ml-1.5 text-xs text-muted-foreground">({row.partialNote})</span>
                      )}
                    </TableCell>
                    <TableCell className="text-right">{fmt(row.value)}</TableCell>
                    <TableCell className="text-right text-muted-foreground">
                      {row.previous === null ? "—" : fmt(row.previous)}
                    </TableCell>
                    <TableCell className="text-right">
                      <Delta change={row.previous === null ? null : percentChange(row.value, row.previous)} />
                    </TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          </div>
        )}
      </CardContent>
    </Card>
  );
}

function LegendKey({ className, label }: { className: string; label: string }) {
  return (
    <span className="inline-flex items-center gap-1.5">
      <span className={cn("h-0.5 w-4 rounded-full", className)} />
      {label}
    </span>
  );
}

function TooltipRow({ color, label, value }: { color: string; label: string; value: string }) {
  return (
    <div className="flex items-center gap-2 py-0.5">
      <span className={cn("size-2 rounded-full", color)} />
      <span className="text-muted-foreground">{label}</span>
      <span className="ml-auto pl-3 font-medium tabular-nums">{value}</span>
    </div>
  );
}

/** Small segmented control (radio-group semantics for screen readers). */
export function Toggle<T extends string>({
  label,
  value,
  onChange,
  options,
}: {
  label: string;
  value: T;
  onChange: (v: T) => void;
  options: [T, string][];
}) {
  // Radio-group keyboard pattern: one Tab stop, arrow keys move and select.
  const onKeyDown = (event: React.KeyboardEvent<HTMLDivElement>) => {
    const step = { ArrowRight: 1, ArrowDown: 1, ArrowLeft: -1, ArrowUp: -1 }[event.key];
    if (!step) return;
    event.preventDefault();
    const index = options.findIndex(([v]) => v === value);
    const next = (index + step + options.length) % options.length;
    onChange(options[next][0]);
    event.currentTarget.querySelectorAll<HTMLButtonElement>('[role="radio"]')[next]?.focus();
  };

  return (
    <div role="radiogroup" aria-label={label} className="inline-flex rounded-lg bg-muted p-0.5" onKeyDown={onKeyDown}>
      {options.map(([v, text]) => (
        <button
          key={v}
          type="button"
          role="radio"
          aria-checked={value === v}
          tabIndex={value === v ? 0 : -1}
          onClick={() => onChange(v)}
          className={cn(
            "rounded-md px-2.5 py-1 text-xs font-medium transition-colors focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none",
            value === v ? "bg-background text-foreground shadow-sm" : "text-muted-foreground hover:text-foreground",
          )}
        >
          {text}
        </button>
      ))}
    </div>
  );
}
