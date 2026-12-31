import { useCallback, useEffect, useRef, useState } from "react";
import { AppState } from "react-native";
import { useFocusEffect } from "expo-router";
import type { ApiError } from "./api";
import { api } from "./client";
import { PAGE } from "./pages";
import { isStale, type Read } from "./stale";

export interface Loaded<T> { data: T | null; error: ApiError | Error | null; loading: boolean; reload: () => void }

/**
 * Run an async loader when the screen opens or `deps` change. When the screen shows again (after adding something, or back in the app)
 * it is read again if it may be out of date: quietly, so what is on the screen stays until the new data is there.
 */
export function useLoad<T>(load: () => Promise<T>, deps: unknown[] = []): Loaded<T> {
  const [state, setState] = useState<{ data: T | null; error: Error | null; loading: boolean }>({ data: null, error: null, loading: true });
  const [tick, setTick] = useState(0);
  const read = useRef<Read | null>(null), quiet = useRef(false);
  useEffect(() => {
    let live = true;
    const quietly = quiet.current;
    quiet.current = false;
    read.current = { changes: api.changes(), at: Date.now() };
    if (!quietly) setState((s) => ({ ...s, loading: true, error: null }));
    Promise.resolve().then(load).then(
      (data) => { if (live) setState({ data, error: null, loading: false }); },
      (error: Error) => {
        if (!live) return;
        read.current = null;
        setState((s) => (quietly && s.data !== null ? { ...s, loading: false } : { data: null, error, loading: false }));
      },
    );
    return () => { live = false; };
  }, [...deps, tick]);
  const reload = useCallback(() => { quiet.current = false; setTick((t) => t + 1); }, []);
  useFocusEffect(useCallback(() => {
    const check = () => { if (isStale(read.current, api.changes(), Date.now())) { quiet.current = true; setTick((t) => t + 1); } };
    check();
    const app = AppState.addEventListener("change", (s) => { if (s === "active") check(); });
    return () => app.remove();
  }, []));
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
