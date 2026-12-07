"use client";

import { RotateCcwIcon } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { CHANNELS, filtersToUrl, RANGE_PRESETS, type Filters } from "@/lib/filters";
import type { FilterOptions } from "@/lib/queries/dashboard";
import { useUrlState } from "@/components/url-state";

// Every filter lives in the URL; see components/url-state.tsx for how a
// change navigates without flashing skeletons.

const ALL = "all";

export function FilterBar({ filters, options }: { filters: Filters; options: FilterOptions }) {
  const { isPending, navigate } = useUrlState();

  type Next = Partial<Pick<Filters, "preset" | "from" | "to" | "categoryId" | "productId" | "channel">>;
  const toSearch = filtersToUrl;
  function update(next: Next) {
    const search = toSearch({ ...filters, ...next });
    if (search !== toSearch(filters)) navigate(search); // skip no-op re-selects
  }

  const products = options.products.filter((p) => !filters.categoryId || p.categoryId === filters.categoryId);
  const hasFilters = toSearch(filters) !== "";

  const rangeItems = { ...RANGE_PRESETS, custom: "Custom range" };
  const categoryItems = { [ALL]: "All categories", ...Object.fromEntries(options.categories.map((c) => [c.id, c.name])) };
  const productItems = {
    [ALL]: "All products",
    ...Object.fromEntries(products.map((p) => [p.id, p.isActive ? p.name : `${p.name} (inactive)`])),
  };
  const channelItems = { [ALL]: "All channels", ...CHANNELS };

  return (
    <div className="flex flex-wrap items-end gap-3 rounded-xl bg-background p-3 ring-1 ring-foreground/10">
      <Field label="Date range" id="f-range">
        <Select
          items={rangeItems}
          value={filters.preset}
          onValueChange={(v) => {
            if (v === "custom") update({ preset: "custom", from: filters.from, to: filters.to });
            else if (v) update({ preset: v as Filters["preset"] });
          }}
        >
          <SelectTrigger id="f-range" className="w-40">
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            {Object.entries(rangeItems).map(([value, label]) => (
              <SelectItem key={value} value={value}>
                {label}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
      </Field>

      {filters.preset === "custom" && (
        <>
          <Field label="From" id="f-from">
            <Input
              id="f-from"
              type="date"
              className="w-38"
              min={options.earliest}
              max={filters.to}
              defaultValue={filters.from}
              // Only navigate on a complete, in-bounds date (not while a year is half-typed).
              onChange={(e) => {
                const v = e.target.value;
                if (v && v >= options.earliest && v <= filters.to) update({ from: v });
              }}
            />
          </Field>
          <Field label="To" id="f-to">
            <Input
              id="f-to"
              type="date"
              className="w-38"
              min={filters.from}
              max={options.latest}
              defaultValue={filters.to}
              onChange={(e) => {
                const v = e.target.value;
                if (v && v >= filters.from && v <= options.latest) update({ to: v });
              }}
            />
          </Field>
        </>
      )}

      <Field label="Category" id="f-category">
        <Select
          items={categoryItems}
          value={filters.categoryId ? String(filters.categoryId) : ALL}
          onValueChange={(v) => {
            const categoryId = v && v !== ALL ? Number(v) : null;
            // Drop a selected product that doesn't belong to the new category.
            const product = options.products.find((p) => p.id === filters.productId);
            const productId = product && (!categoryId || product.categoryId === categoryId) ? product.id : null;
            update({ categoryId, productId });
          }}
        >
          <SelectTrigger id="f-category" className="w-44">
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            {Object.entries(categoryItems).map(([value, label]) => (
              <SelectItem key={value} value={value}>
                {label}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
      </Field>

      <Field label="Product" id="f-product">
        <Select
          items={productItems}
          value={filters.productId ? String(filters.productId) : ALL}
          onValueChange={(v) => update({ productId: v && v !== ALL ? Number(v) : null })}
        >
          <SelectTrigger id="f-product" className="w-56">
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            {Object.entries(productItems).map(([value, label]) => (
              <SelectItem key={value} value={value}>
                {label}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
      </Field>

      <Field label="Channel" id="f-channel">
        <Select
          items={channelItems}
          value={filters.channel ?? ALL}
          onValueChange={(v) => update({ channel: v && v !== ALL ? (v as Filters["channel"]) : null })}
        >
          <SelectTrigger id="f-channel" className="w-36">
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            {Object.entries(channelItems).map(([value, label]) => (
              <SelectItem key={value} value={value}>
                {label}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
      </Field>

      <div className="ml-auto flex items-center gap-3">
        <span aria-live="polite" className="text-xs text-muted-foreground">
          {isPending ? "Updating…" : ""}
        </span>
        <Button variant="ghost" size="sm" disabled={!hasFilters} onClick={() => navigate("")}>
          <RotateCcwIcon aria-hidden />
          Reset
        </Button>
      </div>
    </div>
  );
}

function Field({ label, id, children }: { label: string; id: string; children: React.ReactNode }) {
  return (
    <div className="flex flex-col gap-1.5">
      <Label htmlFor={id} className="text-xs text-muted-foreground">
        {label}
      </Label>
      {children}
    </div>
  );
}
