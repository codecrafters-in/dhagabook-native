import { BadRequestException, ConflictException, ForbiddenException, Injectable, NotFoundException } from "@nestjs/common";
import { z } from "zod";
import { computeTotals, lineTax, lineTaxable, r2, splitAmount, stateOfGstin, type DocKind, type SalesDoc, type SalesDocItem, type SalesDocPage, type SalesItem } from "@dhagabook/shared";
import { Db } from "../db/db.service";
import { CompanyService } from "../settings/company.service";
import { StockService } from "../stock/stock.service";
import { AuditService } from "../audit/audit.service";

export interface Ctx { userId: string; teamId: string; ch: boolean; chManager: boolean }
interface InLine { variantId: string; qty: number; rate: number; taxPct: number; taxable?: number }
type Book = "gst" | "ch";
const SEL = `d.id, d.kind, d.book, d.number, d.status, d.party_id AS "partyId", p.name AS "partyName", to_char(d.doc_date, 'YYYY-MM-DD') AS date, d.total::float8 AS total, d.pair_id AS "pairId"`;
const r4 = (n: number) => Math.round((n + Number.EPSILON) * 10000) / 10000;
const enc = (o: object) => Buffer.from(JSON.stringify(o)).toString("base64url");

@Injectable()
export class SalesService {
  constructor(private readonly db: Db, private readonly company: CompanyService, private readonly stock: StockService, private readonly audit: AuditService) {}

  private async party(id: string) {
    const p = await this.db.one<{ id: string; state_code: string | null; is_vendor: boolean }>("SELECT id, state_code, is_vendor FROM parties WHERE id = $1 AND NOT archived", [id]);
    if (!p) throw new BadRequestException("Unknown or archived party");
    return p;
  }

  /** Same state (or unknown) is intra-state: CGST + SGST. Different state: IGST. */
  private async intra(partyState: string | null): Promise<{ intra: boolean; place: string | null }> {
    const c = await this.company.get();
    const mine = c.gstin ? stateOfGstin(c.gstin) : null;
    return { intra: !partyState || !mine || partyState === mine, place: partyState };
  }

  private checkLines(lines: { variantId: string }[]) {
    if (new Set(lines.map((l) => l.variantId)).size !== lines.length) throw new BadRequestException("An item is listed twice; change its quantity instead");
  }

  private async insertDoc(ctx: Ctx, d: { kind: DocKind; book: Book; status: string; partyId: string; date: string; intra: boolean; place: string | null; chPercent?: number; parentId?: string | null; pairId?: string | null; stockDocId?: string | null; godownId?: string | null; note: string; idem?: string | null; dueDays?: number; lines: InLine[] }): Promise<string> {
    const t = computeTotals(d.lines, { book: d.book, intra: d.intra });
    const number = await this.company.next(d.kind, d.book);
    let due: string | null = null;
    if (d.kind === "invoice" || d.kind === "bill") { const days = d.dueDays ?? 0; due = new Date(Date.parse(d.date) + days * 86400000).toISOString().slice(0, 10); }
    const r = await this.db.one<{ id: string }>(
      `INSERT INTO sales_docs (team_id, kind, book, number, status, party_id, doc_date, due_date, place_of_supply, ch_percent, parent_id, pair_id, stock_doc_id, godown_id, note, idem_key, subtotal, cgst, sgst, igst, round_off, total, created_by)
       VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16,$17,$18,$19,$20,$21,$22,$23) RETURNING id`,
      [ctx.teamId, d.kind, d.book, number, d.status, d.partyId, d.date, due, d.place, d.chPercent ?? 0, d.parentId ?? null, d.pairId ?? null, d.stockDocId ?? null, d.godownId ?? null, d.note, d.idem ?? null, t.subtotal, t.cgst, t.sgst, t.igst, t.roundOff, t.total, ctx.userId]);
    const id = r!.id;
    let i = 0;
    for (const l of d.lines) {
      await this.db.q(`INSERT INTO sales_lines (team_id, doc_id, book, variant_id, qty, rate, tax_pct, taxable, tax, sort) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10)`,
        [ctx.teamId, id, d.book, l.variantId, l.qty, l.rate, d.book === "ch" ? 0 : l.taxPct, lineTaxable(l), d.book === "ch" ? 0 : lineTax(l), i++]);
    }
    return id;
  }

