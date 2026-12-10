import { Injectable } from "@nestjs/common";
import { GST_STATES, r2, type Gstr1, type Gstr1B2bRow, type Gstr1B2cRow, type Gstr1NoteRow, type Gstr3b, type Gstr3bAmt, type Gstr3bItcRow, type HsnRow, type Tax3, type HsnSummary } from "@dhagabook/shared";
import { Db } from "../db/db.service";

interface DocRow { id: string; kind: string; number: string; date: string; status: string; total: number; subtotal: number; cgst: number; sgst: number; igst: number; place: string | null; against: string | null; party: string; gstin: string; state: string | null }
interface LineRow { doc_id: string; kind: string; hsn: string; name: string; unit: string; ucode: string; qty: number; taxable: number; tax: number; tax_pct: number; inter: boolean }

const due0 = (month: string) => { const [y, m] = month.split("-").map(Number) as [number, number]; return new Date(Date.UTC(m === 12 ? y + 1 : y, m % 12, 11)).toISOString().slice(0, 10); };
/** The portal's unit quantity codes (UQC) for the units a textile shop uses; anything else is OTH. */
export const uqc = (name: string, code = ""): string => {
  const n = name.trim().toLowerCase(), c = code.trim().toUpperCase();
  const map: Record<string, string> = { meter: "MTR", metre: "MTR", mtr: "MTR", m: "MTR", piece: "PCS", pieces: "PCS", pcs: "PCS", pc: "PCS", kg: "KGS", kgs: "KGS", kilogram: "KGS", gram: "GMS", gm: "GMS", set: "SET", sets: "SET", number: "NOS", nos: "NOS", dozen: "DOZ", box: "BOX", pair: "PRS", pairs: "PRS", litre: "LTR", liter: "LTR", bag: "BAG", roll: "ROL", bundle: "BDL", yard: "YDS", yards: "YDS", saree: "PCS", sarees: "PCS", thaan: "PCS" };
  return map[n] ?? (/^[A-Z]{2,3}$/.test(c) && Object.values(map).includes(c) ? c : "OTH");
};
const place = (d: { place: string | null; state: string | null; gstin: string }) => { const c = d.place || d.state || (d.gstin ? d.gstin.slice(0, 2) : ""); return c ? (GST_STATES[c] ? `${c}-${GST_STATES[c]}` : c) : "Not set"; };

/** Read-only GST views over confirmed GST-book documents. The CH book is never read here. */
@Injectable()
export class ReportsGstService {
  constructor(private readonly db: Db) {}

  private docs(month: string, kinds: string[]) {
    return this.db.q<DocRow>(`SELECT d.id, d.kind, d.number, to_char(d.doc_date, 'YYYY-MM-DD') AS date, d.status, d.total::float8 AS total, d.subtotal::float8 AS subtotal, d.cgst::float8 AS cgst, d.sgst::float8 AS sgst, d.igst::float8 AS igst,
        d.place_of_supply AS place, a.number AS against, p.name AS party, p.gstin, p.state_code AS state
      FROM sales_docs d JOIN parties p ON p.id = d.party_id LEFT JOIN sales_docs a ON a.id = d.parent_id
      WHERE d.book = 'gst' AND d.kind = ANY($2) AND d.doc_date >= ($1 || '-01')::date AND d.doc_date < (($1 || '-01')::date + interval '1 month') ORDER BY d.doc_date, d.number`, [month, kinds]);
  }
  private lines(month: string, kinds: string[]) {
    return this.db.q<LineRow>(`SELECT l.doc_id, d.kind, coalesce(pr.hsn, '') AS hsn, coalesce(pr.name, '') AS name, coalesce(u.name, '') AS unit, coalesce(u.code, '') AS ucode, l.qty::float8 AS qty, l.taxable::float8 AS taxable, l.tax::float8 AS tax, l.tax_pct::float8 AS tax_pct, (d.igst > 0) AS inter
      FROM sales_lines l JOIN sales_docs d ON d.id = l.doc_id JOIN product_variants v ON v.id = l.variant_id JOIN products pr ON pr.id = v.product_id LEFT JOIN units u ON u.id = pr.unit_id
      WHERE d.book = 'gst' AND d.status <> 'cancelled' AND d.status <> 'draft' AND d.kind = ANY($2) AND d.doc_date >= ($1 || '-01')::date AND d.doc_date < (($1 || '-01')::date + interval '1 month')`, [month, kinds]);
  }
  private split(l: { tax: number; inter: boolean }) { return l.inter ? { igst: l.tax, cgst: 0, sgst: 0 } : { igst: 0, cgst: r2(l.tax / 2), sgst: r2(l.tax - r2(l.tax / 2)) }; }
  private hsnRows(lines: LineRow[]): HsnRow[] {
    const m = new Map<string, HsnRow>();
    for (const l of lines) {
      const q = uqc(l.unit, l.ucode), k = `${l.hsn}|${l.tax_pct}|${q}`; const s = this.split(l);
      const r = m.get(k) ?? { hsn: l.hsn, description: l.name, uqc: q, qty: 0, taxable: 0, rate: l.tax_pct, igst: 0, cgst: 0, sgst: 0 };
      r.qty += l.qty; r.taxable = r2(r.taxable + l.taxable); r.igst = r2(r.igst + s.igst); r.cgst = r2(r.cgst + s.cgst); r.sgst = r2(r.sgst + s.sgst); m.set(k, r);
    }
    return [...m.values()].sort((a, b) => a.hsn.localeCompare(b.hsn) || a.rate - b.rate || a.uqc.localeCompare(b.uqc));
  }

