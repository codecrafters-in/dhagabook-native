import { computeTotals, r2, roundQty, type SalesDoc, type SalesDocItem, type Totals } from "@dhagabook/shared";
import { addDays } from "./forms";

/** One line of a vendor bill or purchase order as the screen holds it. */
export interface PLine { variantId: string; label: string; designNo: string; name: string; colour: string; size: string; sku: string; unit: string; qty: number; rate: number; taxPct: number; discPct: number; cessPct: number }

/** A bill discount is spread over every line (same as web) so GST stays correct per line. */
export const effDisc = (lineDisc: number, billDisc: number): number => (billDisc > 0 ? Math.round((100 - ((100 - lineDisc) * (100 - billDisc)) / 100) * 100) / 100 : lineDisc);

/** What was typed for the bill discount, as a percent of the value after line discounts. */
export function billDiscPct(lines: Pick<PLine, "qty" | "rate" | "discPct">[], mode: "pct" | "amt", value: number): number {
  if (!(value > 0)) return 0;
  if (mode === "pct") return Math.min(99.99, value);
  const base = lines.reduce((a, l) => a + r2(l.qty * l.rate * (1 - l.discPct / 100)), 0);
  return base > 0 ? Math.min(99.99, Math.round((value / base) * 10000) / 100) : 0;
}

export interface Charge { label: string; amount: number; taxPct: number; sac?: string }
export interface BillCalc extends Totals { lineAmounts: number[]; qty: number; byRate: { rate: number; taxable: number; tax: number }[] }

/** Totals of a bill: matches the server (same shared computeTotals). `intra` = vendor in the same state (CGST + SGST), otherwise IGST. */
export function billCalc(lines: PLine[], o: { intra: boolean; billDisc?: number; tcsPct?: number; charges?: Charge[] }): BillCalc {
  const bd = o.billDisc ?? 0;
  const rows = lines.map((l) => ({ qty: l.qty, rate: l.rate, taxPct: l.taxPct, discPct: effDisc(l.discPct, bd), cessPct: l.cessPct }));
  const ch = (o.charges ?? []).filter((c) => c.amount > 0).map((c) => ({ qty: 1, rate: c.amount, taxPct: c.taxPct, discPct: 0 }));
  const all = [...rows, ...ch];
  const t = computeTotals(all, { book: "gst", intra: o.intra, tcsPct: o.tcsPct ?? 0 });
  const map = new Map<number, { rate: number; taxable: number; tax: number }>();
  for (const c of all) {
    const taxable = r2(c.qty * c.rate * (1 - c.discPct / 100));
    const cur = map.get(c.taxPct) ?? { rate: c.taxPct, taxable: 0, tax: 0 };
    map.set(c.taxPct, { rate: c.taxPct, taxable: r2(cur.taxable + taxable), tax: r2(cur.tax + (taxable * c.taxPct) / 100) });
  }
  return { ...t, lineAmounts: lines.map((l) => r2(l.qty * l.rate * (1 - l.discPct / 100))), qty: lines.reduce((a, l) => a + l.qty, 0), byRate: [...map.values()].sort((a, b) => a.rate - b.rate) };
}

/** The vendor is in the same state as the shop (or unknown): CGST and SGST. */
export const sameState = (vendorState: string | null | undefined, companyGstin: string | null | undefined): boolean => {
  const mine = companyGstin ? companyGstin.slice(0, 2) : null;
  return !vendorState || !mine || vendorState === mine;
};

/** Whole days between two yyyy-mm-dd dates (never negative). */
export const daysBetween = (from: string, to: string): number => Math.max(0, Math.round((Date.parse(to) - Date.parse(from)) / 86400000));
export const dueFrom = (date: string, days: number): string => addDays(date, Math.max(0, Math.round(days)));

export type BillState = { label: "Draft" | "Cancelled" | "Paid" | "Part paid" | "Overdue" | "Due soon" | "Due"; tone: "muted" | "good" | "warn" };
/** Status word of a vendor bill for lists and detail. */
export function billState(d: Pick<SalesDocItem, "status" | "paid" | "outstanding" | "dueDate">, today: string): BillState {
  if (d.status === "cancelled") return { label: "Cancelled", tone: "muted" };
  if (d.status === "draft") return { label: "Draft", tone: "muted" };
  if (d.outstanding <= 0) return { label: "Paid", tone: "good" };
  if (d.dueDate && d.dueDate < today) return { label: "Overdue", tone: "warn" };
  if (d.paid > 0) return { label: "Part paid", tone: "warn" };
  if (d.dueDate && d.dueDate <= addDays(today, 7)) return { label: "Due soon", tone: "warn" };
  return { label: "Due", tone: "muted" };
}

/** Group item variants by product so a product with colours and sizes is one row. */
export function groupItems<T extends { designNo: string; name: string }>(items: T[]): { key: string; name: string; designNo: string; variants: T[] }[] {
  const m = new Map<string, { key: string; name: string; designNo: string; variants: T[] }>();
  for (const i of items) {
    const key = `${i.designNo}|${i.name}`;
    const g = m.get(key) ?? { key, name: i.name, designNo: i.designNo, variants: [] };
    g.variants.push(i);
    m.set(key, g);
  }
  return [...m.values()];
}

/** Receive-goods defaults: every line still due, fully. */
export const dueQty = (l: { qty: number; receivedQty: number }): number => roundQty(l.qty - l.receivedQty);
export const receiveDefaults = (lines: { variantId: string; qty: number; receivedQty: number }[]): Record<string, number> => Object.fromEntries(lines.map((l) => [l.variantId, dueQty(l)]));

/** Status of a purchase order worked out from the quantities (an order never sits at "Placed" with everything in). */
export function poShownStatus(po: { status: string; lines: { qty: number; receivedQty: number }[] }): string {
  if (po.status !== "sent" && po.status !== "part_received") return po.status;
  if (po.lines.length > 0 && po.lines.every((l) => l.receivedQty >= l.qty)) return "received";
  return po.lines.some((l) => l.receivedQty > 0) ? "part_received" : po.status;
}
export const PO_LABEL: Record<string, string> = { draft: "Draft", sent: "Placed", part_received: "Partly received", received: "Received", cancelled: "Cancelled" };

/** Debit note value for the quantities being returned: the bill's taxable value per unit plus its GST. */
export function debitValue(bill: Pick<SalesDoc, "lines">, qty: Record<string, number>): number {
  const v = bill.lines.reduce((a, l) => a + (l.qty > 0 ? (l.taxable / l.qty) * (qty[l.variantId] ?? 0) * (1 + l.taxPct / 100) : 0), 0);
  return Math.round(v * 100) / 100;
}
/** Quantity of a bill line that can still be returned. */
export const canReturn = (bill: Pick<SalesDoc, "credited">, l: { variantId: string; qty: number }): number => roundQty(l.qty - (bill.credited[l.variantId] ?? 0));
