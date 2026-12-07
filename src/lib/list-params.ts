/**
 * Search, sort and page state for the record lists, read from the URL.
 *
 * Like the dashboard filters, list state lives in the URL so a search can be
 * bookmarked and the back button works. Anything unexpected falls back to a
 * default, and the sort key is checked against an allow-list because it ends
 * up choosing an ORDER BY column.
 */

export const PAGE_SIZE = 20;

export type SortDir = "asc" | "desc";
export type ListParams<S extends string> = { q: string; sort: S; dir: SortDir; page: number };
type RawParams = Record<string, string | string[] | undefined>;

const first = (v: string | string[] | undefined) => (Array.isArray(v) ? v[0] : v);

export function parseListParams<S extends string>(
  raw: RawParams,
  sortKeys: readonly S[],
  defaults: { sort: S; dir: SortDir },
): ListParams<S> {
  const q = (first(raw.q) ?? "").trim().slice(0, 100);
  const sortRaw = first(raw.sort);
  const sort = sortKeys.includes(sortRaw as S) ? (sortRaw as S) : defaults.sort;
  const dirRaw = first(raw.dir);
  const dir: SortDir = dirRaw === "asc" || dirRaw === "desc" ? dirRaw : sort === defaults.sort ? defaults.dir : "asc";
  const pageNum = Number(first(raw.page));
  const page = Number.isInteger(pageNum) && pageNum >= 1 && pageNum <= 10_000 ? pageNum : 1;
  return { q, sort, dir, page };
}

/** Build a query string, dropping empty values and the given defaults. */
export function listHref(
  pathname: string,
  params: Record<string, string | number | null | undefined>,
  defaults: Record<string, string | number> = {},
): string {
  const search = new URLSearchParams();
  for (const [key, value] of Object.entries(params)) {
    if (value === null || value === undefined || value === "") continue;
    if (defaults[key] !== undefined && String(defaults[key]) === String(value)) continue;
    search.set(key, String(value));
  }
  const s = search.toString();
  return s ? `${pathname}?${s}` : pathname;
}

/** Escape % and _ so a search for "50%" matches literally in ILIKE. */
export function likePattern(q: string): string {
  return `%${q.replace(/[\\%_]/g, (c) => `\\${c}`)}%`;
}

export function pageCount(total: number): number {
  return Math.max(1, Math.ceil(total / PAGE_SIZE));
}
