"use client";
import { useCallback, useMemo, useState } from "react";
import type { SortState } from "./ds";

/** Click a heading: ascending, again: descending, again: back to the original order. Re-orders the rows already on screen. */
export function useSort<T>(rows: T[], by: Record<string, (r: T) => string | number>) {
  const [sort, setSort] = useState<SortState | null>(null);
  const onSort = useCallback((key: string) => setSort((s) => (!s || s.key !== key ? { key, dir: "asc" } : s.dir === "asc" ? { key, dir: "desc" } : null)), []);
  const sorted = useMemo(() => {
    const f = sort ? by[sort.key] : undefined;
    if (!sort || !f) return rows;
    return [...rows].sort((a, b) => { const x = f(a), y = f(b); const c = typeof x === "number" && typeof y === "number" ? x - y : String(x).localeCompare(String(y), "en", { numeric: true }); return sort.dir === "asc" ? c : -c; });
  }, [rows, sort]);
  return { rows: sorted, sort, onSort };
}