  private today = () => new Date().toISOString().slice(0, 10);

  async createDoc(ctx: Ctx, b: { kind: "quotation" | "order"; partyId: string; date?: string; note: string; chPercent: number; lines: InLine[] }): Promise<SalesDoc> {
    this.checkLines(b.lines);
    if (b.chPercent > 0 && !ctx.ch) throw new ForbiddenException("A split needs the CH right");
    const party = await this.party(b.partyId);
    const { intra, place } = await this.intra(party.state_code);
    const id = await this.insertDoc(ctx, { kind: b.kind, book: "gst", status: b.kind === "quotation" ? "draft" : "confirmed", partyId: b.partyId, date: b.date ?? this.today(), intra, place, chPercent: b.chPercent, note: b.note, lines: b.lines });
    return this.get(id, ctx);
  }

  async update(ctx: Ctx, id: string, b: { partyId: string; date?: string; note: string; chPercent: number; lines: InLine[] }): Promise<SalesDoc> {
    this.checkLines(b.lines);
    const d = await this.db.one<{ kind: DocKind; status: string; number: string }>("SELECT kind, status, number FROM sales_docs WHERE id = $1 FOR UPDATE", [id]);
    if (!d) throw new NotFoundException();
    if ((d.kind !== "quotation" && d.kind !== "order") || (d.status !== "draft" && d.status !== "confirmed")) throw new ConflictException("This document can no longer be edited");
    if (b.chPercent > 0 && !ctx.ch) throw new ForbiddenException("A split needs the CH right");
    const party = await this.party(b.partyId);
    const { intra, place } = await this.intra(party.state_code);
    const t = computeTotals(b.lines, { book: "gst", intra });
    await this.db.q(`UPDATE sales_docs SET party_id=$2, doc_date=coalesce($3::date, doc_date), note=$4, ch_percent=$5, place_of_supply=$6, subtotal=$7, cgst=$8, sgst=$9, igst=$10, round_off=$11, total=$12 WHERE id = $1`,
      [id, b.partyId, b.date ?? null, b.note, b.chPercent, place, t.subtotal, t.cgst, t.sgst, t.igst, t.roundOff, t.total]);
    await this.db.q("DELETE FROM sales_lines WHERE doc_id = $1", [id]);
    let i = 0;
    for (const l of b.lines) await this.db.q(`INSERT INTO sales_lines (team_id, doc_id, book, variant_id, qty, rate, tax_pct, taxable, tax, sort) VALUES ($1,$2,'gst',$3,$4,$5,$6,$7,$8,$9)`, [ctx.teamId, id, l.variantId, l.qty, l.rate, l.taxPct, lineTaxable(l), lineTax(l), i++]);
    return this.get(id, ctx);
  }

  /** The whole sale, as one transaction: stock out once, then the GST invoice and (when split) its CH bill in step. */
  private async issue(ctx: Ctx, o: { partyId: string; date: string; note: string; book: Book; chPercent: number; godownId: string; lines: InLine[]; parentId?: string | null; idem?: string | null; purchase?: boolean }): Promise<string> {
    this.checkLines(o.lines);
    if ((o.book === "ch" || o.chPercent > 0) && !ctx.ch) throw new ForbiddenException("The CH book needs the CH right");
    if (o.book === "ch" && o.chPercent > 0) throw new BadRequestException("A CH bill cannot also be split");
    const party = await this.party(o.partyId);
    if (o.purchase && !party.is_vendor) throw new BadRequestException("Choose a party marked as a vendor");
    const kind = o.purchase ? "bill" : "invoice";
    const { intra, place } = await this.intra(party.state_code);
    const days = (await this.db.one<{ credit_days: number }>("SELECT credit_days FROM parties WHERE id = $1", [o.partyId]))!.credit_days;
    const stockDoc = await this.stock.postSale(o.purchase ? "purchase" : "sale", ctx.userId, o.godownId, o.lines, o.purchase ? "Purchase" : "Sale");
    const base = { partyId: o.partyId, date: o.date, intra, place, note: o.note, godownId: o.godownId, dueDays: days, parentId: o.parentId ?? null };
    if (o.book === "ch") return this.insertDoc(ctx, { ...base, kind, book: "ch", status: "confirmed", stockDocId: stockDoc, idem: o.idem, lines: o.lines.map((l) => ({ ...l, taxPct: 0 })) });
    if (o.chPercent <= 0) return this.insertDoc(ctx, { ...base, kind, book: "gst", status: "confirmed", stockDocId: stockDoc, idem: o.idem, lines: o.lines });
    const gstLines: InLine[] = [], chLines: InLine[] = [];
    for (const l of o.lines) {
      const s = splitAmount(r2(l.qty * l.rate), o.chPercent);
      gstLines.push({ ...l, taxable: s.gst, rate: r4(s.gst / l.qty) });
      chLines.push({ ...l, taxable: s.ch, rate: r4(s.ch / l.qty), taxPct: 0 });
    }
    const gst = await this.insertDoc(ctx, { ...base, kind, book: "gst", status: "confirmed", stockDocId: stockDoc, chPercent: o.chPercent, idem: o.idem, lines: gstLines });
    const ch = await this.insertDoc(ctx, { ...base, kind, book: "ch", status: "confirmed", chPercent: o.chPercent, pairId: gst, lines: chLines });
    await this.db.q("UPDATE sales_docs SET pair_id = $2 WHERE id = $1", [gst, ch]);
    return gst;
  }

