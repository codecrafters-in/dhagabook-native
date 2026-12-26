import { Injectable, NotFoundException } from "@nestjs/common";
import { GST_STATES, r2, type Gstr1, type Gstr1B2bRow, type Gstr1B2cRow, type Gstr1B2clRow, type Gstr1Docs, type Gstr1NoteRow, type Gstr3b, type Gstr3bAmt, type Gstr3bItcRow, type HsnRow, type ItcReversal, type Tax3, type HsnSummary } from "@dhagabook/shared";
import { ArchiveService } from "../archive/archive.service";
import { Db } from "../db/db.service";

interface DocRow { id: string; kind: string; number: string; date: string; status: string; total: number; subtotal: number; cgst: number; sgst: number; igst: number; place: string | null; against: string | null; party: string; gstin: string; state: string | null; supply_type: string; reverse_charge: boolean; note_type: string }
interface LineRow { doc_id: string; kind: string; hsn: string; name: string; unit: string; ucode: string; qty: number; taxable: number; tax: number; cess: number; tax_pct: number; inter: boolean; tax_kind: string }

const due0 = (month: string) => { const [y, m] = month.split("-").map(Number) as [number, number]; return new Date(Date.UTC(m === 12 ? y + 1 : y, m % 12, 11)).toISOString().slice(0, 10); };
/** The portal's unit quantity codes (UQC) for the units a textile shop uses; anything else is OTH. */
export const uqc = (name: string, code = ""): string => {
  const n = name.trim().toLowerCase(), c = code.trim().toUpperCase();
  const map: Record<string, string> = { meter: "MTR", metre: "MTR", mtr: "MTR", m: "MTR", piece: "PCS", pieces: "PCS", pcs: "PCS", pc: "PCS", kg: "KGS", kgs: "KGS", kilogram: "KGS", gram: "GMS", gm: "GMS", set: "SET", sets: "SET", number: "NOS", nos: "NOS", dozen: "DOZ", box: "BOX", pair: "PRS", pairs: "PRS", litre: "LTR", liter: "LTR", bag: "BAG", roll: "ROL", bundle: "BDL", yard: "YDS", yards: "YDS", saree: "PCS", sarees: "PCS", thaan: "PCS" };
  return map[n] ?? (/^[A-Z]{2,3}$/.test(c) && Object.values(map).includes(c) ? c : "OTH");
};
/** The 2-digit state code a document is supplied to: its own place of supply first, then the customer's state, then the state in their GSTIN. */
const posCode = (d: { place: string | null; state: string | null; gstin: string }): string => String((d.place && /^\d\d/.test(d.place) ? d.place : d.state || (d.gstin ? d.gstin.slice(0, 2) : "")) || "").slice(0, 2);
/** Place of supply for reports. A bill with no place at all is a counter sale in the seller's own state (the rule when the buyer's location is not known), so it is shown as that state, never as "Not set". */
const place = (d: { place: string | null; state: string | null; gstin: string }, seller = "") => { const c = posCode(d) || seller; return c ? (GST_STATES[c] ? `${c}-${GST_STATES[c]}` : c) : "Not set"; };
/** Inter-state sale to an unregistered buyer above Rs 2.5 lakh: reported one invoice at a time (B2CL), not rolled into the small-supply table. */
export const B2CL_LIMIT = 250_000;
export const isB2cl = (d: { kind: string; gstin: string; total: number; place: string | null; state: string | null }, seller: string): boolean => d.kind === "invoice" && !d.gstin && !!seller && total2(d) > B2CL_LIMIT && !!posCode(d) && posCode(d) !== seller;
const total2 = (d: { total: number }) => d.total;
/** Documents issued: one row per number series; from/to are the lowest and highest number used, whatever the dates. */
export function issuedRows(label: string, docs: { number: string; status: string }[]): Gstr1Docs[] {
  const m = new Map<string, { n: number; num: string; cancelled: boolean }[]>();
  for (const d of docs) { const x = /^(.*?)(\d+)$/.exec(d.number), k = x ? x[1]! : d.number; m.set(k, [...(m.get(k) ?? []), { n: x ? Number(x[2]) : 0, num: d.number, cancelled: d.status === "cancelled" }]); }
  return [...m].sort((a, b) => a[0].localeCompare(b[0])).map(([series, a]) => {
    const lo = a.reduce((x, y) => (y.n < x.n ? y : x)), hi = a.reduce((x, y) => (y.n > x.n ? y : x));
    return { type: label, series, from: lo.num, to: hi.num, total: a.length, cancelled: a.filter((x) => x.cancelled).length };
  });
}

