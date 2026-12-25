"use client";
import { useEffect, useRef, useState } from "react";
import { flushSync } from "react-dom";
import { Btn } from "./ds";
import { onPrint } from "./print";

const SIZES = [10, 25, 50, 100];

/** The same page controls on every list: rows per page, Previous and Next. The lists load from the server in chunks, so Next fetches the next chunk when it is needed. */
export function usePager<T>(rows: T[], more: boolean, loadMore: () => void | Promise<unknown>) {
  const [page, setPage] = useState(0), [size, setSize] = useState(25);
  // On paper every loaded row prints, not only the page on screen.
  const [printing, setPrinting] = useState(false);
  useEffect(() => onPrint(() => flushSync(() => setPrinting(true)), () => setPrinting(false)), []);
  const last = Math.max(0, Math.ceil(rows.length / size) - 1);
  useEffect(() => { if (rows.length === 0) setPage(0); else if (page > last) setPage(last); }, [rows.length, last]);
  // A new search or filter starts again at the first page.
  const first = rows[0];
  useEffect(() => { setPage(0); }, [first]);
  // Keep one row beyond this page loaded, so Next knows whether there is a next page.
  const busy = useRef(false);
  useEffect(() => {
    if (!more || busy.current || rows.length > (page + 1) * size) return;
    busy.current = true;
    void Promise.resolve(loadMore()).catch(() => undefined).finally(() => { busy.current = false; });
  }, [more, rows.length, page, size]);
  // "Select all" must reach every row, not only the ones loaded so far: load the rest, then hand over all of them.
  const [want, setWant] = useState(false), cb = useRef<((r: T[]) => void) | undefined>(undefined), keep = useRef(25);
  const selectAll = (f: (r: T[]) => void) => { if (!more) return f(rows); cb.current = f; keep.current = size; setSize(1e9); setWant(true); };
  useEffect(() => { if (want && !more) { cb.current?.(rows); setWant(false); setSize(keep.current); setPage(0); } }, [want, more, rows]);
  const view = printing ? rows : rows.slice(page * size, (page + 1) * size);
  const hasNext = (page + 1) * size < rows.length;
  const next = () => setPage(page + 1);
  // On a computer the rows scroll inside their own box: a new page starts at its first row.
  useEffect(() => { document.querySelectorAll("main .tw, main .pcg").forEach((x) => { x.scrollTop = 0; }); }, [page, size]);
  const node = rows.length === 0 ? null : (
    <nav className="pager" aria-label="Pages">
      <span className="pg-info">Showing {page * size + 1} to {page * size + view.length}{more ? "" : ` of ${rows.length}`}</span>
      <label className="pg-size">Rows per page
        <select value={size} onChange={(e) => { setSize(Number(e.target.value)); setPage(0); }}>{SIZES.map((n) => <option key={n} value={n}>{n}</option>)}</select>
      </label>
      <span className="pg-btns">
        <Btn kind="secondary" disabled={page === 0} onClick={() => setPage(page - 1)} aria-label="Previous page">Previous</Btn>
        <span className="pg-no" aria-current="page">Page {page + 1}</span>
        <Btn kind="secondary" disabled={!hasNext} onClick={next} aria-label="Next page">Next</Btn>
      </span>
    </nav>
  );
  return { view, node, selectAll };
}
