import type { Metadata } from "next";
import { CustomerForm } from "@/components/records/customer-form";
import { PageHeader, ReadOnlyNotice } from "@/components/records/record-ui";
import { isReadOnly } from "@/lib/read-only";

export const metadata: Metadata = { title: "New customer" };

// No data to load, so this page is fully static.
export default function NewCustomerPage() {
  return (
    <div className="mx-auto flex max-w-3xl flex-col gap-4">
      <PageHeader title="New customer" back={{ href: "/customers", label: "Customers" }} />
      {isReadOnly() ? <ReadOnlyNotice backHref="/customers" backLabel="Back to customers" /> : <CustomerForm />}
    </div>
  );
}