/** Read-only GST views over confirmed GST-book documents. The CH book is never read here. */
/** Tax credit on a purchase belongs to the later of the bill date and the day it was entered (as the portal treats it); sales stay in the month of the invoice. */
const ITC_DATE = "(CASE WHEN d.kind IN ('bill', 'debit_note') THEN greatest(d.doc_date, (d.created_at AT TIME ZONE 'Asia/Kolkata')::date) ELSE d.doc_date END)";
@Injectable()
export class ReportsGstService {
  constructor(private readonly db: Db, private readonly archive: ArchiveService) {}

  private docs(month: string, kinds: string[]) {
    return this.db.q<DocRow>(`SELECT d.id, d.kind, d.number, to_char(d.doc_date, 'YYYY-MM-DD') AS date, d.status, d.total::float8 AS total, d.subtotal::float8 AS subtotal, d.cgst::float8 AS cgst, d.sgst::float8 AS sgst, d.igst::float8 AS igst,
        d.place_of_supply AS place, a.number AS against, p.name AS party, p.gstin, p.state_code AS state, d.supply_type, d.reverse_charge, d.note_type
      FROM sales_docs d JOIN parties p ON p.id = d.party_id LEFT JOIN sales_docs a ON a.id = d.parent_id
      WHERE d.book = 'gst' AND d.kind = ANY($2) AND ${ITC_DATE} >= ($1 || '-01')::date AND ${ITC_DATE} < (($1 || '-01')::date + interval '1 month') ORDER BY d.doc_date, d.number`, [month, kinds]);
  }
  private lines(month: string, kinds: string[]) {
    return this.db.q<LineRow>(`SELECT l.doc_id, d.kind, coalesce(pr.hsn, '') AS hsn, coalesce(pr.name, '') AS name, coalesce(u.name, '') AS unit, coalesce(u.code, '') AS ucode, l.qty::float8 AS qty, l.taxable::float8 AS taxable, l.tax::float8 AS tax, l.cess::float8 AS cess, l.tax_pct::float8 AS tax_pct, (d.igst <> 0) AS inter, pr.tax_kind
      FROM sales_lines l JOIN sales_docs d ON d.id = l.doc_id JOIN product_variants v ON v.id = l.variant_id JOIN products pr ON pr.id = v.product_id LEFT JOIN units u ON u.id = pr.unit_id
      WHERE d.book = 'gst' AND d.status <> 'cancelled' AND d.status <> 'draft' AND d.kind = ANY($2) AND d.doc_date >= ($1 || '-01')::date AND d.doc_date < (($1 || '-01')::date + interval '1 month')`, [month, kinds]);
  }
  private split(l: { tax: number; inter: boolean }) { return l.inter ? { igst: l.tax, cgst: 0, sgst: 0 } : { igst: 0, cgst: r2(l.tax / 2), sgst: r2(l.tax - r2(l.tax / 2)) }; }
  private hsnRows(lines: LineRow[]): HsnRow[] {
    const m = new Map<string, HsnRow>();
    for (const l of lines) {
      const sg = l.kind === "credit_note" ? -1 : 1; // a credit note takes its goods and tax back out of the summary
      const q = uqc(l.unit, l.ucode), k = `${l.hsn}|${l.tax_pct}|${q}`; const s = this.split(l);
      const r = m.get(k) ?? { hsn: l.hsn, description: l.name, uqc: q, qty: 0, taxable: 0, rate: l.tax_pct, igst: 0, cgst: 0, sgst: 0, cess: 0 };
      r.qty = r2(r.qty + sg * l.qty); r.taxable = r2(r.taxable + sg * l.taxable); r.igst = r2(r.igst + sg * s.igst); r.cgst = r2(r.cgst + sg * s.cgst); r.sgst = r2(r.sgst + sg * s.sgst); r.cess = r2(r.cess + sg * l.cess); m.set(k, r);
    }
    return [...m.values()].filter((r) => r.qty !== 0 || r.taxable !== 0 || r.igst !== 0 || r.cgst !== 0 || r.sgst !== 0 || r.cess !== 0).sort((a, b) => a.hsn.localeCompare(b.hsn) || a.rate - b.rate || a.uqc.localeCompare(b.uqc));
  }

  private async sellerState(): Promise<string> {
    const c = await this.db.one<{ gstin: string }>("SELECT gstin FROM team_company");
    return c?.gstin ? c.gstin.slice(0, 2) : "";
  }

