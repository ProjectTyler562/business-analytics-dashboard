import type { Metadata } from "next";
import { Suspense } from "react";
import { OrderForm } from "@/components/records/order-form";
import { FormSkeleton, PageHeader, ReadOnlyNotice } from "@/components/records/record-ui";
import { isReadOnly } from "@/lib/read-only";
import { getCustomerOptions, getProductOptions, parseId } from "@/lib/queries/records";

export const metadata: Metadata = { title: "New order" };

export default function NewOrderPage({ searchParams }: PageProps<"/orders/new">) {
  return (
    <div className="mx-auto flex max-w-3xl flex-col gap-4">
      <PageHeader title="New order" back={{ href: "/orders", label: "Orders" }} />
      {isReadOnly() ? (
        <ReadOnlyNotice backHref="/orders" backLabel="Back to orders" />
      ) : (
        <Suspense fallback={<FormSkeleton />}>
          <NewOrder searchParams={searchParams} />
        </Suspense>
      )}
    </div>
  );
}

async function NewOrder({ searchParams }: { searchParams: PageProps<"/orders/new">["searchParams"] }) {
  const { customer } = await searchParams;
  const [customers, products] = await Promise.all([getCustomerOptions(), getProductOptions()]);
  return (
    <OrderForm
      customers={customers}
      products={products}
      today={new Date().toISOString().slice(0, 10)}
      initialCustomerId={typeof customer === "string" ? parseId(customer) : null}
    />
  );
}
