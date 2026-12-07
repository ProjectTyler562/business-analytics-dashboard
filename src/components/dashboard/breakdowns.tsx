import { Badge } from "@/components/ui/badge";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { CHANNELS, percentChange } from "@/lib/filters";
import { formatCurrency, formatNumber, formatPercent } from "@/lib/format";
import type { CategoryRow, ChannelRow, ProductRow } from "@/lib/queries/dashboard";
import { Delta } from "./delta";

/**
 * Revenue by category as ranked horizontal bars. Every bar carries its value
 * as a label, so the chart doubles as its own table. One color for all bars:
 * the bar length already shows size, so color would add nothing.
 */
export function CategoryBreakdown({ rows }: { rows: CategoryRow[] }) {
  const total = rows.reduce((s, r) => s + r.revenue, 0);
  const max = Math.max(...rows.map((r) => r.revenue), 1);
  return (
    <Card>
      <CardHeader>
        <CardTitle>Revenue by category</CardTitle>
        <CardDescription>Share of revenue and change vs the previous period</CardDescription>
      </CardHeader>
      <CardContent>
        {rows.length === 0 ? (
          <p className="py-6 text-center text-sm text-muted-foreground">No sales in this selection.</p>
        ) : (
          <ul className="flex flex-col gap-3">
            {rows.map((r) => (
              <li key={r.id} className="grid grid-cols-[minmax(0,1fr)_7.5rem] gap-x-3 gap-y-1">
                <span className="truncate text-sm">{r.name}</span>
                <span className="text-right text-sm font-medium tabular-nums">{formatCurrency(r.revenue)}</span>
                <div className="h-2 rounded-full bg-muted" aria-hidden>
                  <div
                    className="h-2 rounded-full bg-chart-1"
                    style={{ width: `${Math.max((r.revenue / max) * 100, r.revenue > 0 ? 1 : 0)}%` }}
                  />
                </div>
                <span className="flex items-center justify-end gap-2 text-xs text-muted-foreground tabular-nums">
                  {total > 0 ? formatPercent((r.revenue / total) * 100, 0) : "—"}
                  <Delta change={percentChange(r.revenue, r.previousRevenue)} />
                </span>
              </li>
            ))}
          </ul>
        )}
      </CardContent>
    </Card>
  );
}

/**
 * Online vs in-store as one segmented bar: part-to-whole with only two parts
 * reads best as a single bar with the numbers next to it.
 */
export function ChannelSplit({ rows }: { rows: ChannelRow[] }) {
  const total = rows.reduce((s, r) => s + r.revenue, 0);
  const ordered = (Object.keys(CHANNELS) as (keyof typeof CHANNELS)[]).map(
    (channel) => rows.find((r) => r.channel === channel) ?? { channel, revenue: 0, orders: 0 },
  );
  // Color follows the channel, not its rank: online is always slot 1.
  const color = { online: "bg-chart-1", in_store: "bg-chart-2" } as const;

  return (
    <Card>
      <CardHeader>
        <CardTitle>Sales channel</CardTitle>
        <CardDescription>Revenue split between online and in-store</CardDescription>
      </CardHeader>
      <CardContent className="flex flex-col gap-4">
        {total === 0 ? (
          <p className="py-6 text-center text-sm text-muted-foreground">No sales in this selection.</p>
        ) : (
          <>
            <div className="flex h-3 gap-0.5 overflow-hidden rounded-full" aria-hidden>
              {ordered
                .filter((r) => r.revenue > 0)
                .map((r) => (
                  <div key={r.channel} className={color[r.channel]} style={{ width: `${(r.revenue / total) * 100}%` }} />
                ))}
            </div>
            <dl className="grid grid-cols-2 gap-3">
              {ordered.map((r) => (
                <div key={r.channel} className="flex flex-col gap-0.5">
                  <dt className="flex items-center gap-1.5 text-xs text-muted-foreground">
                    <span className={`size-2 rounded-full ${color[r.channel]}`} aria-hidden />
                    {CHANNELS[r.channel]}
                  </dt>
                  <dd className="text-lg font-semibold">{formatPercent((r.revenue / total) * 100, 0)}</dd>
                  <dd className="text-xs text-muted-foreground tabular-nums">
                    {formatCurrency(r.revenue)} · {formatNumber(r.orders)} orders
                  </dd>
                </div>
              ))}
            </dl>
          </>
        )}
      </CardContent>
    </Card>
  );
}

export function TopProducts({ rows }: { rows: ProductRow[] }) {
  return (
    <Card>
      <CardHeader>
        <CardTitle>Top products</CardTitle>
        <CardDescription>Ranked by revenue in the selected period</CardDescription>
      </CardHeader>
      <CardContent>
        {rows.length === 0 ? (
          <p className="py-6 text-center text-sm text-muted-foreground">No sales in this selection.</p>
        ) : (
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead className="hidden w-8 sm:table-cell">#</TableHead>
                <TableHead>Product</TableHead>
                <TableHead className="hidden sm:table-cell">Category</TableHead>
                <TableHead className="hidden text-right sm:table-cell">Units</TableHead>
                <TableHead className="text-right">Revenue</TableHead>
                <TableHead className="hidden text-right md:table-cell">Margin</TableHead>
                <TableHead className="text-right">Change</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody className="tabular-nums">
              {rows.map((r, i) => (
                <TableRow key={r.id}>
                  <TableCell className="hidden text-muted-foreground sm:table-cell">{i + 1}</TableCell>
                  <TableCell className="max-w-36 truncate font-medium sm:max-w-48">{r.name}</TableCell>
                  <TableCell className="hidden sm:table-cell">
                    <Badge variant="secondary">{r.category}</Badge>
                  </TableCell>
                  <TableCell className="hidden text-right sm:table-cell">{formatNumber(r.units)}</TableCell>
                  <TableCell className="text-right">{formatCurrency(r.revenue)}</TableCell>
                  <TableCell className="hidden text-right md:table-cell">
                    {r.revenue > 0 ? formatPercent((r.grossProfit / r.revenue) * 100) : "—"}
                  </TableCell>
                  <TableCell className="text-right">
                    <Delta change={percentChange(r.revenue, r.previousRevenue)} />
                  </TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        )}
      </CardContent>
    </Card>
  );
}