  async gstr1(month: string): Promise<Gstr1> {
    const seller = await this.sellerState();
    const all = (await this.docs(month, ["invoice", "credit_note"])).sort((a, b) => a.date.localeCompare(b.date) || a.number.localeCompare(b.number));
    const live = all.filter((d) => d.status !== "cancelled" && d.status !== "draft");
    const inv = live.filter((d) => d.kind === "invoice"), notes = live.filter((d) => d.kind === "credit_note");
    const lines = await this.lines(month, ["invoice"]);
    const hsnLines = await this.lines(month, ["invoice", "credit_note"]);
    const b2cl = inv.filter((d) => isB2cl(d, seller));
    const b2clIds = new Set(b2cl.map((d) => d.id));

    const b2bMap = new Map<string, Gstr1B2bRow>();
    for (const d of inv.filter((x) => x.gstin)) {
      const r = b2bMap.get(d.gstin) ?? { gstin: d.gstin, name: d.party, invoices: 0, taxable: 0, igst: 0, cgst: 0, sgst: 0 };
      r.invoices++; r.taxable = r2(r.taxable + d.subtotal); r.igst = r2(r.igst + d.igst); r.cgst = r2(r.cgst + d.cgst); r.sgst = r2(r.sgst + d.sgst); b2bMap.set(d.gstin, r);
    }
    const noGstin = new Set(inv.filter((x) => !x.gstin && !b2clIds.has(x.id)).map((x) => x.id));
    const placeOf = new Map(inv.map((d) => [d.id, place(d, seller)]));
    const b2cMap = new Map<string, Gstr1B2cRow>(), seen = new Set<string>(), b2cDocs = new Set<string>();
    for (const l of lines.filter((x) => noGstin.has(x.doc_id))) {
      b2cDocs.add(l.doc_id); const pl = placeOf.get(l.doc_id)!, k = `${pl}|${l.tax_pct}|${l.inter ? "inter" : "intra"}`, s = this.split(l);
      const r = b2cMap.get(k) ?? { place: pl, head: l.inter ? "inter" as const : "intra" as const, rate: l.tax_pct, invoices: 0, taxable: 0, igst: 0, cgst: 0, sgst: 0 };
      if (!seen.has(`${k}|${l.doc_id}`)) { r.invoices++; seen.add(`${k}|${l.doc_id}`); }
      r.taxable = r2(r.taxable + l.taxable); r.igst = r2(r.igst + s.igst); r.cgst = r2(r.cgst + s.cgst); r.sgst = r2(r.sgst + s.sgst); b2cMap.set(k, r);
    }

    const issues: Gstr1["issues"] = [];
    const noHsn = new Map<string, string[]>();
    for (const l of lines.filter((x) => !x.hsn)) { const num = inv.find((d) => d.id === l.doc_id)!.number; noHsn.set(num, [...(noHsn.get(num) ?? []), l.name]); }
    for (const [num, names] of noHsn) issues.push({ ref: num, title: `${num} has no HSN code on ${names.length === 1 ? "one item" : names.length + " items"}`, hint: `Add an HSN code to ${[...new Set(names)].slice(0, 3).join(", ")}` });
    // The tax head must fit the place of supply: another state is IGST, the seller's own state is CGST + SGST.
    if (seller) for (const d of live) {
      const pc = posCode(d), tax = d.cgst + d.sgst + d.igst;
      if (!pc || tax === 0) continue;
      const kind = d.kind === "credit_note" ? "Credit note" : "Invoice";
      if (pc !== seller && d.igst === 0) issues.push({ ref: d.number, href: d.kind === "invoice" ? "/app/invoices" : "/app/credit-notes", title: `${kind} ${d.number} is for ${place(d, seller)} but charges CGST and SGST`, hint: "Another state must be charged IGST. Cancel it and make it again, with the place of supply set." });
      else if (pc === seller && d.igst !== 0) issues.push({ ref: d.number, href: d.kind === "invoice" ? "/app/invoices" : "/app/credit-notes", title: `${kind} ${d.number} is for your own state but charges IGST`, hint: "Your own state must be charged CGST and SGST. Cancel it and make it again." });
    }

    const creditNotes: Gstr1NoteRow[] = notes.map((d) => ({ number: d.number, date: d.date, party: d.party, gstin: d.gstin, against: d.against ?? "", taxable: d.subtotal, igst: d.igst, cgst: d.cgst, sgst: d.sgst, total: d.total }));
    const sum = (k: "subtotal" | "igst" | "cgst" | "sgst") => r2(inv.reduce((s, d) => s + d[k], 0));
    const docOf = (kind: string, label: string) => issuedRows(label, all.filter((d) => d.kind === kind && d.status !== "draft"));
    return {
      month, due: due0(month), taxable: sum("subtotal"), tax: r2(sum("igst") + sum("cgst") + sum("sgst")), igst: sum("igst"), cgst: sum("cgst"), sgst: sum("sgst"), invoiceCount: inv.length, b2cInvoices: b2cDocs.size, issues,
      b2b: [...b2bMap.values()].sort((a, b) => b.taxable - a.taxable),
      b2cl: b2cl.map((d): Gstr1B2clRow => ({ number: d.number, date: d.date, party: d.party, place: place(d, seller), taxable: d.subtotal, igst: d.igst, total: d.total })),
      b2c: [...b2cMap.values()].sort((a, b) => a.place.localeCompare(b.place) || a.rate - b.rate || a.head.localeCompare(b.head)),
      advances: await this.db.q<{ number: string; date: string; party: string; amount: number }>(`SELECT p.number, to_char(p.pay_date, 'YYYY-MM-DD') AS date, pa.name AS party, (p.amount - coalesce((SELECT sum(a.amount) FROM payment_allocations a WHERE a.payment_id = p.id), 0))::float8 AS amount
        FROM payments p JOIN parties pa ON pa.id = p.party_id WHERE p.kind = 'receipt' AND p.status = 'confirmed' AND p.book = 'gst' AND p.pay_date >= ($1 || '-01')::date AND p.pay_date < (($1 || '-01')::date + interval '1 month') AND p.amount > coalesce((SELECT sum(a.amount) FROM payment_allocations a WHERE a.payment_id = p.id), 0) ORDER BY p.pay_date`, [month]),
      creditNotes, hsn: this.hsnRows(hsnLines), documents: [...docOf("invoice", "Invoices for outward supply"), ...docOf("credit_note", "Credit notes")],
      invoices: inv.map((d) => ({ number: d.number, date: d.date, party: d.party, gstin: d.gstin, place: place(d, seller), taxable: d.subtotal, igst: d.igst, cgst: d.cgst, sgst: d.sgst, total: d.total })),
    };
  }

