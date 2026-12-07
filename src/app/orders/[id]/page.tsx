import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { Suspense } from "react";
import { ConfirmButton, NoticeToast } from "@/components/records/form-kit";
import { OrderForm } from "@/components/records/order-form";
import { FormSkeleton, PageHeader, StatusBadge } from "@/components/records/record-ui";
import { deleteOrder } from "@/lib/actions/orders";
import { formatCurrency, formatDate } from "@/lib/format";
import { isReadOnly } from "@/lib/read-only";
import { getCustomerOptions, getOrder, getProductOptions, parseId } from "@/lib/queries/records";

export const metadata: Metadata = { title: "Order" };

export default function OrderPage({ params }: PageProps<"/orders/[id]">) {
  return (
    <div className="mx-auto flex max-w-3xl flex-col gap-4">
      <Suspense
        fallback={
          <>
            <PageHeader title="Order" back={{ href: "/orders", label: "Orders" }} />
            <FormSkeleton />
          </>
        }
      >
        <OrderEditor params={params} />
      </Suspense>
    </div>
  );
}

async function OrderEditor({ params }: { params: PageProps<"/orders/[id]">["params"] }) {
  const id = parseId((await params).id);
  const [order, customers, products] = await Promise.all([
    id ? getOrder(id) : null,
    getCustomerOptions(),
    getProductOptions(),
  ]);
  if (!order) notFound();

  const readOnly = isReadOnly();
  const total = order.items.reduce((sum, i) => sum + i.quantity * i.unitPrice, 0);
  const cost = order.items.reduce((sum, i) => sum + i.quantity * i.unitCost, 0);

  return (
    <>
      <NoticeToast noun="Order" />
      <PageHeader
        title={`Order #${order.id}`}
        back={{ href: "/orders", label: "Orders" }}
        description={
          <span className="inline-flex flex-wrap items-center gap-x-3">
            <span>{formatDate(order.orderDate)}</span>
            <StatusBadge status={order.status} />
            <Link href={`/customers/${order.customerId}`} className="hover:underline">
              {order.customer}
            </Link>
            <span className="tabular-nums">
              {formatCurrency(total, true)} · gross profit {formatCurrency(total - cost, true)}
            </span>
          </span>
        }
      >
        {!readOnly && (
          <ConfirmButton
          triggerLabel="Delete"
          title={`Delete order #${order.id}?`}
          description="The order and its line items will be removed permanently, and dashboard totals will change. To keep the record, set its status to Cancelled or Refunded instead."
          confirmLabel="Delete order"
          action={deleteOrder.bind(null, order.id)}
        />
        )}
      </PageHeader>
      {/* key: the form's line state is seeded from props, so remount when the saved order changes */}
      <OrderForm
        key={JSON.stringify([order.customerId, order.orderDate, order.status, order.channel, order.items])}
        order={order}
        customers={customers}
        products={products}
        today={order.orderDate}
        readOnly={readOnly}
      />
    </>
  );
}
