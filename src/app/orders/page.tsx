import type { Metadata } from "next";
import { PlusIcon, XIcon } from "lucide-react";
import Link from "next/link";
import { Suspense } from "react";
import { NoticeToast } from "@/components/records/form-kit";
import { FilterSelect, Pagination, SearchBox, SortHeader } from "@/components/records/list-controls";
import { EmptyRows, ListSkeleton, PageHeader, StatusBadge } from "@/components/records/record-ui";
import { PendingArea, UrlStateProvider } from "@/components/url-state";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { formatCurrency, formatDate, formatNumber } from "@/lib/format";
import { isReadOnly } from "@/lib/read-only";
import { listHref, parseListParams } from "@/lib/list-params";
import { getCustomer, listOrders, ORDER_SORTS, parseId } from "@/lib/queries/records";
import { ORDER_STATUSES, type OrderStatus } from "@/lib/validation";

export const metadata: Metadata = { title: "Orders" };

const DEFAULTS = { sort: "date", dir: "desc", status: "all", page: 1 } as const;
const STATUS_ITEMS = { all: "All statuses", ...ORDER_STATUSES };

export default function OrdersPage({ searchParams }: PageProps<"/orders">) {
  return (
    <div className="mx-auto flex max-w-7xl flex-col gap-4">
      <PageHeader title="Orders" description="Every sale, newest first. Search by customer or order number.">
        {!isReadOnly() && (
<Button nativeButton={false} render={<Link href="/orders/new" />}>
          <PlusIcon aria-hidden />
          New order
        </Button>
)}
      </PageHeader>
      <Suspense fallback={<ListSkeleton />}>
        <OrderList searchParams={searchParams} />
      </Suspense>
    </div>
  );
}

async function OrderList({ searchParams }: { searchParams: PageProps<"/orders">["searchParams"] }) {
  const raw = await searchParams;
  const params = parseListParams(raw, ORDER_SORTS, DEFAULTS);
  const statusRaw = typeof raw.status === "string" ? raw.status : "";
  const status = statusRaw in ORDER_STATUSES ? (statusRaw as OrderStatus) : null;
  const customerId = typeof raw.customer === "string" ? parseId(raw.customer) : null;

  const [{ rows, total }, customer] = await Promise.all([
    listOrders({ ...params, status, customerId }),
    customerId ? getCustomer(customerId) : null,
  ]);
  const state = { ...params, status: status ?? "all", customer: customerId };
  const filtered = Boolean(params.q) || status !== null || customerId !== null;

  return (
    <UrlStateProvider>
      <NoticeToast noun="Order" />
      <div className="flex flex-wrap items-center gap-2">
        <SearchBox state={state} defaults={DEFAULTS} label="Search orders" placeholder="Customer, email or #order" />
        <FilterSelect state={state} defaults={DEFAULTS} name="status" label="Status" items={STATUS_ITEMS} />
        {customerId && (
          <Badge variant="secondary" className="h-8 gap-1 pr-1 text-sm">
            Customer: {customer ? `${customer.firstName} ${customer.lastName}` : `#${customerId}`}
            <Link
              href={listHref("/orders", { ...state, customer: null, page: 1 }, DEFAULTS)}
              aria-label="Remove customer filter"
              className="rounded-sm p-0.5 hover:bg-muted-foreground/20"
            >
              <XIcon className="size-3.5" aria-hidden />
            </Link>
          </Badge>
        )}
      </div>
      <PendingArea className="flex flex-col gap-3">
        <Card className="py-0">
          <CardContent className="px-0">
            {rows.length === 0 ? (
              <EmptyRows
                message={filtered ? "No orders match these filters." : "No orders yet."}
                resetHref={filtered ? "/orders" : undefined}
              />
            ) : (
              <Table>
                <TableHeader>
                  <TableRow>
                    <SortHeader state={state} defaults={DEFAULTS} column="id" label="Order" firstDir="desc" className="pl-4" />
                    <SortHeader state={state} defaults={DEFAULTS} column="date" label="Date" firstDir="desc" />
                    <SortHeader state={state} defaults={DEFAULTS} column="customer" label="Customer" className="hidden sm:table-cell" />
                    <TableHead>Status</TableHead>
                    <TableHead className="hidden lg:table-cell">Channel</TableHead>
                    <SortHeader state={state} defaults={DEFAULTS} column="items" label="Items" firstDir="desc" className="hidden text-right md:table-cell" />
                    <SortHeader state={state} defaults={DEFAULTS} column="total" label="Total" firstDir="desc" className="pr-4 text-right" />
                  </TableRow>
                </TableHeader>
                <TableBody className="tabular-nums">
                  {rows.map((o) => (
                    <TableRow key={o.id}>
                      <TableCell className="pl-4 font-medium">
                        <Link href={`/orders/${o.id}`} className="hover:underline">
                          #{o.id}
                        </Link>
                      </TableCell>
                      <TableCell className="whitespace-nowrap">{formatDate(o.orderDate)}</TableCell>
                      <TableCell className="hidden max-w-48 truncate sm:table-cell">
                        <Link href={`/customers/${o.customerId}`} className="hover:underline">
                          {o.customer}
                        </Link>
                      </TableCell>
                      <TableCell>
                        <StatusBadge status={o.status} compact />
                      </TableCell>
                      <TableCell className="hidden lg:table-cell">{o.channel === "online" ? "Online" : "In store"}</TableCell>
                      <TableCell className="hidden text-right md:table-cell">{formatNumber(o.items)}</TableCell>
                      <TableCell className="pr-4 text-right">{formatCurrency(o.total, true)}</TableCell>
                    </TableRow>
                  ))}
                </TableBody>
              </Table>
            )}
          </CardContent>
        </Card>
        <Pagination state={state} defaults={DEFAULTS} total={total} noun="orders" />
      </PendingArea>
    </UrlStateProvider>
  );
}
