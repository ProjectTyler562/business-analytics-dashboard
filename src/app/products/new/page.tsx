import type { Metadata } from "next";
import { Suspense } from "react";
import { ProductForm } from "@/components/records/product-form";
import { FormSkeleton, PageHeader, ReadOnlyNotice } from "@/components/records/record-ui";
import { isReadOnly } from "@/lib/read-only";
import { getCategories } from "@/lib/queries/records";

export const metadata: Metadata = { title: "New product" };

export default function NewProductPage() {
  return (
    <div className="mx-auto flex max-w-3xl flex-col gap-4">
      <PageHeader title="New product" back={{ href: "/products", label: "Products" }} />
      {isReadOnly() ? (
        <ReadOnlyNotice backHref="/products" backLabel="Back to products" />
      ) : (
        <Suspense fallback={<FormSkeleton />}>
          <NewProduct />
        </Suspense>
      )}
    </div>
  );
}

async function NewProduct() {
  return <ProductForm categories={await getCategories()} />;
}