  async hsn(month: string): Promise<HsnSummary> {
    const rows = this.hsnRows(await this.lines(month, ["invoice", "credit_note"]));
    const t = (k: "qty" | "taxable" | "igst" | "cgst" | "sgst") => r2(rows.reduce((s, r) => s + r[k], 0));
    return { month, rows, totals: { qty: t("qty"), taxable: t("taxable"), igst: t("igst"), cgst: t("cgst"), sgst: t("sgst") } };
  }

  /** ITC reversed in a month (entered by hand: rule 42/43 and section 17(5), or other). */
  async reversals(month: string): Promise<ItcReversal[]> {
    return this.db.q<ItcReversal>(`SELECT id, to_char(rev_date, 'YYYY-MM-DD') AS "revDate", rule, reason, igst::float8, cgst::float8, sgst::float8 FROM itc_reversals WHERE to_char(rev_date, 'YYYY-MM') = $1 ORDER BY rev_date, created_at`, [month]);
  }
  async addReversal(teamId: string, b: { revDate: string; rule: ItcReversal["rule"]; reason: string; igst: number; cgst: number; sgst: number }): Promise<{ id: string }> {
    const r = await this.db.one<{ id: string }>("INSERT INTO itc_reversals (team_id, rev_date, rule, reason, igst, cgst, sgst) VALUES ($1, $2::date, $3, $4, $5, $6, $7) RETURNING id", [teamId, b.revDate, b.rule, b.reason, b.igst, b.cgst, b.sgst]);
    return { id: r!.id };
  }
  async deleteReversal(id: string): Promise<void> {
    const r = await this.db.one<{ n: number; reason: string; date: string }>("SELECT (igst + cgst + sgst)::float8 AS n, reason, to_char(rev_date, 'DD/MM/YYYY') AS date FROM itc_reversals WHERE id = $1", [id]);
    if (!r) throw new NotFoundException("That reversal is already gone");
    await this.archive.keep("itc_reversal", "itc_reversals", id, "reports", `Rs ${r.n.toLocaleString("en-IN")}`, [r.date, r.reason].filter(Boolean).join(", "));
    await this.db.q("DELETE FROM itc_reversals WHERE id = $1", [id]);
  }