  /** The same Idempotency-Key never makes a second invoice, even when two requests arrive together. */
  private async idempotent(ctx: Ctx, key: string | undefined, make: () => Promise<string>): Promise<string> {
    if (key) {
      await this.db.q("SELECT pg_advisory_xact_lock(hashtext($1))", [`${ctx.teamId}:${key}`]);
      const seen = await this.db.one<{ id: string }>("SELECT id FROM sales_docs WHERE idem_key = $1", [key]);
      if (seen) return seen.id;
    }
    return make();
  }

  async createInvoice(ctx: Ctx, key: string | undefined, b: { partyId: string; date?: string; note: string; book: Book; chPercent: number; godownId: string; lines: InLine[] }): Promise<SalesDoc> {
    const id = await this.idempotent(ctx, key, () => this.issue(ctx, { ...b, date: b.date ?? this.today(), idem: key }));
    return this.get(id, ctx);
  }

  async createBill(ctx: Ctx, key: string | undefined, b: { partyId: string; date?: string; note: string; book: Book; chPercent: number; godownId: string; vendorBillNo: string; lines: InLine[] }): Promise<SalesDoc> {
    const note = [b.vendorBillNo && `Vendor bill ${b.vendorBillNo}`, b.note].filter(Boolean).join(" · ");
    const id = await this.idempotent(ctx, key, () => this.issue(ctx, { ...b, note, date: b.date ?? this.today(), idem: key, purchase: true }));
    return this.get(id, ctx);
  }

  async convert(ctx: Ctx, id: string, key: string | undefined, b: { godownId?: string; date?: string }): Promise<SalesDoc> {
    const d = await this.db.one<{ kind: DocKind; status: string; party_id: string; note: string; ch_percent: number }>("SELECT kind, status, party_id, note, ch_percent::float8 FROM sales_docs WHERE id = $1 FOR UPDATE", [id]);
    if (!d) throw new NotFoundException();
    const lines = await this.db.q<InLine>(`SELECT variant_id AS "variantId", qty, rate::float8 AS rate, tax_pct::float8 AS "taxPct" FROM sales_lines WHERE doc_id = $1 ORDER BY sort`, [id]);
    if (d.kind === "quotation" && d.status === "draft") {
      const party = await this.party(d.party_id);
      const { intra, place } = await this.intra(party.state_code);
      const order = await this.insertDoc(ctx, { kind: "order", book: "gst", status: "confirmed", partyId: d.party_id, date: b.date ?? this.today(), intra, place, chPercent: d.ch_percent, parentId: id, note: d.note, lines });
      await this.db.q("UPDATE sales_docs SET status = 'converted' WHERE id = $1", [id]);
      return this.get(order, ctx);
    }
    if (d.kind === "order" && d.status === "confirmed") {
      if (!b.godownId) throw new BadRequestException("Choose the godown the goods leave from");
      const inv = await this.idempotent(ctx, key, () => this.issue(ctx, { partyId: d.party_id, date: b.date ?? this.today(), note: d.note, book: "gst", chPercent: d.ch_percent, godownId: b.godownId!, lines, parentId: id, idem: key }));
      await this.db.q("UPDATE sales_docs SET status = 'invoiced' WHERE id = $1", [id]);
      return this.get(inv, ctx);
    }
    throw new ConflictException("This document cannot be converted");
  }

