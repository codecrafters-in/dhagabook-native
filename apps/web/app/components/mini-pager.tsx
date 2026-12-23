"use client";
import { useState } from "react";

/** The small pager of a column or a short card (whole lists use pager.tsx). Shows a long list a few rows at a time, so a page or a column never grows with it. */
export function usePages<T>(list: T[], size: number) {
  const [want, setPage] = useState(0), last = Math.max(0, Math.ceil(list.length / size) - 1), page = Math.min(want, last); // the list got shorter: stay on a page that exists
  return { rows: list.slice(page * size, (page + 1) * size), page, last, from: page * size + 1, to: Math.min(list.length, (page + 1) * size), total: list.length, setPage };
}
export function MiniPager({ p, label }: { p: Omit<ReturnType<typeof usePages>, "rows">; label: string }) {
  if (p.last === 0) return null;
  return (
    <nav className="pgr" aria-label={label}>
      <span>{p.from} to {p.to} of {p.total}</span>
      <button type="button" aria-label="Previous" disabled={p.page === 0} onClick={() => p.setPage(p.page - 1)}>‹</button>
      <button type="button" aria-label="Next" disabled={p.page === p.last} onClick={() => p.setPage(p.page + 1)}>›</button>
    </nav>
  );
}
