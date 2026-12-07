import type { Metadata } from "next";
import { PlusIcon, ReceiptIcon } from "lucide-react";
import Link from "next/link";
import { notFound } from "next/navigation";
import { Suspense } from "react";
import { CustomerForm } from "@/components/records/customer-form";
import { ConfirmButton, NoticeToast } from "@/components/records/form-kit";
import { FormSkeleton, PageHeader } from "@/components/records/record-ui";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { deleteCustomer } from "@/lib/actions/customers";
import { formatCurrency, formatDate, formatNumber } from "@/lib/format";
import { isReadOnly } from "@/lib/read-only";
import { getCustomer, parseId } from "@/lib/queries/records";

export const metadata: Metadata = { title: "Customer" };

export default function CustomerPage({ params }: PageProps<"/customers/[id]">) {
  return (
    <div className="mx-auto flex max-w-3xl flex-col gap-4">
      <Suspense
        fallback={
          <>
            <PageHeader title="Customer" back={{ href: "/customers", label: "Customers" }} />
            <FormSkeleton />
          </>
        }
      >
        <CustomerEditor params={params} />
      </Suspense>
    </div>
  );
}

async function CustomerEditor({ params }: { params: PageProps<"/customers/[id]">["params"] }) {
  const id = parseId((await params).id);
  const customer = id ? await getCustomer(id) : null;
  if (!customer) notFound();

  const name = `${customer.firstName} ${customer.lastName}`;
  const readOnly = isReadOnly();
  const stats = [
    { label: "Completed orders", value: formatNumber(customer.completedOrders) },
    { label: "Revenue", value: formatCurrency(customer.revenue) },
    { label: "First order", value: customer.firstOrder ? formatDate(customer.firstOrder) : "—" },
    { label: "Last order", value: customer.lastOrder ? formatDate(customer.lastOrder) : "—" },
  ];

  return (
    <>
      <NoticeToast noun="Customer" />
      <PageHeader
        title={name}
        back={{ href: "/customers", label: "Customers" }}
        description={`Customer since ${formatDate(customer.createdAt)}`}
      >
        <Button variant="outline" nativeButton={false} render={<Link href={`/orders?customer=${customer.id}`} />}>
          <ReceiptIcon aria-hidden />
          View orders ({formatNumber(customer.orders)})
        </Button>
        {!readOnly && (
          <>
        <Button variant="outline" nativeButton={false} render={<Link href={`/orders/new?customer=${customer.id}`} />}>
          <PlusIcon aria-hidden />
          New order
        </Button>
        {customer.orders === 0 && (
          // Customers with orders can't be deleted: the database's foreign key protects order history.
          <ConfirmButton
            triggerLabel="Delete"
            title={`Delete ${name}?`}
            description="This customer has no orders, so they can be removed permanently. This can't be undone."
            confirmLabel="Delete customer"
            action={deleteCustomer.bind(null, customer.id)}
          />
        )}
          </>
        )}
      </PageHeader>
      <Card>
        <CardContent>
          <dl className="grid grid-cols-2 gap-4 sm:grid-cols-4">
            {stats.map((s) => (
              <div key={s.label}>
                <dt className="text-xs text-muted-foreground">{s.label}</dt>
                <dd className="text-lg font-semibold tabular-nums">{s.value}</dd>
              </div>
            ))}
          </dl>
        </CardContent>
      </Card>
      <CustomerForm key={customer.id} customer={customer} readOnly={readOnly} />
    </>
  );
}
