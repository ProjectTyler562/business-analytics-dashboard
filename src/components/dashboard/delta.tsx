import { ArrowDownRightIcon, ArrowUpRightIcon, MinusIcon } from "lucide-react";
import { cn } from "cn";
import { formatSignedPercent } from "@/lib/format";

/**
 * A change vs the previous period. Color is never the only signal: there's
 * always an arrow and a signed number. `goodWhen` handles metrics where going
 * up is bad (refund rate).
 */
export function Delta({
  change,
  goodWhen = "up",
  unit = "percent",
  className,
}: {
  /** % change, or percentage-point change when unit = "points". null = no baseline. */
  change: number | null;
  goodWhen?: "up" | "down";
  unit?: "percent" | "points";
  className?: string;
}) {
  if (change === null || !Number.isFinite(change)) {
    return <span className={cn("text-xs text-muted-foreground", className)}>No prior data</span>;
  }
  const flat = Math.abs(change) < 0.05;
  const up = change > 0;
  const good = flat ? null : up === (goodWhen === "up");
  const Icon = flat ? MinusIcon : up ? ArrowUpRightIcon : ArrowDownRightIcon;
  const text =
    unit === "points"
      ? `${formatSignedPercent(change).replace("%", "")} pts`
      : formatSignedPercent(change);
  return (
    <span
      className={cn(
        "inline-flex items-center gap-0.5 text-xs font-medium tabular-nums",
        good === null ? "text-muted-foreground" : good ? "text-delta-good" : "text-delta-bad",
        className,
      )}
    >
      <Icon className="size-3.5" aria-hidden />
      {text}
      <span className="sr-only">{good === null ? "(no change)" : good ? "(improvement)" : "(decline)"}</span>
    </span>
  );
}
