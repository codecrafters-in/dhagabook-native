import { z } from "zod";

/** One supplier invoice as the GST portal lists it in GSTR-2B. */
export interface Gstr2bRow { gstin: string; invoiceNo: string; date: string; taxable: number; cgst: number; sgst: number; igst: number }
export const Gstr2bMatchSchema = z.object({
  from: z.string().regex(/^\d{4}-\d{2}-\d{2}$/), to: z.string().regex(/^\d{4}-\d{2}-\d{2}$/), book: z.enum(["gst", "ch", "both"]).default("gst"),
  rows: z.array(z.object({ gstin: z.string().trim().max(20), invoiceNo: z.string().trim().max(60), date: z.string().max(10), taxable: z.number(), cgst: z.number(), sgst: z.number(), igst: z.number() })).max(5000),
});
export interface Gstr2bBill { id: string; number: string; vendorBillNo: string; party: string; gstin: string; date: string; taxable: number; cgst: number; sgst: number; igst: number }
export interface Gstr2bResult {
  matched: { portal: Gstr2bRow; bill: Gstr2bBill }[];
  /** Same supplier and invoice number but the tax or value is different. */
  mismatch: { portal: Gstr2bRow; bill: Gstr2bBill; diff: number }[];
  /** On the portal (you can claim it) but not entered as a vendor bill. */
  missingInBooks: Gstr2bRow[];
  /** Entered as a vendor bill but not on the portal: the supplier has not filed, so the credit is at risk. */
  missingOnPortal: Gstr2bBill[];
  claimable: number; atRisk: number;
}

const r2 = (n: number) => Math.round(n * 100) / 100;
const num = (v: unknown) => { const n = Number(v); return Number.isFinite(n) ? n : 0; };
const norm = (s: string) => s.toUpperCase().replace(/[^A-Z0-9]/g, "").replace(/^0+/, "");
const isoDate = (d: string) => { const m = /^(\d{2})[-/](\d{2})[-/](\d{4})$/.exec(d.trim()); return m ? `${m[3]}-${m[2]}-${m[1]}` : d.trim(); };

/** Reads a GSTR-2B JSON downloaded from the portal, or a simple CSV: gstin, invoice number, date, taxable, cgst, sgst, igst. Returns null when it is neither. */
export function parseGstr2b(text: string): Gstr2bRow[] | null {
  const t = text.trim();
  if (t.startsWith("{")) {
    let j: any; try { j = JSON.parse(t); } catch { return null; } // eslint-disable-line @typescript-eslint/no-explicit-any
    const b2b = j?.data?.docdata?.b2b ?? j?.docdata?.b2b ?? j?.b2b;
    if (!Array.isArray(b2b)) return null;
    const out: Gstr2bRow[] = [];
    for (const s of b2b) for (const inv of s.inv ?? []) {
      let txval = num(inv.txval), c = num(inv.cgst), sg = num(inv.sgst), i = num(inv.igst);
      if (Array.isArray(inv.itms)) { txval = 0; c = 0; sg = 0; i = 0; for (const it of inv.itms) { const d = it.itm_det ?? it; txval += num(d.txval); c += num(d.camt); sg += num(d.samt); i += num(d.iamt); } }
      out.push({ gstin: String(s.ctin ?? "").toUpperCase(), invoiceNo: String(inv.inum ?? ""), date: isoDate(String(inv.dt ?? inv.idt ?? "")), taxable: r2(txval), cgst: r2(inv.cgst !== undefined && !inv.itms ? num(inv.cgst) : c), sgst: r2(sg), igst: r2(i) });
    }
    return out;
  }
  const lines = t.split(/\r?\n/).map((l) => l.trim()).filter(Boolean);
  if (lines.length === 0) return null;
  const cells = (l: string) => l.split(",").map((c) => c.trim().replace(/^"|"$/g, ""));
  const first = cells(lines[0]!);
  const body = Number.isNaN(Number(first[3])) ? lines.slice(1) : lines;
  const out: Gstr2bRow[] = [];
  for (const l of body) {
    const c = cells(l);
    if (c.length < 7 || !c[0] || !c[1]) return null;
    out.push({ gstin: c[0]!.toUpperCase(), invoiceNo: c[1]!, date: isoDate(c[2]!), taxable: num(c[3]), cgst: num(c[4]), sgst: num(c[5]), igst: num(c[6]) });
  }
  return out.length ? out : null;
}

/** Matches portal rows with vendor bills by supplier GSTIN and invoice number (ignoring case, spaces, dashes and leading zeros). Tax within Rs 1 counts as equal. */
export function matchGstr2b(rows: Gstr2bRow[], bills: Gstr2bBill[]): Gstr2bResult {
  const key = (g: string, n: string) => `${g.toUpperCase()}|${norm(n)}`;
  const byKey = new Map<string, Gstr2bBill>();
  for (const b of bills) byKey.set(key(b.gstin, b.vendorBillNo || b.number), b);
  const used = new Set<string>();
  const res: Gstr2bResult = { matched: [], mismatch: [], missingInBooks: [], missingOnPortal: [], claimable: 0, atRisk: 0 };
  for (const p of rows) {
    const b = byKey.get(key(p.gstin, p.invoiceNo));
    if (!b) { res.missingInBooks.push(p); continue; }
    used.add(b.id);
    const diff = r2(p.cgst + p.sgst + p.igst - (b.cgst + b.sgst + b.igst));
    if (Math.abs(diff) <= 1 && Math.abs(p.taxable - b.taxable) <= 1) res.matched.push({ portal: p, bill: b }); else res.mismatch.push({ portal: p, bill: b, diff });
  }
  res.missingOnPortal = bills.filter((b) => !used.has(b.id));
  res.claimable = r2(res.matched.reduce((a, m) => a + m.portal.cgst + m.portal.sgst + m.portal.igst, 0));
  res.atRisk = r2(res.missingOnPortal.reduce((a, b) => a + b.cgst + b.sgst + b.igst, 0));
  return res;
}
