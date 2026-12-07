import { SearchXIcon, SparklesIcon } from "lucide-react";
import Link from "next/link";
import { Suspense } from "react";
import { CategoryBreakdown, ChannelSplit, TopProducts } from "@/components/dashboard/breakdowns";
import { DashboardSkeleton } from "@/components/dashboard/dashboard-skeleton";
import { FilterBar } from "@/components/dashboard/filter-bar";
import { KpiCards } from "@/components/dashboard/kpi-cards";
import { TrendChart } from "@/components/dashboard/trend-chart";
import { Button } from "@/components/ui/button";
import { PendingArea, UrlStateProvider } from "@/components/url-state";
import { Card, CardContent } from "@/components/ui/card";
import { filtersToUrl } from "@/lib/filters";
import { formatDate, formatDateRange } from "@/lib/format";
import {
  getCategoryBreakdown,
  getChannelBreakdown,
  getKpis,
  getTopProducts,
  getTrend,
  resolveFilters,
} from "@/lib/queries/dashboard";

/**
 * The page itself does no data work, so its heading is part of the static
 * shell and appears instantly. Everything that depends on the URL or the
 * database is inside <Suspense> and streams in once the queries finish.
 */
export default function DashboardPage({ searchParams }: PageProps<"/">) {
  return (
    <div className="mx-auto flex max-w-7xl flex-col gap-4">
      <header>
        <h1 className="text-2xl font-semibold tracking-tight">Sales dashboard</h1>
        <p className="text-sm text-muted-foreground">Revenue, orders and customers for Northside Coffee &amp; Tea.</p>
      </header>
      <Suspense fallback={<DashboardSkeleton />}>
        <Dashboard searchParams={searchParams} />
      </Suspense>
    </div>
  );
}

async function Dashboard({ searchParams }: { searchParams: PageProps<"/">["searchParams"] }) {
  const { filters, options } = await resolveFilters(await searchParams);

  // All five queries run in parallel; the page waits for the slowest one.
  const [kpis, trend, categories, channels, products] = await Promise.all([
    getKpis(filters),
    getTrend(filters),
    getCategoryBreakdown(filters),
    getChannelBreakdown(filters),
    getTopProducts(filters, 10),
  ]);
  const isEmpty = kpis.current.orders === 0 && kpis.current.settledOrders === 0;

  return (
    <UrlStateProvider>
      <FilterBar filters={filters} options={options} />
      <div className="flex flex-wrap items-center justify-between gap-2">
        <p className="text-xs text-muted-foreground">
          Showing {formatDateRange(filters.from, filters.to)}, compared with{" "}
          {formatDateRange(kpis.previousRange.from, kpis.previousRange.to)}. Data through{" "}
          {formatDate(options.latest)}.
        </p>
        {!isEmpty && (
          <Button variant="outline" size="sm" nativeButton={false} render={<Link href={`/insights${filtersToUrl(filters)}`} />}>
            <SparklesIcon aria-hidden />
            AI insights for this view
          </Button>
        )}
      </div>
      <PendingArea>
        {isEmpty ? (
          <EmptyState />
        ) : (
          <div className="flex flex-col gap-4">
            <KpiCards kpis={kpis} />
            <TrendChart trend={trend} />
            <div className="grid gap-4 lg:grid-cols-[3fr_2fr]">
              <CategoryBreakdown rows={categories} />
              <ChannelSplit rows={channels} />
            </div>
            <TopProducts rows={products} />
          </div>
        )}
      </PendingArea>
    </UrlStateProvider>
  );
}

function EmptyState() {
  return (
    <Card>
      <CardContent className="flex flex-col items-center gap-3 py-12 text-center">
        <SearchXIcon className="size-8 text-muted-foreground" aria-hidden />
        <div>
          <p className="font-medium">No orders match these filters</p>
          <p className="text-sm text-muted-foreground">Try a wider date range or remove a filter.</p>
        </div>
        <Button variant="outline" size="sm" nativeButton={false} render={<Link href="/" />}>
          Reset filters
        </Button>
      </CardContent>
    </Card>
  );
}
