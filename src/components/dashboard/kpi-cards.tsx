import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Tooltip, TooltipContent, TooltipTrigger } from "@/components/ui/tooltip";
import { percentChange } from "@/lib/filters";
import { formatCurrency, formatNumber, formatPercent } from "@/lib/format";
import type { KpiComparison } from "@/lib/queries/dashboard";
import { Delta } from "./delta";

type Tile = {
  label: string;
  /** Plain-English definition, shown on hover. Matches src/lib/metrics.ts. */
  definition: string;
  value: string;
  change: number | null;
  unit?: "percent" | "points";
  goodWhen?: "up" | "down";
  detail?: string;
};

export function KpiCards({ kpis }: { kpis: KpiComparison }) {
  const { current: c, previous: p } = kpis;
  // Rates compare in percentage points (12% → 15% is +3 pts), everything else in %.
  const points = (a: number, b: number, hasBaseline: boolean) => (hasBaseline ? a - b : null);

  const tiles: Tile[] = [
    {
      label: "Revenue",
      definition: "Sum of quantity × unit price on completed orders. Excludes pending, refunded and cancelled orders.",
      value: formatCurrency(c.revenue),
      change: percentChange(c.revenue, p.revenue),
    },
    {
      label: "Orders",
      definition: "Number of completed orders.",
      value: formatNumber(c.orders),
      change: percentChange(c.orders, p.orders),
      detail: `${formatNumber(c.units)} units`,
    },
    {
      label: "Avg. order value",
      definition: "Revenue ÷ completed orders.",
      value: formatCurrency(c.aov, true),
      change: percentChange(c.aov, p.aov),
    },
    {
      label: "Gross margin",
      definition: "(Revenue − cost of goods) ÷ revenue, using the cost recorded at the time of each sale.",
      value: formatPercent(c.grossMargin),
      change: points(c.grossMargin, p.grossMargin, p.revenue > 0),
      unit: "points",
      detail: `${formatCurrency(c.grossProfit)} profit`,
    },
    {
      label: "Customers",
      definition: "Distinct customers with a completed order. New = their first-ever completed order falls in this period.",
      value: formatNumber(c.customers),
      change: percentChange(c.customers, p.customers),
      detail: `${formatNumber(c.newCustomers)} new`,
    },
    {
      label: "Refund rate",
      definition: "Refunded orders ÷ (completed + refunded orders). Lower is better.",
      value: formatPercent(c.refundRate),
      change: points(c.refundRate, p.refundRate, p.settledOrders > 0),
      unit: "points",
      goodWhen: "down",
      detail: `${formatNumber(c.refundedOrders)} refunded`,
    },
  ];

  return (
    <section aria-label="Key metrics" className="grid grid-cols-2 gap-3 md:grid-cols-3 xl:grid-cols-6">
      {tiles.map((t) => (
        <Card key={t.label} size="sm" className="gap-1">
          <CardHeader>
            <Tooltip>
              {/* A real button, so keyboard users can focus it and read the definition too. */}
              <TooltipTrigger className="w-fit cursor-help text-left text-sm text-muted-foreground underline decoration-dotted underline-offset-4">
                {t.label}
              </TooltipTrigger>
              <TooltipContent className="max-w-64">{t.definition}</TooltipContent>
            </Tooltip>
            <CardTitle className="text-2xl! font-semibold tracking-tight">{t.value}</CardTitle>
          </CardHeader>
          <CardContent className="flex flex-wrap items-center gap-x-2 gap-y-0.5">
            <Delta change={t.change} unit={t.unit} goodWhen={t.goodWhen} />
            {t.detail && <span className="text-xs text-muted-foreground">{t.detail}</span>}
          </CardContent>
        </Card>
      ))}
    </section>
  );
}
