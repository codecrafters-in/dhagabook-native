import type { Cart } from "./cart";
import { billDiscPct, effDisc, lineTaxPct, plusDays, termsFromDue } from "./sales-calc";
import { todayIso } from "./format";

/** The bill discount as a percentage, from what is typed in the cart. */
export const cartBillDisc = (c: Pick<Cart, "lines" | "billDisc" | "billDiscMode">): number =>
  billDiscPct(c.lines.filter((l) => l.qty > 0), c.billDiscMode, Number(c.billDisc.replace(/,/g, "")) || 0);

/** Credit days of the bill: typed for a sale, worked out from the due date for a purchase (as on web). */
export const cartTerms = (c: Pick<Cart, "kind" | "termsDays" | "dueDate" | "date">): number =>
  c.kind === "bill" ? termsFromDue(c.date || todayIso(), c.dueDate || c.date || todayIso()) : Math.min(365, Math.max(0, Math.round(Number(c.termsDays) || 0)));

/** Charges that are filled in (a name and an amount), as the API takes them. */
export const cartCharges = (c: Pick<Cart, "charges">): { label: string; sac: string; amount: number; taxPct: number }[] =>
  c.charges.map((x) => ({ label: x.label.trim(), sac: "", amount: Number(x.amount.replace(/,/g, "")) || 0, taxPct: x.taxPct })).filter((x) => x.label && x.amount > 0);
export const cartTcs = (c: Pick<Cart, "tcsPct">): number => Math.min(10, Math.max(0, Number(c.tcsPct) || 0));

export const cartDue = (c: Pick<Cart, "kind" | "termsDays" | "dueDate" | "date">): string => (c.kind === "bill" && c.dueDate ? c.dueDate : plusDays(c.date || todayIso(), cartTerms(c)));

/**
 * What the API takes for a new invoice, purchase bill, quote or order: the same fields the web form sends.
 * Lines with no quantity are left out. The bill discount is folded into each line, so the server keeps tax, HSN totals and returns consistent.
 */
export function buildDocBody(c: Cart, partyId: string, godownId?: string): Record<string, unknown> {
  const bd = cartBillDisc(c);
  const lines = c.lines.filter((l) => l.qty > 0).map((l) => ({ variantId: l.variantId, qty: l.qty, rate: l.rate, taxPct: lineTaxPct(l, bd), discPct: effDisc(l.discPct, bd), cessPct: 0 }));
  const agent = c.agentId ? { agentId: c.agentId, ...(c.agentPct != null ? { agentCommissionPct: c.agentPct } : {}) } : { agentId: null };
  const common = {
    partyId, date: c.date || todayIso(), note: c.note.trim(), lines, ...agent, termsDays: cartTerms(c),
    placeOfSupply: c.place || null, transporterId: c.transporterId || null, lrNo: c.lrNo.trim(),
  };
  const ship = c.kind === "bill" ? {} : { shipTo: c.shipTo };
  if (c.kind === "quotation" || c.kind === "order") return { ...common, ...ship, kind: c.kind, chPercent: 0, ...(c.kind === "quotation" ? { validTill: c.validTill || plusDays(c.date || todayIso(), 7) } : {}) };
  return {
    ...common, ...ship, book: "gst", chPercent: 0, charges: cartCharges(c), tcsPct: cartTcs(c), godownId,
    ...(c.kind === "invoice" && c.supplyType && c.supplyType !== "regular" ? { supplyType: c.supplyType } : {}),
    ...(c.kind === "bill" ? { vendorBillNo: c.vendorBillNo.trim(), ...(c.rcm ? { reverseCharge: true } : {}) } : {}),
  };
}

/** Extra transport details (vehicle, bales, freight) are saved after the invoice exists, through the same dispatch call the web uses. */
export function dispatchBody(c: Pick<Cart, "transporterId" | "lrNo" | "vehicleNo" | "bales" | "freightTerms" | "date">): { transporterId: string | null; lrNo: string; vehicleNo: string; dispatchedOn: string | null; bales?: number; freightTerms?: string } | null {
  const bales = Math.round(Number(c.bales) || 0);
  if (!c.vehicleNo.trim() && !bales && !c.freightTerms) return null;
  return { transporterId: c.transporterId || null, lrNo: c.lrNo.trim(), vehicleNo: c.vehicleNo.trim(), dispatchedOn: null, ...(bales > 0 ? { bales } : {}), ...(c.freightTerms ? { freightTerms: c.freightTerms } : {}) };
}