  async gstr3b(month: string): Promise<Gstr3b> {
    const live = (await this.docs(month, ["invoice", "credit_note", "bill", "debit_note"])).filter((x) => x.status !== "cancelled" && x.status !== "draft");
    const net = (plus: string, minus: string, pick = (_d: DocRow) => true): Gstr3bAmt => {
      const d = live.filter((x) => (x.kind === plus || x.kind === minus) && pick(x));
      const f = (k: "subtotal" | "igst" | "cgst" | "sgst") => r2(d.reduce((s, x) => s + (x.kind === plus ? x[k] : -x[k]), 0));
      return { taxable: f("subtotal"), igst: f("igst"), cgst: f("cgst"), sgst: f("sgst") };
    };
    // Input credit needs a supplier with a GSTIN: an unregistered vendor cannot charge GST, so tax on their bills is not claimable.
    const outward = net("invoice", "credit_note"), itc = net("bill", "debit_note", (d) => !!d.gstin && !d.reverse_charge), blocked = net("bill", "debit_note", (d) => !d.gstin && !d.reverse_charge), rcm = net("bill", "debit_note", (d) => d.reverse_charge);
    // 4B: credit reversed this month. It leaves the credit that can be used, is shown in 4B, and is paid in cash (6.1).
    const revs = await this.reversals(month);
    const sumRev = (rules: ItcReversal["rule"][]): Tax3 => ({ igst: r2(revs.filter((x) => rules.includes(x.rule)).reduce((s, x) => s + x.igst, 0)), cgst: r2(revs.filter((x) => rules.includes(x.rule)).reduce((s, x) => s + x.cgst, 0)), sgst: r2(revs.filter((x) => rules.includes(x.rule)).reduce((s, x) => s + x.sgst, 0)) });
    const rev175 = sumRev(["17_5", "42", "43"]), revOther = sumRev(["other"]), revAll = sumRev(["17_5", "42", "43", "other"]);
    const itcBlocked = { igst: blocked.igst, cgst: blocked.cgst, sgst: blocked.sgst, bills: live.filter((x) => x.kind === "bill" && !x.gstin && x.igst + x.cgst + x.sgst > 0).length, numbers: live.filter((x) => x.kind === "bill" && !x.gstin && x.igst + x.cgst + x.sgst > 0).map((x) => x.number) };
    const zero: Gstr3bAmt = { taxable: 0, igst: 0, cgst: 0, sgst: 0 };
    // 3.1(c): lines taxed at 0% are the nil-rated / exempt supplies; (a) is everything else.
    const zeroLines = (await this.lines(month, ["invoice", "credit_note"])).filter((l) => l.tax_pct === 0), signed = (ls: LineRow[]) => r2(ls.reduce((s, l) => s + (l.kind === "invoice" ? l.taxable : -l.taxable), 0));
    const nonGst = signed(zeroLines.filter((l) => l.tax_kind === "non_gst")), nil = signed(zeroLines.filter((l) => l.tax_kind !== "non_gst"));
    const a: Gstr3bAmt = { ...outward, taxable: r2(outward.taxable - nil - nonGst) };
    // 3.2: sales to unregistered buyers in another state (the invoice carries IGST), by place of supply
    const inter = new Map<string, { place: string; code: string; taxable: number; igst: number }>();
    for (const d of live.filter((x) => (x.kind === "invoice" || x.kind === "credit_note") && !x.gstin && x.igst !== 0)) {
      const sg = d.kind === "invoice" ? 1 : -1, code = String((d.place && /^\d\d/.test(d.place) ? d.place : d.state ?? "")).slice(0, 2), r = inter.get(code) ?? { place: place(d), code, taxable: 0, igst: 0 };
      r.taxable = r2(r.taxable + sg * d.subtotal); r.igst = r2(r.igst + sg * d.igst); inter.set(code, r);
    }
    const row = (ref: string, label: string, t: Tax3 = { igst: 0, cgst: 0, sgst: 0 }): Gstr3bItcRow => ({ ref, label, igst: t.igst, cgst: t.cgst, sgst: t.sgst });
    const none = { igst: 0, cgst: 0, sgst: 0 };
    // 6.1: pay each head with input credit in the order the law allows, the rest in cash
    const due = { igst: Math.max(outward.igst, 0), cgst: Math.max(outward.cgst, 0), sgst: Math.max(outward.sgst, 0) };
    const cr = { igst: Math.max(itc.igst - revAll.igst, 0), cgst: Math.max(itc.cgst - revAll.cgst, 0), sgst: Math.max(itc.sgst - revAll.sgst, 0) }, used = { ...none };
    const take = (head: keyof Tax3, from: (keyof Tax3)[]) => { for (const c of from) { const u = Math.min(due[head], cr[c]); due[head] = r2(due[head] - u); cr[c] = r2(cr[c] - u); used[c] = r2(used[c] + u); } };
    take("igst", ["igst", "cgst", "sgst"]); take("cgst", ["cgst", "igst"]); take("sgst", ["sgst", "igst"]);
    // Tax on reverse-charge purchases is paid in cash (3.1(d)) and earns the same amount as input credit (4A(3)).
    const cash = { igst: r2(due.igst + Math.max(rcm.igst, 0) + revAll.igst), cgst: r2(due.cgst + Math.max(rcm.cgst, 0) + revAll.cgst), sgst: r2(due.sgst + Math.max(rcm.sgst, 0) + revAll.sgst) };
    const payable = { ...cash, total: r2(cash.igst + cash.cgst + cash.sgst) };
    const itcAll = { igst: r2(itc.igst + rcm.igst - revAll.igst), cgst: r2(itc.cgst + rcm.cgst - revAll.cgst), sgst: r2(itc.sgst + rcm.sgst - revAll.sgst) };
    return {
      month, due: due0(month).slice(0, 8) + "20", outward, itc, itcBlocked, payable, reversals: revs,
      s31: { a, b: zero, c: { ...zero, taxable: nil }, d: { ...rcm }, e: { ...zero, taxable: nonGst } },
      s32: [...inter.values()].filter((r) => r.taxable !== 0 || r.igst !== 0).sort((x, y) => x.code.localeCompare(y.code)),
      s4: {
        available: [row("4A(1)", "Import of goods"), row("4A(2)", "Import of services"), row("4A(3)", "Inward supplies liable to reverse charge", rcm), row("4A(4)", "Inward supplies from ISD"), row("4A(5)", "All other ITC", itc)],
        reversed: [row("4B(1)", "As per rules 38, 42 and 43 of the CGST Rules and section 17(5)", rev175), row("4B(2)", "Others", revOther)],
        net: row("4C", "Net ITC available (A - B)", itcAll),
        ineligible: [row("4D(1)", "As per section 16(4) ITC restriction"), row("4D(2)", "Others (supplier has no GSTIN)", itcBlocked)],
      },
      s5: [{ label: "From a supplier under composition scheme, exempt and nil rated supply", inter: 0, intra: 0 }, { label: "Non-GST supply", inter: 0, intra: 0 }],
      s61: { liability: { igst: Math.max(outward.igst, 0), cgst: Math.max(outward.cgst, 0), sgst: Math.max(outward.sgst, 0) }, itcUsed: used, cash, carry: { igst: cr.igst, cgst: cr.cgst, sgst: cr.sgst } },
    };
  }

