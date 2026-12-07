"use client";

import { PlusIcon, XIcon } from "lucide-react";
import { useEffect, useId, useRef, useState } from "react";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardFooter, CardHeader, CardTitle } from "@/components/ui/card";
import {
  Combobox,
  ComboboxContent,
  ComboboxEmpty,
  ComboboxInput,
  ComboboxItem,
  ComboboxList,
} from "@/components/ui/combobox";
import { Input } from "@/components/ui/input";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { saveOrder } from "@/lib/actions/orders";
import { formatCurrency } from "@/lib/format";
import type { CustomerOption, OrderDetail, ProductOption } from "@/lib/queries/records";
import { MAX_LINE_QUANTITY, ORDER_STATUSES, type OrderStatus } from "@/lib/validation";
import { Field, fieldProps, SubmitButton, useActionForm } from "./form-kit";

type CustomerItem = { value: string; label: string; email: string };
type Line = { key: number; productId: string; quantity: string };

const CHANNELS = { online: "Online", in_store: "In store" };

export function OrderForm({
  order,
  customers,
  products,
  today,
  initialCustomerId,
  readOnly = false,
}: {
  order?: OrderDetail;
  customers: CustomerOption[];
  products: ProductOption[];
  /** Default order date for a new order, computed on the server. */
  today: string;
  /** Preselected customer for a new order (from "New order" on a customer page). */
  initialCustomerId?: number | null;
  /** Read-only demo: show the order with every control locked and no save button. */
  readOnly?: boolean;
}) {
  const { isPending, errors, onSubmit, onChange, clearError } = useActionForm(saveOrder.bind(null, order?.id ?? null));
  const uid = useId();

  const customerItems: CustomerItem[] = customers.map((c) => ({ value: String(c.id), label: c.name, email: c.email }));
  const startCustomer = order?.customerId ?? initialCustomerId;
  const [customer, setCustomer] = useState<CustomerItem | null>(
    () => customerItems.find((c) => c.value === String(startCustomer)) ?? null,
  );
  const [status, setStatus] = useState<OrderStatus>(order?.status ?? "completed");
  const [channel, setChannel] = useState<keyof typeof CHANNELS>(order?.channel ?? "in_store");
  const [lines, setLines] = useState<Line[]>(() =>
    order?.items.length
      ? order.items.map((item, i) => ({ key: i, productId: String(item.productId), quantity: String(item.quantity) }))
      : [{ key: 0, productId: "", quantity: "1" }],
  );
  const [nextKey, setNextKey] = useState(lines.length);

  // Lines already on the order keep the price they were sold at; new lines use today's price.
  const historical = new Map(order?.items.map((i) => [String(i.productId), i.unitPrice]));
  const onOrder = new Set(historical.keys());
  // Inactive products can't be added, but lines already on the order stay editable.
  const choosable = products.filter((p) => p.isActive || onOrder.has(String(p.id)));
  const productById = new Map(choosable.map((p) => [String(p.id), p]));
  const productItems = Object.fromEntries(
    choosable.map((p) => [String(p.id), `${p.name}${p.isActive ? "" : " (inactive)"}`]),
  );

  const unitPrice = (productId: string) => historical.get(productId) ?? productById.get(productId)?.price ?? 0;
  const estimate = lines.reduce((sum, l) => {
    const q = Number(l.quantity);
    return l.productId && Number.isInteger(q) && q > 0 ? sum + q * unitPrice(l.productId) : sum;
  }, 0);

  const update = (key: number, change: Partial<Line>) => {
    setLines((ls) => ls.map((l) => (l.key === key ? { ...l, ...change } : l)));
    clearError("items");
  };
  // Keyboard focus after adding or removing a line: the new line's product
  // picker, or the line that moved into the removed one's place.
  const focusAfter = useRef<string | null>(null);
  useEffect(() => {
    if (!focusAfter.current) return;
    document.getElementById(focusAfter.current)?.focus();
    focusAfter.current = null;
  }, [lines]);

  const addLine = () => {
    setLines((ls) => [...ls, { key: nextKey, productId: "", quantity: "1" }]);
    setNextKey((k) => k + 1);
    focusAfter.current = `${uid}-p${nextKey}`;
  };
  const removeLine = (key: number) => {
    const index = lines.findIndex((l) => l.key === key);
    const neighbour = lines[index + 1] ?? lines[index - 1];
    if (neighbour) focusAfter.current = `${uid}-p${neighbour.key}`;
    setLines((ls) => ls.filter((l) => l.key !== key));
  };

  return (
    <form onSubmit={onSubmit} onChange={onChange} noValidate>
      <fieldset disabled={readOnly} className="flex min-w-0 flex-col gap-4">
        <Card>
          <CardContent className="grid gap-5 sm:grid-cols-2">
            <Field label="Customer" name="customerId" errors={errors} className="sm:col-span-2">
              <Combobox
                items={customerItems}
                disabled={readOnly}
                value={customer}
                onValueChange={(c) => {
                  setCustomer(c);
                  clearError("customerId");
                }}
                isItemEqualToValue={(a, b) => a.value === b.value}
                filter={(item: CustomerItem, query) => {
                  const q = query.trim().toLowerCase();
                  return !q || item.label.toLowerCase().includes(q) || item.email.toLowerCase().includes(q);
                }}
                limit={50}
              >
                <ComboboxInput
                  {...fieldProps("customerId", errors)}
                  name={undefined}
                  placeholder="Search by name or email"
                  className="w-full"
                />
                <ComboboxContent>
                  <ComboboxEmpty>No customers found.</ComboboxEmpty>
                  <ComboboxList>
                    {(item: CustomerItem) => (
                      <ComboboxItem key={item.value} value={item}>
                        <span className="flex min-w-0 flex-col">
                          <span className="truncate">{item.label}</span>
                          <span className="truncate text-xs text-muted-foreground">{item.email}</span>
                        </span>
                      </ComboboxItem>
                    )}
                  </ComboboxList>
                </ComboboxContent>
              </Combobox>
              <input type="hidden" name="customerId" value={customer?.value ?? ""} />
            </Field>
            <Field label="Order date" name="orderDate" errors={errors}>
              <Input {...fieldProps("orderDate", errors)} type="date" defaultValue={order?.orderDate ?? today} required />
            </Field>
            <Field label="Channel" name="channel" errors={errors}>
              <Select
                items={CHANNELS}
                value={channel}
                disabled={readOnly}
                onValueChange={(v) => v && setChannel(v as keyof typeof CHANNELS)}
              >
                <SelectTrigger id="channel" className="w-full">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  {Object.entries(CHANNELS).map(([value, label]) => (
                    <SelectItem key={value} value={value}>
                      {label}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
              <input type="hidden" name="channel" value={channel} />
            </Field>
            <Field
              label="Status"
              name="status"
              errors={errors}
              hint="Only completed orders count toward revenue."
              className="sm:col-span-2"
            >
              <Select
                items={ORDER_STATUSES}
                value={status}
                disabled={readOnly}
                onValueChange={(v) => v && setStatus(v as OrderStatus)}
              >
                <SelectTrigger id="status" className="w-full sm:w-1/2">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  {Object.entries(ORDER_STATUSES).map(([value, label]) => (
                    <SelectItem key={value} value={value}>
                      {label}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
              <input type="hidden" name="status" value={status} />
            </Field>
          </CardContent>
        </Card>

        <Card>
          <CardHeader>
            <CardTitle>Line items</CardTitle>
          </CardHeader>
          <CardContent className="flex flex-col gap-3">
            {lines.map((line, index) => {
              const label = `Line ${index + 1}`;
              const taken = new Set(lines.filter((l) => l.key !== line.key).map((l) => l.productId));
              const price = line.productId ? unitPrice(line.productId) : null;
              return (
                <fieldset key={line.key} className="grid grid-cols-[1fr_5rem_auto] items-end gap-2 sm:grid-cols-[1fr_6rem_6rem_auto]">
                  <legend className="sr-only">{label}</legend>
                  <div className="flex min-w-0 flex-col gap-1.5">
                    <label htmlFor={`${uid}-p${line.key}`} className={index ? "sr-only" : "text-sm font-medium"}>
                      Product
                    </label>
                    <Select
                      items={productItems}
                      disabled={readOnly}
                      value={line.productId || null}
                      onValueChange={(v) => update(line.key, { productId: v ?? "" })}
                    >
                      <SelectTrigger
                        id={`${uid}-p${line.key}`}
                        className="w-full min-w-0"
                        aria-label={`${label} product`}
                        aria-invalid={Boolean(errors.items && !line.productId) || undefined}
                      >
                        <SelectValue placeholder="Choose a product" className="truncate" />
                      </SelectTrigger>
                      <SelectContent>
                        {choosable.map((p) => (
                          <SelectItem key={p.id} value={String(p.id)} disabled={taken.has(String(p.id))}>
                            {productItems[String(p.id)]}
                          </SelectItem>
                        ))}
                      </SelectContent>
                    </Select>
                  </div>
                  <div className="flex flex-col gap-1.5">
                    <label htmlFor={`${uid}-q${line.key}`} className={index ? "sr-only" : "text-sm font-medium"}>
                      Qty
                    </label>
                    <Input
                      id={`${uid}-q${line.key}`}
                      aria-label={`${label} quantity`}
                      type="number"
                      inputMode="numeric"
                      min={1}
                      max={MAX_LINE_QUANTITY}
                      step={1}
                      value={line.quantity}
                      onChange={(e) => update(line.key, { quantity: e.target.value })}
                      className="tabular-nums"
                    />
                  </div>
                  <p className="hidden h-9 items-center justify-end text-sm text-muted-foreground tabular-nums sm:flex">
                    {price === null ? "—" : `${formatCurrency(price, true)} ea`}
                  </p>
                  {!readOnly && (
                    <Button
                      type="button"
                      variant="ghost"
                      size="icon"
                      onClick={() => removeLine(line.key)}
                      disabled={lines.length === 1}
                      aria-label={`Remove ${label.toLowerCase()}`}
                    >
                      <XIcon aria-hidden />
                    </Button>
                  )}
                  {/* Repeated fields, read in order by orderFields() on the server. */}
                  <input type="hidden" name="productId" value={line.productId} />
                  <input type="hidden" name="quantity" value={line.quantity} />
                </fieldset>
              );
            })}
            {errors.items?.[0] && (
              <p role="alert" className="text-xs text-destructive">
                {errors.items[0]}
              </p>
            )}
            {!readOnly && (
              <div>
                <Button type="button" variant="outline" size="sm" onClick={addLine} disabled={lines.length >= 50}>
                  <PlusIcon aria-hidden />
                  Add product
                </Button>
              </div>
            )}
          </CardContent>
          <CardFooter className="flex-wrap justify-between gap-3">
            <p className="text-sm">
              <span className="text-muted-foreground">Estimated total </span>
              <span className="font-semibold tabular-nums">{formatCurrency(estimate, true)}</span>
              <span className="block text-xs text-muted-foreground">
                Prices are set by the server when you save. Existing lines keep their original price.
              </span>
            </p>
            {!readOnly && <SubmitButton isPending={isPending}>{order ? "Save changes" : "Create order"}</SubmitButton>}
          </CardFooter>
        </Card>
      </fieldset>
    </form>
  );
}
