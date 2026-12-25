import { useCallback, useEffect, useState } from "react";
import { ApiError } from "./api";
import { PAGE } from "./pages";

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

export interface Pages { page: number; size: number; /** Rows on all pages. */ found: number; /** Changes with the search and filters. */ key: string; go: (page: number) => void }

const lastPage = (found: number) => Math.max(1, Math.ceil(found / PAGE));

/** A list shown page by page; `load` gets the page number. A new search or filter (`deps`) starts at page 1. */
export function usePages<T extends { items: unknown[]; found?: number }>(load: (page: number) => Promise<T>, deps: unknown[]): Loaded<T> & { pages: Pages } {
  const key = JSON.stringify(deps);
  const [at, setAt] = useState({ key, page: 1 });
  const page = at.key === key ? at.page : 1;
  const list = useLoad(() => load(page), [key, page]);
  const found = list.data?.found ?? 0;
  const go = (n: number) => setAt({ key, page: n });
  // The last page was emptied (its rows were deleted): step back to the page that is last now.
  useEffect(() => { if (!list.loading && list.data && !list.data.items.length && page > 1) go(Math.min(page - 1, lastPage(found))); }, [list.loading, list.data]);
  return { ...list, pages: { page, size: PAGE, found, key, go } };
}

/** Pages of a list that is already loaded in full. */
export function useSlice<T>(all: T[], deps: unknown[], size = PAGE): { rows: T[]; pages: Pages } {
  const key = JSON.stringify(deps);
  const [at, setAt] = useState({ key, page: 1 });
  const page = Math.min(at.key === key ? at.page : 1, Math.max(1, Math.ceil(all.length / size)));
  return { rows: all.slice((page - 1) * size, page * size), pages: { page, size, found: all.length, key, go: (n) => setAt({ key, page: n }) } };
}

/** Debounce a fast-changing value such as a search box. */
export function useDebounced<T>(value: T, ms = 300): T {
  const [v, setV] = useState(value);
  useEffect(() => { const t = setTimeout(() => setV(value), ms); return () => clearTimeout(t); }, [value, ms]);
  return v;
}