  /** GSTR-3B in the portal's offline-upload shape. Tax payment (6.1) is made on the portal, so it is not part of the file. */
  async gstr3bJson(month: string, gstin: string) {
    const g = await this.gstr3b(month), n = (x: number) => r2(x);
    const t = (x: Tax3) => ({ iamt: n(x.igst), camt: n(x.cgst), samt: n(x.sgst), csamt: 0 });
    const ty = ["IMPG", "IMPS", "ISRC", "ISD", "OTH"];
    return {
      gstin, ret_period: month.slice(5) + month.slice(0, 4),
      sup_details: {
        osup_det: { txval: g.s31.a.taxable, ...t(g.s31.a) },
        osup_zero: { txval: g.s31.b.taxable, iamt: 0, csamt: 0 },
        osup_nil_exmp: { txval: g.s31.c.taxable },
        isup_rev: { txval: g.s31.d.taxable, ...t(g.s31.d) },
        osup_nongst: { txval: g.s31.e.taxable },
      },
      inter_sup: { unreg_details: g.s32.map((r) => ({ pos: r.code, txval: r.taxable, iamt: r.igst })), comp_details: [], uin_details: [] },
      itc_elg: {
        itc_avl: g.s4.available.map((r, i) => ({ ty: ty[i], ...t(r) })),
        itc_rev: g.s4.reversed.map((r, i) => ({ ty: i === 0 ? "RUL" : "OTH", ...t(r) })),
        itc_net: t(g.s4.net),
        itc_inelg: g.s4.ineligible.map((r, i) => ({ ty: i === 0 ? "RUL" : "OTH", ...t(r) })),
      },
      inward_sup: { isup_details: [{ ty: "GST", inter: 0, intra: 0 }, { ty: "NONGST", inter: 0, intra: 0 }] },
      intr_ltfee: { intr_details: { iamt: 0, camt: 0, samt: 0, csamt: 0 } },
    };
  }

