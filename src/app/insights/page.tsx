import type { Metadata } from "next";
import { Suspense } from "react";
import { AiPanel } from "@/components/insights/ai-panel";
import { DashboardSkeleton } from "@/components/dashboard/dashboard-skeleton";
import { FilterBar } from "@/components/dashboard/filter-bar";
import { KpiCards } from "@/components/dashboard/kpi-cards";
import { PendingArea, UrlStateProvider } from "@/components/url-state";
import { aiConfigured, MODEL } from "@/lib/ai/client";
import { filtersToUrl } from "@/lib/filters";
import { formatDateRange } from "@/lib/format";
import { getKpis, resolveFilters } from "@/lib/queries/dashboard";

export const metadata: Metadata = { title: "AI Insights" };

// Server Actions on this page call Claude, which can take a while to answer.
export const maxDuration = 60;

export default function InsightsPage({ searchParams }: PageProps<"/insights">) {
  return (
    <div className="mx-auto flex max-w-7xl flex-col gap-4">
      <header>
        <h1 className="text-2xl font-semibold tracking-tight">AI insights</h1>
        <p className="text-sm text-muted-foreground">
          A plain-English read of the numbers, written by AI from the same verified data as the dashboard.
        </p>
      </header>
      <Suspense fallback={<DashboardSkeleton />}>
        <InsightsView searchParams={searchParams} />
      </Suspense>
    </div>
  );
}

async function InsightsView({ searchParams }: { searchParams: PageProps<"/insights">["searchParams"] }) {
  const { filters, options } = await resolveFilters(await searchParams);
  const kpis = await getKpis(filters);
  const search = filtersToUrl(filters);

  return (
    <UrlStateProvider>
      <FilterBar filters={filters} options={options} />
      <PendingArea className="flex flex-col gap-4">
        <section aria-labelledby="verified-heading" className="flex flex-col gap-2">
          <div>
            <h2 id="verified-heading" className="text-sm font-medium">
              Verified metrics
            </h2>
            <p className="text-xs text-muted-foreground">
              Calculated directly from the database for {formatDateRange(filters.from, filters.to)}, compared with{" "}
              {formatDateRange(kpis.previousRange.from, kpis.previousRange.to)}.
            </p>
          </div>
          <KpiCards kpis={kpis} />
        </section>
        {/* Keyed by the filters, so changing a filter clears answers about the old view. */}
        <AiPanel key={search} search={search} configured={aiConfigured()} model={MODEL} />
      </PendingArea>
    </UrlStateProvider>
  );
}