  async cancel(ctx: Ctx, id: string, reason: string): Promise<SalesDoc> {
    const d = await this.db.one<{ kind: DocKind; book: Book; status: string; pair_id: string | null; stock_doc_id: string | null; godown_id: string | null; parent_id: string | null }>(
      "SELECT kind, book, status, pair_id, stock_doc_id, godown_id, parent_id FROM sales_docs WHERE id = $1 FOR UPDATE", [id]);
    if (!d) throw new NotFoundException();
    if (d.status === "cancelled") throw new ConflictException("Already cancelled");
    if (d.kind === "credit_note" || d.kind === "debit_note") throw new ConflictException("A credit or debit note cannot be cancelled");
    if (d.kind === "invoice" || d.kind === "bill") {
      if (d.book === "ch" && !ctx.chManager) throw new ForbiddenException("Only a CH manager can cancel a CH bill");
      if (d.book === "gst" && d.pair_id) {
        const pair = await this.db.one<{ status: string }>("SELECT status FROM sales_docs WHERE id = $1", [d.pair_id]);
        if (pair && pair.status !== "cancelled") throw new ConflictException("Cancel the CH bill first");
      }
      if (await this.db.one("SELECT 1 FROM sales_docs WHERE parent_id = $1 AND kind IN ('credit_note','debit_note') AND status <> 'cancelled'", [id])) throw new ConflictException("This document has credit or debit notes");
      if (d.stock_doc_id && d.godown_id) {
        const lines = await this.db.q<{ variantId: string; qty: number }>(`SELECT variant_id AS "variantId", qty FROM sales_lines WHERE doc_id = $1`, [id]);
        await this.stock.postSale(d.kind === "bill" ? "purchase_return" : "return", ctx.userId, d.godown_id, lines, d.kind === "bill" ? "Bill cancelled" : "Invoice cancelled");
      }
      if (d.parent_id) await this.db.q("UPDATE sales_docs SET status = 'confirmed' WHERE id = $1 AND kind = 'order' AND NOT EXISTS (SELECT 1 FROM sales_docs i WHERE i.parent_id = $1 AND i.kind = 'invoice' AND i.status <> 'cancelled' AND i.id <> $2)", [d.parent_id, id]);
    } else if (d.status === "converted" || d.status === "invoiced") throw new ConflictException("This document has already been used");
    await this.db.q("UPDATE sales_docs SET status = 'cancelled', cancel_reason = $2 WHERE id = $1", [id, reason]);
    await this.audit.log(ctx.teamId, ctx.userId, "cancel", d.kind, id, reason, d.book);
    return this.get(id, ctx);
  }

