import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { Suspense } from "react";
import { ConfirmButton, NoticeToast } from "@/components/records/form-kit";
import { ProductForm } from "@/components/records/product-form";
import { ActiveBadge, FormSkeleton, PageHeader } from "@/components/records/record-ui";
import { deleteProduct, setProductActive } from "@/lib/actions/products";
import { formatNumber } from "@/lib/format";
import { isReadOnly } from "@/lib/read-only";
import { getCategories, getProduct, parseId } from "@/lib/queries/records";

export const metadata: Metadata = { title: "Edit product" };

export default function ProductPage({ params }: PageProps<"/products/[id]">) {
  return (
    <div className="mx-auto flex max-w-3xl flex-col gap-4">
      <Suspense
        fallback={
          <>
            <PageHeader title="Product" back={{ href: "/products", label: "Products" }} />
            <FormSkeleton />
          </>
        }
      >
        <ProductEditor params={params} />
      </Suspense>
    </div>
  );
}

async function ProductEditor({ params }: { params: PageProps<"/products/[id]">["params"] }) {
  const id = parseId((await params).id);
  const [product, categories] = await Promise.all([id ? getProduct(id) : null, getCategories()]);
  if (!product) notFound();

  const sold = product.salesLines > 0;
  const readOnly = isReadOnly();
  return (
    <>
      <NoticeToast noun="Product" />
      <PageHeader
        title={product.name}
        back={{ href: "/products", label: "Products" }}
        description={
          <span className="inline-flex flex-wrap items-center gap-x-3">
            <span className="font-mono">{product.sku}</span>
            <ActiveBadge active={product.isActive} />
            <span>{sold ? `On ${formatNumber(product.salesLines)} order lines` : "Never sold"}</span>
          </span>
        }
      >
        {readOnly ? null : sold ? (
          // Sold products are part of order history, so we offer deactivation instead of delete.
          <ConfirmButton
            variant="outline"
            triggerLabel={product.isActive ? "Mark inactive" : "Reactivate"}
            title={product.isActive ? "Mark this product inactive?" : "Reactivate this product?"}
            description={
              product.isActive
                ? "It has sales history, so it can't be deleted. Inactive products stay in past orders and reports but can't be added to new orders."
                : "It will be available for new orders again."
            }
            confirmLabel={product.isActive ? "Mark inactive" : "Reactivate"}
            action={setProductActive.bind(null, product.id, !product.isActive)}
          />
        ) : (
          <ConfirmButton
            triggerLabel="Delete"
            title={`Delete ${product.name}?`}
            description="This product has never been sold, so it can be removed permanently. This can't be undone."
            confirmLabel="Delete product"
            action={deleteProduct.bind(null, product.id)}
          />
        )}
      </PageHeader>
      {/* key: remount with fresh values after a save or (de)activation */}
      <ProductForm key={`${product.id}-${product.isActive}`} product={product} categories={categories} readOnly={readOnly} />
    </>
  );
}
