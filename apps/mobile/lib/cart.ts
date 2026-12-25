import { useSyncExternalStore } from "react";
import { computeTotals, type SalesItem, type ShipTo, type Totals } from "@dhagabook/shared";

export interface CartLine {
  variantId: string; label: string; qty: number; rate: number; taxPct: number;
  /** Line discount in percent. */ discPct: number;
  name: string; colour: string; size: string; designNo: string; unit: string;
  /** Stock on hand when the line was added (null for services and purchases). */ stock: number | null;
  slabLimit: number | null; slabPct: number | null;
}
export type CartKind = "invoice" | "bill" | "quotation" | "order";
export interface CartParty { id: string; name: string; phone?: string }
export interface Cart {
  kind: CartKind; party: CartParty | null; lines: CartLine[]; vendorBillNo: string; validTill: string; note: string;
  /** B2C: the bill goes to the walk-in customer and the money is taken at the counter. */ retail: boolean;
  date: string; termsDays: string; dueDate: string; place: string;
  agentId: string; agentName: string; agentPct: number | null; transporterId: string; transporterName: string;
  lrNo: string; vehicleNo: string; bales: string; freightTerms: string;
  billDiscMode: "pct" | "amt"; billDisc: string;
  recv: string; recvMode: string; godownId: string;
  /** Freight, packing and other charges, taxed like a service (amount typed as text). */ charges: CartCharge[];
  tcsPct: string; supplyType: string; /** Reverse charge on a purchase. */ rcm: boolean;
  /** Set when this screen continues a saved draft or edits a quote or order. */ draftId: string; editId: string;
  /** Where the goods go; null = the usual address of the customer. */ shipTo: ShipTo | null;
}
export interface CartCharge { label: string; amount: string; taxPct: number }

const blank = (kind: CartKind): Cart => ({
  kind, party: null, lines: [], vendorBillNo: "", validTill: "", note: "", retail: false, date: "", termsDays: "0", dueDate: "", place: "",
  agentId: "", agentName: "", agentPct: null, transporterId: "", transporterName: "", lrNo: "", vehicleNo: "", bales: "", freightTerms: "",
  billDiscMode: "pct", billDisc: "", recv: "", recvMode: "cash", godownId: "", charges: [], tcsPct: "", supplyType: "regular", rcm: false, draftId: "", editId: "", shipTo: null,
});
let cart: Cart = blank("invoice");
const listeners = new Set<() => void>();
const set = (c: Cart) => { cart = c; listeners.forEach((l) => l()); };

export const getCart = (): Cart => cart;
export const useCart = (): Cart => useSyncExternalStore((l) => { listeners.add(l); return () => { listeners.delete(l); }; }, () => cart);
/** Change any of the header fields in one go. */
export const patchCart = (p: Partial<Cart>) => set({ ...cart, ...p });
export const setParty = (party: Cart["party"]) => set({ ...cart, party, ...(party?.id === cart.party?.id ? {} : { shipTo: null }), ...(party ? {} : { agentId: "", agentName: "", agentPct: null, place: "" }) });

type ItemLike = Pick<SalesItem, "variantId" | "label" | "taxPct"> & Partial<Omit<SalesItem, "variantId" | "label" | "taxPct">>;
const lineOf = (i: ItemLike, qty: number, rate: number): CartLine => ({
  variantId: i.variantId, label: i.label, qty, rate, taxPct: i.taxPct, discPct: 0,
  name: i.name ?? i.label, colour: i.colour ?? "", size: i.size ?? "", designNo: i.designNo ?? "", unit: i.unit ?? "",
  stock: i.service || cart.kind === "bill" ? null : (i.stock ?? null), slabLimit: i.slabLimit ?? null, slabPct: i.slabPct ?? null,
});
/** Put an item on the bill with this quantity (replaces the quantity if the item is already there; a discount already set is kept). */
export const addLine = (i: ItemLike, qty: number, rate: number) => {
  const old = cart.lines.find((l) => l.variantId === i.variantId);
  const next = { ...lineOf(i, qty, rate), discPct: old?.discPct ?? 0 };
  set({ ...cart, lines: old ? cart.lines.map((l) => (l.variantId === i.variantId ? next : l)) : [...cart.lines, next] });
};
/** Change one line: quantity, rate, discount, GST. */
export const patchLine = (variantId: string, p: Partial<Pick<CartLine, "qty" | "rate" | "discPct" | "taxPct">>) =>
  set({ ...cart, lines: cart.lines.map((l) => (l.variantId === variantId ? { ...l, ...p } : l)) });
/** The +/- buttons: quantity never goes below zero; at zero the line stays (remove is its own action). */
export const stepQty = (variantId: string, by: number) => {
  const l = cart.lines.find((x) => x.variantId === variantId);
  if (l) patchLine(variantId, { qty: Math.max(0, Math.round((l.qty + by) * 1000) / 1000) });
};
export const removeLine = (variantId: string) => set({ ...cart, lines: cart.lines.filter((l) => l.variantId !== variantId) });
/** Start a fresh cart of this kind whatever is in it now (used when opening a draft, an edit or a duplicate). */
export const resetCart = (kind: CartKind) => set(blank(kind));
export const clearCart = () => set(blank("invoice"));
/** Switch between quote, order and invoice while keeping the customer and items. */
export const setKind = (kind: CartKind) => set({ ...cart, kind });
export const setValidTill = (validTill: string) => set({ ...cart, validTill });
export const setNote = (note: string) => set({ ...cart, note });
/** Quotes and orders go to /sales/docs; invoices and bills have their own endpoints. */
export const isSalesDoc = (k: CartKind): boolean => k === "quotation" || k === "order";
export const setVendorBillNo = (vendorBillNo: string) => set({ ...cart, vendorBillNo });
/** Open the bill screen for a sale or a purchase; switching between them starts a fresh cart. */
export const startCart = (kind: CartKind) => { if (cart.kind !== kind) set(blank(kind)); };
export const cartTotals = (lines: { qty: number; rate: number; taxPct: number; discPct?: number }[]): Totals => computeTotals(lines, { book: "gst", intra: true });