  async creditNote(ctx: Ctx, id: string, key: string | undefined, b: { reason: string; godownId?: string | null; lines: { variantId: string; qty: number }[] }): Promise<SalesDoc> {
    const out = await this.idempotent(ctx, key, async () => {
      this.checkLines(b.lines);
      const inv = await this.db.one<{ id: string; kind: DocKind; book: Book; status: string; pair_id: string | null; party_id: string; place: string | null; cgst: number; igst: number }>(
        "SELECT id, kind, book, status, pair_id, party_id, place_of_supply AS place, cgst::float8, igst::float8 FROM sales_docs WHERE id = $1 FOR UPDATE", [id]);
      if (!inv) throw new NotFoundException();
      if ((inv.kind !== "invoice" && inv.kind !== "bill") || inv.status === "cancelled") throw new ConflictException("Credit and debit notes are issued against an active invoice or bill");
      const noteKind = inv.kind === "bill" ? "debit_note" : "credit_note";
      const pair = inv.pair_id ? await this.db.one<{ id: string; status: string }>("SELECT id, status FROM sales_docs WHERE id = $1", [inv.pair_id]) : undefined;
      if (inv.pair_id && !pair) throw new ForbiddenException("This sale is split: a credit note needs the CH right");
      const makeFor = async (docId: string, book: Book, parent: boolean) => {
        const lines = await this.db.q<{ variantId: string; qty: number; rate: number; taxPct: number; taxable: number; credited: number }>(
          `SELECT l.variant_id AS "variantId", l.qty, l.rate::float8 AS rate, l.tax_pct::float8 AS "taxPct", l.taxable::float8 AS taxable,
             coalesce((SELECT sum(c.qty) FROM sales_lines c JOIN sales_docs cd ON cd.id = c.doc_id WHERE cd.parent_id = $1 AND cd.kind IN ('credit_note','debit_note') AND cd.status <> 'cancelled' AND c.variant_id = l.variant_id), 0)::int AS credited
           FROM sales_lines l WHERE l.doc_id = $1`, [docId]);
        const out: InLine[] = [];
        for (const w of b.lines) {
          const l = lines.find((x) => x.variantId === w.variantId);
          if (!l) throw new BadRequestException("That item is not on the invoice");
          if (w.qty > l.qty - l.credited) throw new BadRequestException(`Only ${l.qty - l.credited} can still be credited for this item`);
          out.push({ variantId: w.variantId, qty: w.qty, rate: l.rate, taxPct: l.taxPct, taxable: r2(l.taxable * w.qty / l.qty) });
        }
        const party = await this.party(inv.party_id);
        const { intra, place } = await this.intra(party.state_code);
        return this.insertDoc(ctx, { kind: noteKind, book, status: "confirmed", partyId: inv.party_id, date: this.today(), intra, place, parentId: parent ? docId : docId, note: b.reason, lines: out });
      };
      const main = await makeFor(inv.id, inv.book, true);
      if (pair && pair.status !== "cancelled") { const p = await makeFor(pair.id, inv.book === "gst" ? "ch" : "gst", true); await this.db.q("UPDATE sales_docs SET pair_id = $2 WHERE id = $1", [main, p]); await this.db.q("UPDATE sales_docs SET pair_id = $2 WHERE id = $1", [p, main]); }
      if (b.godownId) await this.stock.postSale(inv.kind === "bill" ? "purchase_return" : "return", ctx.userId, b.godownId, b.lines, `${inv.kind === "bill" ? "Debit" : "Credit"} note: ${b.reason}`);
      await this.audit.log(ctx.teamId, ctx.userId, noteKind, inv.kind, id, b.reason, inv.book);
      return main;
    });
    return this.get(out, ctx);
  }

  async list(f: { kind?: string; status?: string; partyId?: string; q?: string; cursor?: string; limit: number }): Promise<SalesDocPage> {
    const where = ["TRUE"]; const args: unknown[] = [];
    const arg = (v: unknown) => { args.push(v); return `$${args.length}`; };
    if (f.kind) where.push(`d.kind = ${arg(f.kind)}`);
    if (f.status) where.push(`d.status = ${arg(f.status)}`);
    if (f.partyId) where.push(`d.party_id = ${arg(f.partyId)}::uuid`);
    if (f.q) { const n = arg(`%${f.q.replace(/[\\%_]/g, (c) => `\\${c}`)}%`); where.push(`(d.number ILIKE ${n} OR p.name ILIKE ${n})`); }
    if (f.cursor) {
      let c: { t: string; id: string };
      try { c = z.object({ t: z.string(), id: z.string().uuid() }).parse(JSON.parse(Buffer.from(f.cursor, "base64url").toString())); } catch { throw new BadRequestException("Bad cursor"); }
      where.push(`(d.created_at, d.id) < (${arg(c.t)}::timestamptz, ${arg(c.id)}::uuid)`);
    }
    const rows = await this.db.q<SalesDocItem & { ts: string }>(
      `SELECT ${SEL}, to_char(d.created_at AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.US"Z"') AS ts FROM sales_docs d JOIN parties p ON p.id = d.party_id WHERE ${where.join(" AND ")} ORDER BY d.created_at DESC, d.id DESC LIMIT ${f.limit + 1}`, args);
    const page = rows.slice(0, f.limit), last = page[page.length - 1];
    return { items: page.map(({ ts: _t, ...r }) => r), nextCursor: rows.length > f.limit && last ? enc({ t: last.ts, id: last.id }) : null };
  }

