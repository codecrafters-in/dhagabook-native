import { computeTotals, r2, splitAmount, type Totals } from "@dhagabook/shared";

export { r2 };

/** One line as the bill screen holds it. Rates and quantities are what the user typed; money is worked out here the way the server does it. */
export interface CalcInput { qty: number; rate: number; discPct: number; taxPct: number; slabLimit?: number | null; slabPct?: number | null; cessPct?: number }

/** A bill discount is spread over every line (as on web), so tax, HSN totals and returns stay consistent. */
export const effDisc = (lineDisc: number, billDisc: number): number => (billDisc > 0 ? Math.round((100 - ((100 - lineDisc) * (100 - billDisc)) / 100) * 100) / 100 : lineDisc);

/** Tax rate of a line: the price slab (for example 5% up to Rs 1,000 a metre, 12% above) is applied to the net unit price. */
export const lineTaxPct = (l: CalcInput, billDisc = 0): number => (l.slabLimit != null && l.slabPct != null && l.rate * (1 - effDisc(l.discPct, billDisc) / 100) > l.slabLimit ? l.slabPct : l.taxPct);

/** Value of a line after its own discount, before the bill discount and tax. */
export const lineNet = (l: CalcInput): number => r2(l.qty * l.rate * (1 - l.discPct / 100));

/** Turn what the user typed for the bill discount into a percentage. `amt` is a rupee amount taken off the value after line discounts. */
export function billDiscPct(lines: CalcInput[], mode: "pct" | "amt", value: number): number {
  if (!(value > 0)) return 0;
  if (mode === "pct") return Math.min(99.99, value);
  const base = lines.reduce((a, l) => a + lineNet(l), 0);
  return base > 0 ? Math.min(99.99, Math.round((value / base) * 10000) / 100) : 0;
}

/** Same state (or no state known) means CGST and SGST; another state means IGST. */
export const isIntra = (place: string | null | undefined, companyState: string | null | undefined): boolean => !place || !companyState || place === companyState;

export interface RateRow { rate: number; taxable: number; tax: number }
export interface DocCalc extends Totals { rows: RateRow[]; discount: number; gross: number; lineAmounts: number[]; qty: number; /** The second bill in the CH book when a share goes there. */ chTotal: number }

/** Totals of a whole document plus the GST split by rate. Matches the server (computeTotals is the same shared function). */
export function docCalc(lines: CalcInput[], o: { intra: boolean; billDisc?: number; tcsPct?: number; charges?: { amount: number; taxPct: number }[]; /** The whole bill in the CH book: no tax. */ ch?: boolean; /** Share in percent that goes to a second, untaxed CH bill. */ chPercent?: number }): DocCalc {
  const bd = o.billDisc ?? 0;
  const share = o.ch ? 0 : o.chPercent ?? 0;
  const calc = lines.map((l) => {
    const row = { qty: l.qty, rate: l.rate, taxPct: o.ch ? 0 : lineTaxPct(l, bd), discPct: effDisc(l.discPct, bd), cessPct: o.ch ? 0 : l.cessPct ?? 0 };
    return share > 0 ? { ...row, discPct: 0, taxable: splitAmount(r2(l.qty * l.rate * (1 - row.discPct / 100)), share).gst } : row;
  });
  const chTotal = share > 0 ? computeTotals(lines.map((l) => { const d = effDisc(l.discPct, bd); return { qty: l.qty, rate: l.rate, taxPct: 0, discPct: 0, taxable: splitAmount(r2(l.qty * l.rate * (1 - d / 100)), share).ch }; }), { book: "ch", intra: o.intra }).total : 0;
  const charges = (o.ch ? [] : o.charges ?? []).filter((c) => c.amount > 0).map((c) => ({ qty: 1, rate: c.amount, taxPct: c.taxPct, discPct: 0 }));
  const all = [...calc, ...charges];
  const t = computeTotals(all, { book: o.ch ? "ch" : "gst", intra: o.intra, tcsPct: o.ch ? 0 : o.tcsPct ?? 0 });
  const byRate = new Map<number, RateRow>();
  for (const c of all) {
    const taxable = "taxable" in c ? (c.taxable as number) : r2(c.qty * c.rate * (1 - c.discPct / 100));
    const tax = o.intra ? r2(2 * r2((taxable * c.taxPct) / 200)) : r2((taxable * c.taxPct) / 100);
    const cur = byRate.get(c.taxPct) ?? { rate: c.taxPct, taxable: 0, tax: 0 };
    byRate.set(c.taxPct, { rate: c.taxPct, taxable: r2(cur.taxable + taxable), tax: r2(cur.tax + tax) });
  }
  const gross = r2(lines.reduce((a, l) => a + l.qty * l.rate, 0));
  const lineAmounts = lines.map((l) => lineNet(l));
  return { ...t, rows: [...byRate.values()].sort((a, b) => a.rate - b.rate), gross, discount: share > 0 ? r2(calc.length ? lines.reduce((a, l) => a + l.qty * l.rate - r2(l.qty * l.rate * (1 - effDisc(l.discPct, bd) / 100)), 0) : 0) : r2(gross - t.subtotal + 0), chTotal, lineAmounts, qty: lines.reduce((a, l) => a + l.qty, 0) };
}

const D = 86400000;
const ts = (iso: string): number => { const [y, m, d] = iso.split("-").map(Number) as [number, number, number]; return Date.UTC(y, m - 1, d); };
const iso = (t: number): string => new Date(t).toISOString().slice(0, 10);
/** Date + days (whole days, no time zone surprises). */
export const plusDays = (date: string, n: number): string => iso(ts(date) + n * D);
/** Whole days from one date to another. */
export const daysBetween = (from: string, to: string): number => Math.round((ts(to) - ts(from)) / D);
/** Credit days for a bill, from its date and due date (never below zero). */
export const termsFromDue = (date: string, due: string): number => Math.min(365, Math.max(0, daysBetween(date, due)));

export interface OpenItem { id: string; target: "invoice" | "opening"; outstanding: number }
export interface Allocated { id: string; target: "invoice" | "opening"; amount: number }
/**
 * Where a payment goes: the chosen bill first (if any), then the oldest bills (the list is already oldest first).
 * `amount` is money received; `deduction` is a discount or write-off that also settles bills. What is left over is an advance.
 */
export function allocate(open: OpenItem[], money: number, o: { againstId?: string; rest?: "advance" | "oldest"; deduction?: number } = {}): { rows: Allocated[]; advance: number } {
  let left = r2(money + (o.deduction ?? 0));
  const rows: Allocated[] = [];
  const take = (b: OpenItem) => { const a = Math.min(left, b.outstanding); if (a > 0) { rows.push({ id: b.id, target: b.target, amount: r2(a) }); left = r2(left - a); } };
  const first = o.againstId ? open.find((b) => b.id === o.againstId) : undefined;
  if (first) take(first);
  if (!first || o.rest === "oldest") for (const b of open) if (b.id !== first?.id) take(b);
  return { rows, advance: left };
}

/** GST of a saved document by rate (the same table the app shows while making the bill). */
export function taxByRate(lines: { taxPct: number; taxable: number; tax: number }[]): RateRow[] {
  const m = new Map<number, RateRow>();
  for (const l of lines) { const c = m.get(l.taxPct) ?? { rate: l.taxPct, taxable: 0, tax: 0 }; m.set(l.taxPct, { rate: l.taxPct, taxable: r2(c.taxable + l.taxable), tax: r2(c.tax + l.tax) }); }
  return [...m.values()].sort((a, b) => a.rate - b.rate);
}
