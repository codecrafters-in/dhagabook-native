import { z } from "zod";
import { qtyNum, roundQty } from "./qty";

/** A bundle chosen on a sales or purchase document. The goods stay on the document's own lines (one per size), so stock, GST and
 *  returns work as before; this only records which of them are shown together as one bundle line. */
export const DocBundleSchema = z.object({
  id: z.string().uuid(), name: z.string().trim().min(1).max(120), count: z.number().int().min(1).max(1_000_000),
  items: z.array(z.object({ variantId: z.string().uuid(), /** Quantity in ONE bundle. */ qty: qtyNum(0.001) })).min(1).max(200),
});
export type DocBundle = z.infer<typeof DocBundleSchema>;

/** The bundles that the lines can really hold: a count is lowered, or the bundle left out, when its goods are no longer all there. */
export function fitBundles(bundles: DocBundle[] | null | undefined, lines: { variantId: string; qty: number }[]): DocBundle[] {
  const left = new Map<string, number>();
  for (const l of lines) left.set(l.variantId, roundQty((left.get(l.variantId) ?? 0) + l.qty));
  const out: DocBundle[] = [];
  for (const b of bundles ?? []) {
    const need = new Map<string, number>();
    for (const i of b.items) need.set(i.variantId, roundQty((need.get(i.variantId) ?? 0) + i.qty));
    const count = Math.min(b.count, ...[...need].map(([v, q]) => Math.floor(roundQty((left.get(v) ?? 0) / q))));
    if (!(count > 0)) continue;
    for (const [v, q] of need) left.set(v, roundQty(left.get(v)! - q * count));
    out.push({ ...b, count });
  }
  return out;
}

/** How much of each variant is inside the bundles. */
export function bundledQty(bundles: DocBundle[]): Map<string, number> {
  const m = new Map<string, number>();
  for (const b of bundles) for (const i of b.items) m.set(i.variantId, roundQty((m.get(i.variantId) ?? 0) + i.qty * b.count));
  return m;
}

interface PaperLine { id: string; variantId: string; qty: number; rate: number; discPct: number; taxPct: number; taxable: number; hsn: string; unit: string }
/** One printed row: a bundle, or a line (what is left of it outside the bundles). */
export interface PaperRow<L> { key: string; bundle?: { name: string; count: number }; line: L; qty: number; unit: string; /** Per piece; the average when sizes have different rates. */ rate: number; disc: string; tax: string; hsn: string; taxable: number }

const r2 = (n: number) => Math.round((n + Number.EPSILON) * 100) / 100;
const uniq = (a: (string | number)[]) => [...new Set(a)].filter((x) => x !== "").join(" / ");

/** The rows to show and print: each bundle as one row, then everything outside a bundle. The amounts always add up to the lines' own. */
export function paperRows<L extends PaperLine>(lines: L[], bundles?: DocBundle[] | null): PaperRow<L>[] {
  const left = lines.map((l) => ({ line: l, qty: l.qty, taxable: l.taxable })); // a list, not a map: an item may stand on two lines
  const rows: PaperRow<L>[] = [];
  for (const [n, b] of fitBundles(bundles, lines).entries()) {
    const parts: { line: L; qty: number; taxable: number }[] = [];
    for (const [v, q] of bundledQty([b])) {
      let need = q;
      for (const x of left) {
        if (x.line.variantId !== v || x.qty <= 0 || need <= 0) continue;
        const all = x.qty <= need, qty = all ? x.qty : need, taxable = all ? x.taxable : r2(x.line.taxable * qty / x.line.qty);
        need = roundQty(need - qty); x.qty = all ? 0 : roundQty(x.qty - qty); x.taxable = r2(x.taxable - taxable);
        parts.push({ line: x.line, qty, taxable });
      }
    }
    const qty = roundQty(parts.reduce((a, p) => a + p.qty, 0)), ls = parts.map((p) => p.line);
    rows.push({
      key: `b${n}-${b.id}`, bundle: { name: b.name, count: b.count }, line: ls[0]!, qty, unit: uniq(ls.map((l) => l.unit)),
      rate: new Set(ls.map((l) => l.rate)).size === 1 ? ls[0]!.rate : r2(parts.reduce((a, p) => a + p.line.rate * p.qty, 0) / qty),
      disc: uniq(ls.map((l) => l.discPct)), tax: uniq(ls.map((l) => l.taxPct)), hsn: uniq(ls.map((l) => l.hsn)), taxable: r2(parts.reduce((a, p) => a + p.taxable, 0)),
    });
  }
  for (const { line: l, qty, taxable } of left) if (qty > 0 || l.qty <= 0) rows.push({ key: l.id, line: l, qty, unit: l.unit, rate: l.rate, disc: String(l.discPct), tax: String(l.taxPct), hsn: l.hsn, taxable });
  return rows;
}
