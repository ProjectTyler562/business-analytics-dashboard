import { CheckCircle2Icon, CircleSlashIcon, ClockIcon, LockIcon, Undo2Icon } from "lucide-react";
import Link from "next/link";
import { cn } from "cn";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { Skeleton } from "@/components/ui/skeleton";
import { ORDER_STATUSES, type OrderStatus } from "@/lib/validation";

/** Server-safe presentational pieces shared by the record pages. */

export function PageHeader({
  title,
  description,
  back,
  children,
}: {
  title: React.ReactNode;
  description?: React.ReactNode;
  back?: { href: string; label: string };
  children?: React.ReactNode;
}) {
  return (
    <header className="flex flex-wrap items-end justify-between gap-3">
      <div className="min-w-0">
        {back && (
          <Link href={back.href} className="text-sm text-muted-foreground hover:text-foreground hover:underline">
            ← {back.label}
          </Link>
        )}
        <h1 className="text-2xl font-semibold tracking-tight">{title}</h1>
        {description && <p className="text-sm text-muted-foreground">{description}</p>}
      </div>
      {children && <div className="flex flex-wrap gap-2">{children}</div>}
    </header>
  );
}

const STATUS_STYLE: Record<OrderStatus, { icon: typeof ClockIcon; className: string }> = {
  completed: { icon: CheckCircle2Icon, className: "text-delta-good" },
  pending: { icon: ClockIcon, className: "text-muted-foreground" },
  refunded: { icon: Undo2Icon, className: "text-status-warning" },
  cancelled: { icon: CircleSlashIcon, className: "text-muted-foreground" },
};

/**
 * Status is never color alone: every status has its own icon and label.
 * `compact` keeps only the icon on phones (the label stays for screen readers
 * and as a tooltip) so narrow tables have room for their last column.
 */
export function StatusBadge({ status, compact = false }: { status: OrderStatus; compact?: boolean }) {
  const { icon: Icon, className } = STATUS_STYLE[status];
  const label = ORDER_STATUSES[status];
  return (
    <span className="inline-flex items-center gap-1.5 text-sm whitespace-nowrap" title={compact ? label : undefined}>
      <Icon className={cn("size-4", className)} aria-hidden />
      <span className={compact ? "sr-only sm:not-sr-only" : undefined}>{label}</span>
    </span>
  );
}

export function ActiveBadge({ active }: { active: boolean }) {
  return (
    <span className="inline-flex items-center gap-1.5 text-sm whitespace-nowrap">
      {active ? (
        <CheckCircle2Icon className="size-4 text-delta-good" aria-hidden />
      ) : (
        <CircleSlashIcon className="size-4 text-muted-foreground" aria-hidden />
      )}
      {active ? "Active" : "Inactive"}
    </span>
  );
}

export function EmptyRows({ message, resetHref }: { message: string; resetHref?: string }) {
  return (
    <div className="flex flex-col items-center gap-3 py-12 text-center">
      <p className="text-sm text-muted-foreground">{message}</p>
      {resetHref && (
        <Button variant="outline" size="sm" nativeButton={false} render={<Link href={resetHref} />}>
          Clear search and filters
        </Button>
      )}
    </div>
  );
}

export function ListSkeleton({ rows = 10 }: { rows?: number }) {
  return (
    <div className="flex flex-col gap-4" aria-busy aria-label="Loading">
      <Skeleton className="h-9 w-full max-w-md rounded-lg" />
      <Card>
        <CardContent className="flex flex-col gap-3">
          {Array.from({ length: rows }, (_, i) => (
            <Skeleton key={i} className="h-7 w-full" />
          ))}
        </CardContent>
      </Card>
    </div>
  );
}

export function FormSkeleton() {
  return (
    <Card aria-busy aria-label="Loading">
      <CardContent className="grid gap-5 sm:grid-cols-2">
        {Array.from({ length: 6 }, (_, i) => (
          <div key={i} className="flex flex-col gap-2">
            <Skeleton className="h-4 w-24" />
            <Skeleton className="h-9 w-full" />
          </div>
        ))}
      </CardContent>
    </Card>
  );
}

/** Shown in place of a "new record" form when the read-only demo is on. */
export function ReadOnlyNotice({ backHref, backLabel }: { backHref: string; backLabel: string }) {
  return (
    <Card>
      <CardContent className="flex flex-col items-center gap-3 py-8 text-center">
        <LockIcon className="size-5 text-muted-foreground" aria-hidden />
        <p className="text-sm text-muted-foreground">Adding new records is turned off in this demo.</p>
        <Button variant="outline" size="sm" nativeButton={false} render={<Link href={backHref} />}>
          {backLabel}
        </Button>
      </CardContent>
    </Card>
  );
}