  async gstr1(month: string): Promise<Gstr1> {
    const all = await this.docs(month, ["invoice", "credit_note"]);
    const live = all.filter((d) => d.status !== "cancelled" && d.status !== "draft");
    const inv = live.filter((d) => d.kind === "invoice"), notes = live.filter((d) => d.kind === "credit_note");
    const lines = await this.lines(month, ["invoice"]);

    const b2bMap = new Map<string, Gstr1B2bRow>();
    for (const d of inv.filter((x) => x.gstin)) {
      const r = b2bMap.get(d.gstin) ?? { gstin: d.gstin, name: d.party, invoices: 0, taxable: 0, igst: 0, cgst: 0, sgst: 0 };
      r.invoices++; r.taxable = r2(r.taxable + d.subtotal); r.igst = r2(r.igst + d.igst); r.cgst = r2(r.cgst + d.cgst); r.sgst = r2(r.sgst + d.sgst); b2bMap.set(d.gstin, r);
    }
    const noGstin = new Set(inv.filter((x) => !x.gstin).map((x) => x.id));
    const placeOf = new Map(inv.map((d) => [d.id, place(d)]));
    const b2cMap = new Map<string, Gstr1B2cRow>(), seen = new Set<string>(), b2cDocs = new Set<string>();
    for (const l of lines.filter((x) => noGstin.has(x.doc_id))) {
      b2cDocs.add(l.doc_id); const pl = placeOf.get(l.doc_id)!, k = `${pl}|${l.tax_pct}`, s = this.split(l);
      const r = b2cMap.get(k) ?? { place: pl, rate: l.tax_pct, invoices: 0, taxable: 0, igst: 0, cgst: 0, sgst: 0 };
      if (!seen.has(`${k}|${l.doc_id}`)) { r.invoices++; seen.add(`${k}|${l.doc_id}`); }
      r.taxable = r2(r.taxable + l.taxable); r.igst = r2(r.igst + s.igst); r.cgst = r2(r.cgst + s.cgst); r.sgst = r2(r.sgst + s.sgst); b2cMap.set(k, r);
    }

    const issues: Gstr1["issues"] = [];
    const noHsn = new Map<string, string[]>();
    for (const l of lines.filter((x) => !x.hsn)) { const num = inv.find((d) => d.id === l.doc_id)!.number; noHsn.set(num, [...(noHsn.get(num) ?? []), l.name]); }
    for (const [num, names] of noHsn) issues.push({ ref: num, title: `${num} has no HSN code on ${names.length === 1 ? "one item" : names.length + " items"}`, hint: `Add an HSN code to ${[...new Set(names)].slice(0, 3).join(", ")}` });
    for (const d of inv.filter((x) => !x.gstin && x.total > 250_000)) issues.push({ ref: d.number, title: `${d.party} has no GSTIN but a bill above ₹2.5 lakh`, hint: "Add GSTIN or mark as retail" });

    const creditNotes: Gstr1NoteRow[] = notes.map((d) => ({ number: d.number, date: d.date, party: d.party, gstin: d.gstin, against: d.against ?? "", taxable: d.subtotal, igst: d.igst, cgst: d.cgst, sgst: d.sgst, total: d.total }));
    const sum = (k: "subtotal" | "igst" | "cgst" | "sgst") => r2(inv.reduce((s, d) => s + d[k], 0));
    const docOf = (kind: string, label: string) => { const a = all.filter((d) => d.kind === kind); return { type: label, from: a[0]?.number ?? "", to: a.at(-1)?.number ?? "", total: a.length, cancelled: a.filter((d) => d.status === "cancelled").length }; };
    return {
      month, due: due0(month), taxable: sum("subtotal"), tax: r2(sum("igst") + sum("cgst") + sum("sgst")), igst: sum("igst"), cgst: sum("cgst"), sgst: sum("sgst"), invoiceCount: inv.length, b2cInvoices: b2cDocs.size, issues,
      b2b: [...b2bMap.values()].sort((a, b) => b.taxable - a.taxable), b2c: [...b2cMap.values()].sort((a, b) => a.place.localeCompare(b.place) || a.rate - b.rate),
      creditNotes, hsn: this.hsnRows(lines), documents: [docOf("invoice", "Invoices for outward supply"), docOf("credit_note", "Credit notes")],
      invoices: inv.map((d) => ({ number: d.number, date: d.date, party: d.party, gstin: d.gstin, place: place(d), taxable: d.subtotal, igst: d.igst, cgst: d.cgst, sgst: d.sgst, total: d.total })),
    };
  }

