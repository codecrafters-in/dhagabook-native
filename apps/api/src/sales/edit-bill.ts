import { r2, roundQty } from "@dhagabook/shared";

/** A product's cost after one of its purchase bills was corrected: what is left of that bill is valued at the corrected price, the rest keeps its own.
 *  Goods are taken to leave oldest first, so what is on hand is counted as this bill's goods up to the bill's quantity. */
export function costAfterEdit(x: { cost: number; before: number; after: number; oldQty: number; oldRate: number; newQty: number; newRate: number }): number {
  if (x.after <= 0) return x.newQty > 0 ? r2(x.newRate) : x.cost;
  const was = Math.min(Math.max(0, x.before), x.oldQty), others = roundQty(Math.max(0, x.before) - was);
  const own = others > 0 ? (x.before * x.cost - was * x.oldRate) / others : 0, otherCost = own > 0 ? own : x.cost;
  const now = Math.min(x.after, x.newQty), rest = roundQty(x.after - now);
  return r2((now * x.newRate + rest * otherCost) / x.after);
}

export interface EditLine { variantId: string; qty: number; rate: number; discPct?: number; taxPct?: number }
const n = (x: number) => x.toLocaleString("en-IN", { maximumFractionDigits: 3 });

/** What changed on the items of a bill, for its history: "Pen 10 → 8, price Rs 20 → Rs 25". */
export function lineChanges(old: EditLine[], now: EditLine[], name: (id: string) => string): string[] {
  const out: string[] = [];
  for (const o of old) {
    const x = now.find((l) => l.variantId === o.variantId);
    if (!x) { out.push(`${name(o.variantId)} removed (${n(o.qty)})`); continue; }
    const p = [x.qty !== o.qty ? `${n(o.qty)} → ${n(x.qty)}` : "", x.rate !== o.rate ? `price Rs ${n(o.rate)} → Rs ${n(x.rate)}` : "", (x.discPct ?? 0) !== (o.discPct ?? 0) ? `discount ${n(o.discPct ?? 0)}% → ${n(x.discPct ?? 0)}%` : "", (x.taxPct ?? 0) !== (o.taxPct ?? 0) ? `GST ${n(o.taxPct ?? 0)}% → ${n(x.taxPct ?? 0)}%` : ""].filter(Boolean);
    if (p.length) out.push(`${name(o.variantId)} ${p.join(", ")}`);
  }
  for (const x of now) if (!old.some((o) => o.variantId === x.variantId)) out.push(`${name(x.variantId)} added (${n(x.qty)})`);
  return out.length > 3 ? [...out.slice(0, 3), `${out.length - 3} more item changes`] : out;
}