  async get(id: string, ctx?: Ctx): Promise<SalesDoc> {
    const d = await this.db.one<SalesDocItem & { subtotal: number; cgst: number; sgst: number; igst: number; roundOff: number; dueDate: string | null; placeOfSupply: string | null; chPercent: number; parentId: string | null; cancelReason: string; note: string }>(
      `SELECT ${SEL}, d.subtotal::float8, d.cgst::float8, d.sgst::float8, d.igst::float8, d.round_off::float8 AS "roundOff", to_char(d.due_date, 'YYYY-MM-DD') AS "dueDate", d.place_of_supply AS "placeOfSupply",
              d.ch_percent::float8 AS "chPercent", d.parent_id AS "parentId", d.cancel_reason AS "cancelReason", d.note
       FROM sales_docs d JOIN parties p ON p.id = d.party_id WHERE d.id = $1`, [id]);
    if (!d) throw new NotFoundException();
    const lines = await this.db.q<SalesDoc["lines"][number]>(
      `SELECT l.id, l.variant_id AS "variantId", v.sku, pr.design_no || ' · ' || s.name || coalesce(' · ' || c.name, '') AS label, l.qty, l.rate::float8 AS rate, l.tax_pct::float8 AS "taxPct", l.taxable::float8 AS taxable, l.tax::float8 AS tax
       FROM sales_lines l JOIN product_variants v ON v.id = l.variant_id JOIN products pr ON pr.id = v.product_id JOIN sizes s ON s.id = v.size_id LEFT JOIN colours c ON c.id = v.colour_id WHERE l.doc_id = $1 ORDER BY l.sort`, [id]);
    const related = await this.db.q<SalesDoc["related"][number]>(
      `SELECT id, kind, book, number, status, total::float8 AS total FROM sales_docs WHERE id <> $1 AND (parent_id = $1 OR id = $2 OR pair_id = $1 OR id = $3) ORDER BY created_at`, [id, d.parentId, d.pairId]);
    const cr = await this.db.q<{ variantId: string; q: number }>(
      `SELECT l.variant_id AS "variantId", sum(l.qty)::int AS q FROM sales_lines l JOIN sales_docs c ON c.id = l.doc_id WHERE c.parent_id = $1 AND c.kind IN ('credit_note','debit_note') AND c.status <> 'cancelled' GROUP BY l.variant_id`, [id]);
    const showCh = ctx?.ch ?? true;
    return { ...d, tax: r2(d.cgst + d.sgst + d.igst), chPercent: showCh && d.chPercent > 0 ? d.chPercent : null, lines, related, credited: Object.fromEntries(cr.map((x) => [x.variantId, x.q])) };
  }

  /** The item picker: designs by number, name or SKU, with the price this customer pays and the tax rate. */
  async items(q: string, partyId?: string, purchase = false): Promise<SalesItem[]> {
    if (!q) return [];
    const n = `%${q.replace(/[\\%_]/g, (c) => `\\${c}`)}%`;
    return this.db.q<SalesItem>(
      `SELECT v.id AS "variantId", v.sku, pr.design_no || ' · ' || s.name || coalesce(' · ' || c.name, '') AS label,
              (CASE WHEN $3::boolean THEN coalesce(pr.cost, 0) ELSE coalesce(pi.price, v.mrp, pr.mrp, 0) END)::float8 AS rate, coalesce(t.rate, 0)::float8 AS "taxPct",
              coalesce((SELECT sum(l.qty) FROM stock_levels l WHERE l.variant_id = v.id), 0)::int AS stock
       FROM product_variants v JOIN products pr ON pr.id = v.product_id JOIN sizes s ON s.id = v.size_id LEFT JOIN colours c ON c.id = v.colour_id LEFT JOIN tax_rates t ON t.id = pr.tax_rate_id
       LEFT JOIN parties pa ON pa.id = $2::uuid LEFT JOIN pricelist_items pi ON pi.pricelist_id = pa.pricelist_id AND pi.product_id = pr.id
       WHERE NOT v.archived AND NOT pr.archived AND (v.sku ILIKE $1 OR pr.design_no ILIKE $1 OR pr.name ILIKE $1) ORDER BY v.sku LIMIT 20`, [n, partyId ?? null, purchase]);
  }
}
