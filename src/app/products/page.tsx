import type { Metadata } from "next";
import { PlusIcon } from "lucide-react";
import Link from "next/link";
import { Suspense } from "react";
import { NoticeToast } from "@/components/records/form-kit";
import { FilterSelect, Pagination, SearchBox, SortHeader } from "@/components/records/list-controls";
import { ActiveBadge, EmptyRows, ListSkeleton, PageHeader } from "@/components/records/record-ui";
import { PendingArea, UrlStateProvider } from "@/components/url-state";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { formatCurrency, formatNumber, formatPercent } from "@/lib/format";
import { isReadOnly } from "@/lib/read-only";
import { parseListParams } from "@/lib/list-params";
import { listProducts, PRODUCT_SORTS } from "@/lib/queries/records";

export const metadata: Metadata = { title: "Products" };

const DEFAULTS = { sort: "name", dir: "asc", status: "all", page: 1 } as const;
const STATUS_ITEMS = { all: "All products", active: "Active only", inactive: "Inactive only" };

export default function ProductsPage({ searchParams }: PageProps<"/products">) {
  return (
    <div className="mx-auto flex max-w-7xl flex-col gap-4">
      <PageHeader title="Products" description="Your catalog: prices, costs and what has sold.">
        {!isReadOnly() && (
          <Button nativeButton={false} render={<Link href="/products/new" />}>
            <PlusIcon aria-hidden />
            New product
          </Button>
        )}
      </PageHeader>
      <Suspense fallback={<ListSkeleton />}>
        <ProductList searchParams={searchParams} />
      </Suspense>
    </div>
  );
}

async function ProductList({ searchParams }: { searchParams: PageProps<"/products">["searchParams"] }) {
  const raw = await searchParams;
  const params = parseListParams(raw, PRODUCT_SORTS, DEFAULTS);
  const status = raw.status === "active" || raw.status === "inactive" ? raw.status : "all";
  const { rows, total } = await listProducts({ ...params, status });
  const state = { ...params, status };
  const filtered = Boolean(params.q) || status !== "all";

  return (
    <UrlStateProvider>
      <NoticeToast noun="Product" />
      <div className="flex flex-wrap gap-2">
        <SearchBox state={state} defaults={DEFAULTS} label="Search products" placeholder="Search name or SKU" />
        <FilterSelect state={state} defaults={DEFAULTS} name="status" label="Status" items={STATUS_ITEMS} />
      </div>
      <PendingArea className="flex flex-col gap-3">
        <Card className="py-0">
          <CardContent className="px-0">
            {rows.length === 0 ? (
              <EmptyRows
                message={filtered ? "No products match your search." : "No products yet."}
                resetHref={filtered ? "/products" : undefined}
              />
            ) : (
              <Table>
                <TableHeader>
                  <TableRow>
                    <SortHeader state={state} defaults={DEFAULTS} column="name" label="Product" className="pl-4" />
                    <SortHeader state={state} defaults={DEFAULTS} column="sku" label="SKU" className="hidden md:table-cell" />
                    <SortHeader state={state} defaults={DEFAULTS} column="category" label="Category" className="hidden sm:table-cell" />
                    <SortHeader state={state} defaults={DEFAULTS} column="price" label="Price" firstDir="desc" className="text-right" />
                    <SortHeader state={state} defaults={DEFAULTS} column="margin" label="Margin" firstDir="desc" className="hidden text-right md:table-cell" />
                    <SortHeader state={state} defaults={DEFAULTS} column="units" label="Units sold" firstDir="desc" className="hidden text-right lg:table-cell" />
                    <TableHead className="pr-4">Status</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody className="tabular-nums">
                  {rows.map((p) => (
                    <TableRow key={p.id}>
                      <TableCell className="max-w-48 truncate pl-4 font-medium sm:max-w-72">
                        <Link href={`/products/${p.id}`} className="hover:underline">
                          {p.name}
                        </Link>
                      </TableCell>
                      <TableCell className="hidden font-mono text-xs text-muted-foreground md:table-cell">{p.sku}</TableCell>
                      <TableCell className="hidden sm:table-cell">
                        <Badge variant="secondary">{p.category}</Badge>
                      </TableCell>
                      <TableCell className="text-right">{formatCurrency(p.price, true)}</TableCell>
                      <TableCell className="hidden text-right md:table-cell">
                        {p.price > 0 ? formatPercent(((p.price - p.cost) / p.price) * 100) : "—"}
                      </TableCell>
                      <TableCell className="hidden text-right lg:table-cell">{formatNumber(p.units)}</TableCell>
                      <TableCell className="pr-4">
                        <ActiveBadge active={p.isActive} />
                      </TableCell>
                    </TableRow>
                  ))}
                </TableBody>
              </Table>
            )}
          </CardContent>
        </Card>
        <Pagination state={state} defaults={DEFAULTS} total={total} noun="products" />
      </PendingArea>
    </UrlStateProvider>
  );
}
