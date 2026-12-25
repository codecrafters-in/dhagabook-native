import { useCallback, useEffect, useState } from "react";
import { ApiError } from "./api";

export interface Loaded<T> { data: T | null; error: ApiError | Error | null; loading: boolean; reload: () => void }

/** Run an async loader when the screen opens or `deps` change. */
export function useLoad<T>(load: () => Promise<T>, deps: unknown[] = []): Loaded<T> {
  const [state, setState] = useState<{ data: T | null; error: Error | null; loading: boolean }>({ data: null, error: null, loading: true });
  const [tick, setTick] = useState(0);
  useEffect(() => {
    let live = true;
    setState((s) => ({ ...s, loading: true, error: null }));
    Promise.resolve().then(load).then(
      (data) => { if (live) setState({ data, error: null, loading: false }); },
      (error: Error) => { if (live) setState({ data: null, error, loading: false }); },
    );
    return () => { live = false; };
  }, [...deps, tick]);
  const reload = useCallback(() => setTick((t) => t + 1), []);
  return { ...state, reload };
}

export interface Pages { page: number; more: boolean; busy: boolean; next: () => void; prev: () => void }

/** A list shown page by page. The API gives a marker for the next page; the markers of the pages before are kept, so Previous works too. A new search or filter (`deps`) starts at page 1. */
export function usePages<T extends { items: unknown[]; nextCursor: string | null }>(load: (cursor?: string) => Promise<T>, deps: unknown[]): Loaded<T> & { pages: Pages } {
  const sig = JSON.stringify(deps);
  const [at, setAt] = useState<{ sig: string; marks: string[] }>({ sig, marks: [] });
  const marks = at.sig === sig ? at.marks : [], cursor = marks[marks.length - 1];
  const list = useLoad(() => load(cursor), [sig, cursor]);
  const nextMark = list.data?.nextCursor ?? null;
  const prev = () => setAt({ sig, marks: marks.slice(0, -1) });
  // The last page was emptied (its rows were deleted): step back.
  useEffect(() => { if (!list.loading && list.data && !list.data.items.length && marks.length) prev(); }, [list.loading, list.data]);
  return { ...list, pages: { page: marks.length + 1, more: !!nextMark, busy: list.loading, next: () => { if (nextMark && !list.loading) setAt({ sig, marks: [...marks, nextMark] }); }, prev: () => { if (marks.length && !list.loading) prev(); } } };
}

/** Debounce a fast-changing value such as a search box. */
export function useDebounced<T>(value: T, ms = 300): T {
  const [v, setV] = useState(value);
  useEffect(() => { const t = setTimeout(() => setV(value), ms); return () => clearTimeout(t); }, [value, ms]);
  return v;
}
