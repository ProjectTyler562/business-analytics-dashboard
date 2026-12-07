import type { Metadata } from "next";
import { PlusIcon } from "lucide-react";
import Link from "next/link";
import { Suspense } from "react";
import { NoticeToast } from "@/components/records/form-kit";
import { Pagination, SearchBox, SortHeader } from "@/components/records/list-controls";
import { EmptyRows, ListSkeleton, PageHeader } from "@/components/records/record-ui";
import { PendingArea, UrlStateProvider } from "@/components/url-state";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { Table, TableBody, TableCell, TableHeader, TableRow } from "@/components/ui/table";
import { formatCurrency, formatDate, formatNumber } from "@/lib/format";
import { isReadOnly } from "@/lib/read-only";
import { parseListParams } from "@/lib/list-params";
import { CUSTOMER_SORTS, listCustomers } from "@/lib/queries/records";

export const metadata: Metadata = { title: "Customers" };

const DEFAULTS = { sort: "name", dir: "asc", page: 1 } as const;

export default function CustomersPage({ searchParams }: PageProps<"/customers">) {
  return (
    <div className="mx-auto flex max-w-7xl flex-col gap-4">
      <PageHeader title="Customers" description="Who buys from you, and how much. Revenue counts completed orders only.">
        {!isReadOnly() && (
<Button nativeButton={false} render={<Link href="/customers/new" />}>
          <PlusIcon aria-hidden />
          New customer
        </Button>
)}
      </PageHeader>
      <Suspense fallback={<ListSkeleton />}>
        <CustomerList searchParams={searchParams} />
      </Suspense>
    </div>
  );
}

async function CustomerList({ searchParams }: { searchParams: PageProps<"/customers">["searchParams"] }) {
  const state = parseListParams(await searchParams, CUSTOMER_SORTS, DEFAULTS);
  const { rows, total } = await listCustomers(state);

  return (
    <UrlStateProvider>
      <NoticeToast noun="Customer" />
      <SearchBox state={state} defaults={DEFAULTS} label="Search customers" placeholder="Search name or email" />
      <PendingArea className="flex flex-col gap-3">
        <Card className="py-0">
          <CardContent className="px-0">
            {rows.length === 0 ? (
              <EmptyRows
                message={state.q ? "No customers match your search." : "No customers yet."}
                resetHref={state.q ? "/customers" : undefined}
              />
            ) : (
              <Table>
                <TableHeader>
                  <TableRow>
                    <SortHeader state={state} defaults={DEFAULTS} column="name" label="Customer" className="pl-4" />
                    <SortHeader state={state} defaults={DEFAULTS} column="email" label="Email" className="hidden md:table-cell" />
                    <SortHeader state={state} defaults={DEFAULTS} column="location" label="Location" className="hidden lg:table-cell" />
                    <SortHeader state={state} defaults={DEFAULTS} column="orders" label="Orders" firstDir="desc" className="text-right" />
                    <SortHeader state={state} defaults={DEFAULTS} column="revenue" label="Revenue" firstDir="desc" className="pr-4 text-right sm:pr-2" />
                    <SortHeader state={state} defaults={DEFAULTS} column="lastOrder" label="Last order" firstDir="desc" className="hidden pr-4 text-right sm:table-cell" />
                  </TableRow>
                </TableHeader>
                <TableBody className="tabular-nums">
                  {rows.map((c) => (
                    <TableRow key={c.id}>
                      <TableCell className="max-w-48 truncate pl-4 font-medium">
                        <Link href={`/customers/${c.id}`} className="hover:underline">
                          {c.name}
                        </Link>
                      </TableCell>
                      <TableCell className="hidden max-w-64 truncate text-muted-foreground md:table-cell">{c.email}</TableCell>
                      <TableCell className="hidden lg:table-cell">
                        {[c.city, c.state].filter(Boolean).join(", ") || "—"}
                      </TableCell>
                      <TableCell className="text-right">{formatNumber(c.orders)}</TableCell>
                      <TableCell className="pr-4 text-right sm:pr-2">{formatCurrency(c.revenue)}</TableCell>
                      <TableCell className="hidden pr-4 text-right sm:table-cell">
                        {c.lastOrder ? formatDate(c.lastOrder) : "—"}
                      </TableCell>
                    </TableRow>
                  ))}
                </TableBody>
              </Table>
            )}
          </CardContent>
        </Card>
        <Pagination state={state} defaults={DEFAULTS} total={total} noun="customers" />
      </PendingArea>
    </UrlStateProvider>
  );
}
