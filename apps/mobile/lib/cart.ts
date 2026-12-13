import { useSyncExternalStore } from "react";
import { computeTotals, type SalesItem, type Totals } from "@dhagabook/shared";

export interface CartLine { variantId: string; label: string; qty: number; rate: number; taxPct: number }
export type CartKind = "invoice" | "bill";
export interface CartParty { id: string; name: string; phone?: string }
interface Cart { kind: CartKind; party: CartParty | null; lines: CartLine[]; vendorBillNo: string }

let cart: Cart = { kind: "invoice", party: null, lines: [], vendorBillNo: "" };
const listeners = new Set<() => void>();
const set = (c: Cart) => { cart = c; listeners.forEach((l) => l()); };

export const getCart = (): Cart => cart;
export const useCart = (): Cart => useSyncExternalStore((l) => { listeners.add(l); return () => { listeners.delete(l); }; }, () => cart);
export const setParty = (party: Cart["party"]) => set({ ...cart, party });
export const addLine = (i: Pick<SalesItem, "variantId" | "label" | "taxPct">, qty: number, rate: number) =>
  set({ ...cart, lines: [...cart.lines.filter((l) => l.variantId !== i.variantId), { variantId: i.variantId, label: i.label, qty, rate, taxPct: i.taxPct }] });
export const removeLine = (variantId: string) => set({ ...cart, lines: cart.lines.filter((l) => l.variantId !== variantId) });
export const clearCart = () => set({ kind: "invoice", party: null, lines: [], vendorBillNo: "" });
export const setVendorBillNo = (vendorBillNo: string) => set({ ...cart, vendorBillNo });
/** Open the bill screen for a sale or a purchase; switching between them starts a fresh cart. */
export const startCart = (kind: CartKind) => { if (cart.kind !== kind) set({ kind, party: null, lines: [], vendorBillNo: "" }); };
export const cartTotals = (lines: CartLine[]): Totals => computeTotals(lines, { book: "gst", intra: true });