  async hsn(month: string): Promise<HsnSummary> {
    const rows = this.hsnRows(await this.lines(month, ["invoice"]));
    const t = (k: "qty" | "taxable" | "igst" | "cgst" | "sgst") => r2(rows.reduce((s, r) => s + r[k], 0));
    return { month, rows, totals: { qty: t("qty"), taxable: t("taxable"), igst: t("igst"), cgst: t("cgst"), sgst: t("sgst") } };
  }

  async gstr3b(month: string): Promise<Gstr3b> {
    const live = (await this.docs(month, ["invoice", "credit_note", "bill", "debit_note"])).filter((x) => x.status !== "cancelled" && x.status !== "draft");
    const net = (plus: string, minus: string, pick = (_d: DocRow) => true): Gstr3bAmt => {
      const d = live.filter((x) => (x.kind === plus || x.kind === minus) && pick(x));
      const f = (k: "subtotal" | "igst" | "cgst" | "sgst") => r2(d.reduce((s, x) => s + (x.kind === plus ? x[k] : -x[k]), 0));
      return { taxable: f("subtotal"), igst: f("igst"), cgst: f("cgst"), sgst: f("sgst") };
    };
    const outward = net("invoice", "credit_note"), itc = net("bill", "debit_note");
    const zero: Gstr3bAmt = { taxable: 0, igst: 0, cgst: 0, sgst: 0 };
    // 3.1(c): lines taxed at 0% are the nil-rated / exempt supplies; (a) is everything else.
    const nil = r2((await this.lines(month, ["invoice", "credit_note"])).filter((l) => l.tax_pct === 0).reduce((s, l) => s + (l.kind === "invoice" ? l.taxable : -l.taxable), 0));
    const a: Gstr3bAmt = { ...outward, taxable: r2(outward.taxable - nil) };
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
    const cr = { igst: Math.max(itc.igst, 0), cgst: Math.max(itc.cgst, 0), sgst: Math.max(itc.sgst, 0) }, used = { ...none };
    const take = (head: keyof Tax3, from: (keyof Tax3)[]) => { for (const c of from) { const u = Math.min(due[head], cr[c]); due[head] = r2(due[head] - u); cr[c] = r2(cr[c] - u); used[c] = r2(used[c] + u); } };
    take("igst", ["igst", "cgst", "sgst"]); take("cgst", ["cgst", "igst"]); take("sgst", ["sgst", "igst"]);
    const payable = { igst: due.igst, cgst: due.cgst, sgst: due.sgst, total: r2(due.igst + due.cgst + due.sgst) };
    return {
      month, due: due0(month).slice(0, 8) + "20", outward, itc, payable,
      s31: { a, b: zero, c: { ...zero, taxable: nil }, d: zero, e: zero },
      s32: [...inter.values()].filter((r) => r.taxable !== 0 || r.igst !== 0).sort((x, y) => x.code.localeCompare(y.code)),
      s4: {
        available: [row("4A(1)", "Import of goods"), row("4A(2)", "Import of services"), row("4A(3)", "Inward supplies liable to reverse charge"), row("4A(4)", "Inward supplies from ISD"), row("4A(5)", "All other ITC", itc)],
        reversed: [row("4B(1)", "As per rules 38, 42 and 43 of the CGST Rules and section 17(5)"), row("4B(2)", "Others")],
        net: row("4C", "Net ITC available (A - B)", itc),
        ineligible: [row("4D(1)", "As per section 16(4) ITC restriction"), row("4D(2)", "Others")],
      },
      s5: [{ label: "From a supplier under composition scheme, exempt and nil rated supply", inter: 0, intra: 0 }, { label: "Non-GST supply", inter: 0, intra: 0 }],
      s61: { liability: { igst: Math.max(outward.igst, 0), cgst: Math.max(outward.cgst, 0), sgst: Math.max(outward.sgst, 0) }, itcUsed: used, cash: { igst: due.igst, cgst: due.cgst, sgst: due.sgst }, carry: { igst: cr.igst, cgst: cr.cgst, sgst: cr.sgst } },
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
    const live = (await this.docs(month, ["invoice", "credit_note"])).filter((d) => d.status !== "cancelled" && d.status !== "draft");
    const lines = await this.lines(month, ["invoice", "credit_note"]);
    const dmy = (d: string) => d.split("-").reverse().join("-");
    const pos = (d: DocRow) => { const c = (d.place && /^\d\d/.test(d.place) ? d.place : d.state ?? (d.gstin ? d.gstin.slice(0, 2) : "")) ?? ""; return String(c).slice(0, 2) || seller; };
    const byRate = (docId: string) => {
      const m = new Map<number, { txval: number; iamt: number; camt: number; samt: number }>();
      for (const l of lines.filter((x) => x.doc_id === docId)) {
        const sp = this.split(l), r = m.get(l.tax_pct) ?? { txval: 0, iamt: 0, camt: 0, samt: 0 };
        r.txval = r2(r.txval + l.taxable); r.iamt = r2(r.iamt + sp.igst); r.camt = r2(r.camt + sp.cgst); r.samt = r2(r.samt + sp.sgst); m.set(l.tax_pct, r);
      }
      return [...m].sort((a, b) => a[0] - b[0]).map(([rt, v], n) => ({ num: n + 1, itm_det: { ...v, rt, csamt: 0 } }));
    };
    const group = (rows: DocRow[]) => { const m = new Map<string, DocRow[]>(); for (const d of rows) m.set(d.gstin, [...(m.get(d.gstin) ?? []), d]); return [...m]; };
    const inv = live.filter((d) => d.kind === "invoice"), notes = live.filter((d) => d.kind === "credit_note");

    // b2cs: unregistered sales by place of supply and rate, less unregistered credit notes.
    const cs = new Map<string, { sply_ty: string; pos: string; typ: string; rt: number; txval: number; iamt: number; camt: number; samt: number; csamt: number }>();
    for (const d of [...inv, ...notes].filter((x) => !x.gstin)) {
      const sign = d.kind === "invoice" ? 1 : -1, pc = pos(d);
      for (const it of byRate(d.id)) {
        const k = `${pc}|${it.itm_det.rt}`, r = cs.get(k) ?? { sply_ty: pc === seller ? "INTRA" : "INTER", pos: pc, typ: "OE", rt: it.itm_det.rt, txval: 0, iamt: 0, camt: 0, samt: 0, csamt: 0 };
        r.txval = r2(r.txval + sign * it.itm_det.txval); r.iamt = r2(r.iamt + sign * it.itm_det.iamt); r.camt = r2(r.camt + sign * it.itm_det.camt); r.samt = r2(r.samt + sign * it.itm_det.samt); cs.set(k, r);
      }
    }
    const issued = (kind: string, doc_num: number) => { const a = g.documents.find((x) => x.type === (kind === "invoice" ? "Invoices for outward supply" : "Credit notes")); return a && a.total > 0 ? { doc_num, docs: [{ num: 1, from: a.from, to: a.to, totnum: a.total, cancel: a.cancelled, net_issue: a.total - a.cancelled }] } : null; };
    return {
      gstin, fp: month.slice(5) + month.slice(0, 4), gt: 0, cur_gt: 0, version: "GST3.1.6", hash: "hash",
      b2b: group(inv.filter((d) => d.gstin)).map(([ctin, list]) => ({ ctin, inv: list.map((d) => ({ inum: d.number, idt: dmy(d.date), val: d.total, pos: pos(d), rchrg: "N", inv_typ: "R", itms: byRate(d.id) })) })),
      b2cs: [...cs.values()].filter((r) => r.txval !== 0).sort((a, b) => a.pos.localeCompare(b.pos) || a.rt - b.rt),
      cdnr: group(notes.filter((d) => d.gstin)).map(([ctin, list]) => ({ ctin, nt: list.map((d) => ({ ntty: "C", nt_num: d.number, nt_dt: dmy(d.date), val: d.total, pos: pos(d), rchrg: "N", inv_typ: "R", itms: byRate(d.id) })) })),
      hsn: { data: g.hsn.map((h, i) => ({ num: i + 1, hsn_sc: h.hsn, desc: h.description, uqc: h.uqc, qty: h.qty, txval: h.taxable, rt: h.rate, iamt: h.igst, camt: h.cgst, samt: h.sgst, csamt: 0 })) },
      doc_issue: { doc_det: [issued("invoice", 1), issued("credit_note", 5)].filter(Boolean) },
    };
  }
}
