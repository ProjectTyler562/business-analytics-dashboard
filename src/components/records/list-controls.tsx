"use client";

import { ArrowDownIcon, ArrowUpIcon, ChevronLeftIcon, ChevronRightIcon, SearchIcon, XIcon } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { cn } from "cn";
import { useUrlState } from "@/components/url-state";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { TableHead } from "@/components/ui/table";
import { listHref, PAGE_SIZE, pageCount } from "@/lib/list-params";
import { formatNumber } from "@/lib/format";

/**
 * The current list state as plain URL values. Each control builds the next
 * URL from it (resetting to page 1 whenever the result set changes) and hands
 * it to the shared navigate(), so the table dims instead of flashing.
 */
export type ListState = Record<string, string | number | null>;
type Defaults = Record<string, string | number>;

function useListNavigate(state: ListState, defaults: Defaults) {
  const { navigate, isPending } = useUrlState();
  return {
    isPending,
    go: (changes: ListState) => navigate(listHref("", { ...state, ...changes }, defaults)),
  };
}

export function SearchBox({
  state,
  defaults,
  placeholder,
  label,
}: {
  state: ListState;
  defaults: Defaults;
  placeholder: string;
  label: string;
}) {
  const { go, isPending } = useListNavigate(state, defaults);
  const current = String(state.q ?? "");
  const [value, setValue] = useState(current);
  const timer = useRef<ReturnType<typeof setTimeout>>(undefined);

  // Keep the box in sync when the URL changes from elsewhere (back button, reset link).
  const [synced, setSynced] = useState(current);
  if (synced !== current) {
    setSynced(current);
    setValue(current);
  }
  useEffect(() => () => clearTimeout(timer.current), []);

  function onChange(next: string) {
    setValue(next);
    clearTimeout(timer.current);
    // Wait until typing pauses so we don't query the database on every keystroke.
    timer.current = setTimeout(() => {
      if (next.trim() !== current) go({ q: next.trim() || null, page: null });
    }, 300);
  }

  return (
    <div className="relative w-full sm:w-72">
      <SearchIcon className="pointer-events-none absolute top-1/2 left-2.5 size-4 -translate-y-1/2 text-muted-foreground" aria-hidden />
      <Input
        type="search"
        aria-label={label}
        placeholder={placeholder}
        value={value}
        onChange={(e) => onChange(e.target.value)}
        className="pr-8 pl-8 [&::-webkit-search-cancel-button]:hidden"
      />
      {value && (
        <button
          type="button"
          aria-label="Clear search"
          onClick={() => {
            clearTimeout(timer.current);
            setValue("");
            go({ q: null, page: null });
          }}
          className="absolute top-1/2 right-2 -translate-y-1/2 rounded-sm text-muted-foreground hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none"
        >
          <XIcon className="size-4" aria-hidden />
        </button>
      )}
      <span className="sr-only" aria-live="polite">
        {isPending ? "Searching…" : ""}
      </span>
    </div>
  );
}

export function FilterSelect({
  state,
  defaults,
  name,
  label,
  items,
  className,
}: {
  state: ListState;
  defaults: Defaults;
  name: string;
  label: string;
  items: Record<string, string>;
  className?: string;
}) {
  const { go } = useListNavigate(state, defaults);
  const value = String(state[name] ?? defaults[name] ?? "");
  return (
    <Select items={items} value={value} onValueChange={(v) => v && v !== value && go({ [name]: v, page: null })}>
      <SelectTrigger aria-label={label} className={cn("w-40", className)}>
        <SelectValue />
      </SelectTrigger>
      <SelectContent>
        {Object.entries(items).map(([v, text]) => (
          <SelectItem key={v} value={v}>
            {text}
          </SelectItem>
        ))}
      </SelectContent>
    </Select>
  );
}

/**
 * A column header that sorts the list. Clicking the active column flips the
 * direction; a new column starts with its natural direction (A→Z for text,
 * highest first for numbers).
 */
export function SortHeader({
  state,
  defaults,
  column,
  label,
  firstDir = "asc",
  className,
}: {
  state: ListState;
  defaults: Defaults;
  column: string;
  label: string;
  firstDir?: "asc" | "desc";
  className?: string;
}) {
  const { go } = useListNavigate(state, defaults);
  const active = state.sort === column;
  const dir = active ? state.dir : null;
  const Icon = dir === "desc" ? ArrowDownIcon : ArrowUpIcon;
  return (
    <TableHead
      className={className}
      aria-sort={dir === "asc" ? "ascending" : dir === "desc" ? "descending" : undefined}
    >
      <button
        type="button"
        onClick={() => go({ sort: column, dir: active ? (dir === "asc" ? "desc" : "asc") : firstDir, page: null })}
        className={cn(
          "-mx-1 inline-flex items-center gap-1 rounded-sm px-1 hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none",
          active ? "text-foreground" : "text-muted-foreground",
          className?.includes("text-right") && "flex-row-reverse",
        )}
      >
        {label}
        <Icon className={cn("size-3.5", !active && "opacity-0")} aria-hidden />
      </button>
    </TableHead>
  );
}

export function Pagination({
  state,
  defaults,
  total,
  noun,
}: {
  state: ListState;
  defaults: Defaults;
  total: number;
  noun: string;
}) {
  const { go } = useListNavigate(state, defaults);
  const page = Number(state.page ?? 1);
  const pages = pageCount(total);
  const start = total === 0 ? 0 : (page - 1) * PAGE_SIZE + 1;
  const end = Math.min(page * PAGE_SIZE, total);
  return (
    <div className="flex flex-wrap items-center justify-between gap-2 text-sm text-muted-foreground">
      <p className="tabular-nums">
        {total === 0
          ? `No ${noun}`
          : `${formatNumber(start)}–${formatNumber(end)} of ${formatNumber(total)} ${noun}`}
      </p>
      {pages > 1 && (
        <div className="flex items-center gap-2">
          <span className="tabular-nums">
            Page {formatNumber(page)} of {formatNumber(pages)}
          </span>
          <Button
            variant="outline"
            size="icon-sm"
            aria-label="Previous page"
            disabled={page <= 1}
            onClick={() => go({ page: page - 1 })}
          >
            <ChevronLeftIcon />
          </Button>
          <Button
            variant="outline"
            size="icon-sm"
            aria-label="Next page"
            disabled={page >= pages}
            onClick={() => go({ page: page + 1 })}
          >
            <ChevronRightIcon />
          </Button>
        </div>
      )}
    </div>
  );
}
