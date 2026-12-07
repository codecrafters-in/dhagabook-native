import { useSyncExternalStore } from "react";
import { computeTotals, type SalesItem, type Totals } from "@dhagabook/shared";

export interface CartLine { variantId: string; label: string; qty: number; rate: number; taxPct: number }
interface Cart { party: { id: string; name: string } | null; lines: CartLine[] }

let cart: Cart = { party: null, lines: [] };
const listeners = new Set<() => void>();
const set = (c: Cart) => { cart = c; listeners.forEach((l) => l()); };

export const useCart = (): Cart => useSyncExternalStore((l) => { listeners.add(l); return () => { listeners.delete(l); }; }, () => cart);
export const setParty = (party: Cart["party"]) => set({ ...cart, party });
export const addLine = (i: Pick<SalesItem, "variantId" | "label" | "taxPct">, qty: number, rate: number) =>
  set({ ...cart, lines: [...cart.lines.filter((l) => l.variantId !== i.variantId), { variantId: i.variantId, label: i.label, qty, rate, taxPct: i.taxPct }] });
export const removeLine = (variantId: string) => set({ ...cart, lines: cart.lines.filter((l) => l.variantId !== variantId) });
export const clearCart = () => set({ party: null, lines: [] });
export const cartTotals = (lines: CartLine[]): Totals => computeTotals(lines, { book: "gst", intra: true });
