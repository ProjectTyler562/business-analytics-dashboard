"use client";

import { useState } from "react";
import { Card, CardContent, CardFooter } from "@/components/ui/card";
import { Checkbox } from "@/components/ui/checkbox";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { saveProduct } from "@/lib/actions/products";
import { formatPercent } from "@/lib/format";
import type { CategoryOption, ProductDetail } from "@/lib/queries/records";
import { Field, fieldProps, SubmitButton, useActionForm } from "./form-kit";

export function ProductForm({
  product,
  categories,
  readOnly = false,
}: {
  product?: ProductDetail;
  categories: CategoryOption[];
  /** Read-only demo: show the values with every control locked and no save button. */
  readOnly?: boolean;
}) {
  // bind() fixes the id on the server reference, so the form can't swap it.
  const { isPending, errors, onSubmit, onChange, clearError } = useActionForm(saveProduct.bind(null, product?.id ?? null));
  const [categoryId, setCategoryId] = useState(product ? String(product.categoryId) : "");
  const [isActive, setIsActive] = useState(product?.isActive ?? true);
  const [price, setPrice] = useState(product?.price ?? "");
  const [cost, setCost] = useState(product?.cost ?? "");

  const p = Number(price);
  const c = Number(cost);
  const margin = p > 0 && cost !== "" && Number.isFinite(c) ? ((p - c) / p) * 100 : null;
  const categoryItems = Object.fromEntries(categories.map((cat) => [String(cat.id), cat.name]));

  return (
    <form onSubmit={onSubmit} onChange={onChange} noValidate>
      <fieldset disabled={readOnly} className="min-w-0">
        <Card>
          <CardContent className="grid gap-5 sm:grid-cols-2">
            <Field label="Name" name="name" errors={errors} className="sm:col-span-2">
              <Input {...fieldProps("name", errors)} defaultValue={product?.name} maxLength={120} required />
            </Field>
            <Field label="SKU" name="sku" errors={errors} hint="Letters, numbers and dashes, e.g. COF-101">
              <Input
                {...fieldProps("sku", errors)}
                defaultValue={product?.sku}
                maxLength={20}
                autoCapitalize="characters"
                className="font-mono uppercase"
                required
              />
            </Field>
            <Field label="Category" name="categoryId" errors={errors}>
              <Select items={categoryItems} value={categoryId} disabled={readOnly} onValueChange={(v) => {
                  setCategoryId(v ?? "");
                  clearError("categoryId");
                }}
              >
                <SelectTrigger
                  id="categoryId"
                  className="w-full"
                  aria-invalid={Boolean(errors.categoryId) || undefined}
                >
                  <SelectValue placeholder="Choose a category" />
                </SelectTrigger>
                <SelectContent>
                  {categories.map((cat) => (
                    <SelectItem key={cat.id} value={String(cat.id)}>
                      {cat.name}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
              <input type="hidden" name="categoryId" value={categoryId} />
            </Field>
            <Field label="Price ($)" name="price" errors={errors} hint="What the customer pays">
              <Input
                {...fieldProps("price", errors)}
                inputMode="decimal"
                value={price}
                onChange={(e) => setPrice(e.target.value)}
                placeholder="0.00"
                required
              />
            </Field>
            <Field
              label="Cost ($)"
              name="cost"
              errors={errors}
              hint={margin === null ? "What it costs us" : `Gross margin at this price: ${formatPercent(margin)}`}
            >
              <Input
                {...fieldProps("cost", errors)}
                inputMode="decimal"
                value={cost}
                onChange={(e) => setCost(e.target.value)}
                placeholder="0.00"
                required
              />
            </Field>
            <div className="flex items-start gap-3 sm:col-span-2">
              <Checkbox id="isActive" checked={isActive} disabled={readOnly} onCheckedChange={setIsActive} />
              <input type="hidden" name="isActive" value={isActive ? "on" : ""} />
              <div className="grid gap-1">
                <Label htmlFor="isActive">Active</Label>
                <p className="text-xs text-muted-foreground">
                  Inactive products stay in past orders and reports but can&apos;t be added to new orders.
                </p>
              </div>
            </div>
            {product && (
              <p className="text-xs text-muted-foreground sm:col-span-2">
                Changing the price affects new orders only. Past orders keep the price they were sold at.
              </p>
            )}
          </CardContent>
          {!readOnly && (
            <CardFooter className="justify-end">
              <SubmitButton isPending={isPending}>{product ? "Save changes" : "Create product"}</SubmitButton>
            </CardFooter>
          )}
        </Card>
      </fieldset>
    </form>
  );
}
