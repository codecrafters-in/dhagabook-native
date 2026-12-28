import { api } from "./client";

/** Every row of a list, read page by page. A very long list stops at 1,000; `more` says there were others. */
export async function allRows<T>(path: string, q: Record<string, string | undefined>): Promise<{ all: T[]; more: boolean }> {
  const all: T[] = [];
  let cursor: string | null = null;
  for (let i = 0; i < 10; i++) {
    const r: { items: T[]; nextCursor: string | null } = await api.get(path, { ...q, limit: 100, cursor: cursor ?? undefined });
    all.push(...r.items); cursor = r.nextCursor;
    if (!cursor) break;
  }
  return { all, more: !!cursor };
}

/** One page of rows that were read in full, for a filter the server does not have. */
export const pageOf = <T,>(rows: T[], page: number, size: number) => ({ items: rows.slice((page - 1) * size, page * size), found: rows.length, nextCursor: null });
