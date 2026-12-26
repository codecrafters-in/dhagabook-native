import type { DraftInfo, SalesDoc, SalesItem } from "@dhagabook/shared";
import type { Cart, CartKind, CartLine } from "./cart";
import { plusDays, termsFromDue } from "./sales-calc";

type Patch = Partial<Cart>;

/** A saved line, as the bill screen holds it. `stock` is unknown here. */
const lineFromDoc = (l: SalesDoc["lines"][number]): CartLine => ({
  variantId: l.variantId, label: l.label, qty: l.qty, rate: l.rate, taxPct: l.taxPct, discPct: l.discPct,
  name: l.name || l.label, colour: l.colour, size: l.size, designNo: l.designNo, unit: l.unit, stock: null, slabLimit: null, slabPct: null, ...(l.cessPct ? { cessPct: l.cessPct } : {}),
});

/** What a duplicate or an edit of a saved document puts on the bill screen. `date` is today for a duplicate and the original date when editing. */
export function cartFromDoc(d: SalesDoc, o: { edit: boolean; today: string }): Patch {
  const kind: CartKind = d.kind === "bill" ? "bill" : d.kind === "quotation" ? "quotation" : d.kind === "order" ? "order" : "invoice";
  const date = o.edit ? d.date : o.today;
  // A bill saved without credit days still has a due date, from the customer's usual terms: an edit keeps it.
  const days = d.termsDays ?? (o.edit && d.dueDate ? termsFromDue(d.date, d.dueDate) : 0);
  return {
    kind, party: { id: d.partyId, name: d.partyName, phone: d.partyPhone }, lines: d.lines.map(lineFromDoc), note: d.note, date,
    termsDays: String(days), dueDate: plusDays(date, days), place: d.placeOfSupply ?? "",
    agentId: d.agentId ?? "", agentName: d.agentName ?? "", agentPct: d.agentId ? d.agentCommissionPct : null,
    transporterId: d.transporterId ?? "", transporterName: d.transporterName ?? "", lrNo: d.lrNo ?? "",
    vendorBillNo: o.edit || d.kind !== "bill" ? d.vendorBillNo ?? "" : "", validTill: d.validTill ?? "", godownId: d.godownId ?? "",
    charges: (d.charges ?? []).map((c) => ({ label: c.label, amount: String(c.amount), taxPct: c.taxPct, sac: c.sac })), tcsPct: d.tcsPct ? String(d.tcsPct) : "",
    supplyType: d.supplyType ?? "regular", rcm: !!d.reverseCharge, editId: o.edit ? d.id : "", shipTo: d.shipTo ?? null, bundles: d.bundles ?? [], chBook: d.kind === "invoice" && d.book === "ch", chPercent: d.chPercent ? String(d.chPercent) : "",
  };
}

/** A saved draft. Its lines carry no names, so they are filled in from the item list (an unknown item shows as "Item"). */
export function cartFromDraft(d: DraftInfo, items: SalesItem[], today: string): Patch {
  const by = new Map(items.map((i) => [i.variantId, i]));
  const date = d.date ?? today;
  return {
    kind: d.kind === "bill" ? "bill" : "invoice", party: { id: d.partyId, name: d.partyName }, note: d.note, date, draftId: d.id,
    lines: d.lines.map((l) => {
      const i = by.get(l.variantId);
      return { variantId: l.variantId, label: i?.label ?? "Item", qty: l.qty, rate: l.rate, taxPct: l.taxPct, discPct: l.discPct, name: i?.name ?? "Item", colour: i?.colour ?? "", size: i?.size ?? "", designNo: i?.designNo ?? "", unit: i?.unit ?? "", stock: null, slabLimit: i?.slabLimit ?? null, slabPct: i?.slabPct ?? null, ...(l.cessPct ? { cessPct: l.cessPct } : {}) };
    }),
    termsDays: String(d.termsDays ?? 0), dueDate: plusDays(date, d.termsDays ?? 0), place: d.placeOfSupply ?? "", agentId: d.agentId ?? "", agentPct: d.agentId ? d.agentCommissionPct ?? null : null,
    transporterId: d.transporterId ?? "", lrNo: d.lrNo ?? "", vendorBillNo: d.vendorBillNo ?? "", godownId: d.godownId ?? "",
    charges: (d.charges ?? []).map((c) => ({ label: c.label, amount: String(c.amount), taxPct: c.taxPct, sac: c.sac })), tcsPct: d.tcsPct ? String(d.tcsPct) : "",
    supplyType: d.supplyType ?? "regular", rcm: !!d.reverseCharge, shipTo: d.shipTo ?? null, bundles: d.bundles ?? [], chBook: d.kind !== "bill" && d.book === "ch", chPercent: d.chPercent ? String(d.chPercent) : "",
  };
}
