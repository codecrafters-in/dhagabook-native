import { useCallback, useState } from "react";

/** Toggle one id in a selection, returning a new set. */
export function toggleId(sel: ReadonlySet<string>, id: string): Set<string> {
  const n = new Set(sel);
  if (n.has(id)) n.delete(id); else n.add(id);
  return n;
}

/** All ids, or none when everything is already selected. */
export function toggleAll(sel: ReadonlySet<string>, ids: readonly string[]): Set<string> {
  return ids.length > 0 && ids.every((i) => sel.has(i)) ? new Set() : new Set(ids);
}

/** Long-press multi-select for a list. `active` is true as soon as one row is selected. */
export function useSelection() {
  const [sel, setSel] = useState<Set<string>>(new Set());
  const toggle = useCallback((id: string) => setSel((s) => toggleId(s, id)), []);
  const all = useCallback((ids: readonly string[]) => setSel((s) => toggleAll(s, ids)), []);
  const clear = useCallback(() => setSel(new Set()), []);
  return { sel, active: sel.size > 0, count: sel.size, toggle, all, clear, has: (id: string) => sel.has(id) };
}