  /**
   * GSTN offline-tool shaped JSON (b2b, b2cs, cdnr, hsn, doc_issue). Needs the company GSTIN, which the caller passes.
   * Every invoice and note carries one item per tax rate (the portal wants `rt` on each), place of supply is a 2-digit state code, and
   * credit notes to unregistered buyers are netted out of b2cs, the way the portal does for small supplies.
   */
  async gstr1Json(month: string, gstin: string) {
    const g = await this.gstr1(month);
    const seller = gstin.slice(0, 2);
    const live = (await this.docs(month, ["invoice", "credit_note"])).filter((d) => d.status !== "cancelled" && d.status !== "draft").sort((a, b) => a.date.localeCompare(b.date) || a.number.localeCompare(b.number));
    const lines = await this.lines(month, ["invoice", "credit_note"]);
    const dmy = (d: string) => d.split("-").reverse().join("-");
    const isExport = (d: DocRow) => d.supply_type === "export_with_tax" || d.supply_type === "export_without_tax";
    const pos = (d: DocRow) => posCode(d) || seller;
    const byRate = (docId: string) => {
      const m = new Map<number, { txval: number; iamt: number; camt: number; samt: number; csamt: number }>();
      for (const l of lines.filter((x) => x.doc_id === docId && x.tax_pct > 0)) {   // 0% lines are reported in the nil table, not by rate
        const sp = this.split(l), r = m.get(l.tax_pct) ?? { txval: 0, iamt: 0, camt: 0, samt: 0, csamt: 0 };
        r.txval = r2(r.txval + l.taxable); r.iamt = r2(r.iamt + sp.igst); r.camt = r2(r.camt + sp.cgst); r.samt = r2(r.samt + sp.sgst); r.csamt = r2(r.csamt + l.cess); m.set(l.tax_pct, r);
      }
      return [...m].sort((a, b) => a[0] - b[0]).map(([rt, v], n) => ({ num: n + 1, itm_det: { ...v, rt } }));
    };
    // Table 8: nil rated, exempt and non-GST supplies, by inter/intra state and registered/unregistered buyer.
    const docById = new Map(live.map((d) => [d.id, d] as const)), nilM = new Map<string, { sply_ty: string; expt_amt: number; nil_amt: number; ngsup_amt: number }>();
    for (const l of lines.filter((x) => x.tax_pct === 0)) {
      const d = docById.get(l.doc_id); if (!d || isExport(d)) continue;
      const ty = `${pos(d) !== seller ? "INTR" : "INTRA"}${d.gstin ? "B2B" : "B2C"}`, sg = l.kind === "invoice" ? 1 : -1, row = nilM.get(ty) ?? { sply_ty: ty, expt_amt: 0, nil_amt: 0, ngsup_amt: 0 };
      const key = l.tax_kind === "exempt" ? "expt_amt" : l.tax_kind === "non_gst" ? "ngsup_amt" : "nil_amt";
      row[key] = r2(row[key] + sg * l.taxable); nilM.set(ty, row);
    }
    const group = (rows: DocRow[]) => { const m = new Map<string, DocRow[]>(); for (const d of rows) m.set(d.gstin, [...(m.get(d.gstin) ?? []), d]); return [...m]; };
    const invTyp = (d: DocRow) => ({ sez_with_tax: "SEWP", sez_without_tax: "SEWOP", deemed_export: "DE" } as Record<string, string>)[d.supply_type] ?? "R";
    const exports = live.filter((d) => d.kind === "invoice" && isExport(d));
    const inv = live.filter((d) => d.kind === "invoice" && !isExport(d) && d.note_type !== "debit"), notes = live.filter((d) => d.kind === "credit_note"), debits = live.filter((d) => d.kind === "invoice" && d.note_type === "debit");
    const b2clDocs = inv.filter((d) => isB2cl(d, seller)), b2clIds = new Set(b2clDocs.map((d) => d.id));
    // A credit note to an unregistered buyer on a B2CL invoice is reported on its own (cdnur); the others reduce b2cs.
    const noteOfB2cl = (d: DocRow) => !d.gstin && !!d.against && b2clDocs.some((x) => x.number === d.against);

    // b2cs: unregistered sales by place of supply, rate and tax head (IGST or CGST+SGST, never both in one row), less unregistered credit notes.
    const cs = new Map<string, { sply_ty: string; pos: string; typ: string; rt: number; txval: number; iamt: number; camt: number; samt: number; csamt: number }>();
    for (const d of [...inv, ...debits, ...notes].filter((x) => !x.gstin && !b2clIds.has(x.id) && !noteOfB2cl(x))) {
      const sign = d.kind === "invoice" ? 1 : -1, pc = pos(d), inter = d.igst !== 0;
      for (const it of byRate(d.id)) {
        const k = `${pc}|${it.itm_det.rt}|${inter ? "inter" : "intra"}`, r = cs.get(k) ?? { sply_ty: inter ? "INTER" : "INTRA", pos: pc, typ: "OE", rt: it.itm_det.rt, txval: 0, iamt: 0, camt: 0, samt: 0, csamt: 0 };
        r.txval = r2(r.txval + sign * it.itm_det.txval); r.iamt = r2(r.iamt + sign * it.itm_det.iamt); r.camt = r2(r.camt + sign * it.itm_det.camt); r.samt = r2(r.samt + sign * it.itm_det.samt); r.csamt = r2(r.csamt + sign * it.itm_det.csamt); cs.set(k, r);
      }
    }
    const issued = (kind: string, doc_num: number) => { const rows = g.documents.filter((x) => x.type === (kind === "invoice" ? "Invoices for outward supply" : "Credit notes") && x.total > 0); return rows.length ? { doc_num, docs: rows.map((a, i) => ({ num: i + 1, from: a.from, to: a.to, totnum: a.total, cancel: a.cancelled, net_issue: a.total - a.cancelled })) } : null; };
    return {
      gstin, fp: month.slice(5) + month.slice(0, 4), gt: 0, cur_gt: 0, version: "GST3.1.6", hash: "hash",
      b2b: group(inv.filter((d) => d.gstin && byRate(d.id).length)).map(([ctin, list]) => ({ ctin, inv: list.map((d) => ({ inum: d.number, idt: dmy(d.date), val: d.total, pos: pos(d), rchrg: "N", inv_typ: invTyp(d), itms: byRate(d.id) })) })),
      exp: [["WPAY", "export_with_tax"], ["WOPAY", "export_without_tax"]].map(([exp_typ, ty]) => ({ exp_typ, inv: exports.filter((d) => d.supply_type === ty).map((d) => ({ inum: d.number, idt: dmy(d.date), val: d.total, itms: byRate(d.id).map((i) => ({ txval: i.itm_det.txval, rt: i.itm_det.rt, iamt: i.itm_det.iamt, csamt: 0 })) })) })).filter((x) => x.inv.length),
      b2cl: [...new Set(b2clDocs.map((d) => pos(d)))].sort().map((pc) => ({ pos: pc, inv: b2clDocs.filter((d) => pos(d) === pc).map((d) => ({ inum: d.number, idt: dmy(d.date), val: d.total, itms: byRate(d.id).map((i) => ({ num: i.num, itm_det: { rt: i.itm_det.rt, txval: i.itm_det.txval, iamt: i.itm_det.iamt, csamt: 0 } })) })) })),
      cdnur: notes.filter(noteOfB2cl).map((d) => ({ typ: "B2CL", ntty: "C", nt_num: d.number, nt_dt: dmy(d.date), val: d.total, pos: pos(d), itms: byRate(d.id).map((i) => ({ num: i.num, itm_det: { rt: i.itm_det.rt, txval: i.itm_det.txval, iamt: i.itm_det.iamt, csamt: 0 } })) })),
      b2cs: [...cs.values()].filter((r) => r.txval !== 0).sort((a, b) => a.pos.localeCompare(b.pos) || a.rt - b.rt),
      cdnr: group([...notes, ...debits].filter((d) => d.gstin && byRate(d.id).length)).map(([ctin, list]) => ({ ctin, nt: list.map((d) => ({ ntty: d.kind === "invoice" ? "D" : "C", nt_num: d.number, nt_dt: dmy(d.date), val: d.total, pos: pos(d), rchrg: "N", inv_typ: "R", itms: byRate(d.id) })) })),
      nil: { inv: [...nilM.values()].filter((x) => x.expt_amt || x.nil_amt || x.ngsup_amt).sort((a, b) => a.sply_ty.localeCompare(b.sply_ty)) },
      hsn: { data: g.hsn.map((h, i) => ({ num: i + 1, hsn_sc: h.hsn, desc: h.description, uqc: h.uqc, qty: h.qty, txval: h.taxable, rt: h.rate, iamt: h.igst, camt: h.cgst, samt: h.sgst, csamt: h.cess })) },
      doc_issue: { doc_det: [issued("invoice", 1), issued("credit_note", 5)].filter(Boolean) },
    };
  }
}
