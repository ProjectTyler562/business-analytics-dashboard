import { Skeleton } from "@/components/ui/skeleton";

/** Shown only on the first load. Filter changes keep the old view, dimmed. */
export function DashboardSkeleton() {
  return (
    <div className="flex flex-col gap-4" aria-busy aria-label="Loading dashboard">
      <Skeleton className="h-15 w-full rounded-xl" />
      <div className="grid grid-cols-2 gap-3 md:grid-cols-3 xl:grid-cols-6">
        {Array.from({ length: 6 }, (_, i) => (
          <Skeleton key={i} className="h-24 rounded-xl" />
        ))}
      </div>
      <Skeleton className="h-96 rounded-xl" />
      <div className="grid gap-4 lg:grid-cols-2">
        <Skeleton className="h-72 rounded-xl" />
        <Skeleton className="h-72 rounded-xl" />
      </div>
    </div>
  );
}
