import { useSyncExternalStore } from "react";

let open = false;
const subs = new Set<() => void>();
/** The side menu is one for the whole app: any screen opens it, the layout draws it. */
export const setDrawer = (v: boolean): void => { if (v !== open) { open = v; subs.forEach((f) => f()); } };
export const useDrawer = (): boolean => useSyncExternalStore((f) => { subs.add(f); return () => { subs.delete(f); }; }, () => open, () => false);
