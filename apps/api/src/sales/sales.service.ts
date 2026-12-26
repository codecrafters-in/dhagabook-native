import { CommissionService } from "../commission/commission.service";
import { docPdf, docPdfName } from "./doc-pdf";
import { BadRequestException, ConflictException, ForbiddenException, Inject, Injectable, NotFoundException } from "@nestjs/common";
import { CONFIG, type AppConfig } from "../config";
import { signImage } from "../catalog/images";
import { z } from "zod";
import { InvoiceSchema, BillSchema, financialYear, computeTotals, fitBundles, type DocBundle, fmtQty, roundQty, lineCess, lineTax, lineTaxable, r2, splitAmount, type Charge, type CalcLine, type DocKind, type DocSummary, type DraftInfo, type DraftInput, type PartyContext, type ShipTo, type SalesDoc, type SalesDocItem, type SalesDocPage, type SalesItem } from "@dhagabook/shared";
import { parse } from "../common/zod";
import { ArchiveService } from "../archive/archive.service";
import { Db } from "../db/db.service";
import { CompanyService } from "../settings/company.service";
import { StockService } from "../stock/stock.service";
import { AuditService } from "../audit/audit.service";
import { istToday } from "../today";
import { outstanding } from "../parties/outstanding";
import { deliverySql, shipJson } from "./ship-to";
import { taxFor, taxWarning } from "./tax-for";
import { costAfterEdit, lineChanges } from "./edit-bill";
import { PaymentsService } from "../payments/payments.service";
import type { UndoPlan } from "@dhagabook/shared";

export interface Ctx { userId: string; teamId: string; ch: boolean; chManager: boolean }
interface InLine { variantId: string; qty: number; rate: number; taxPct: number; discPct?: number; taxable?: number; cessPct?: number; /** Whether the line moved stock. Left out: by the product's own setting. */ stocked?: boolean }
/** Free-text charges are taxed like a line with no stock: their value is the rate, their GST and cess the rates given. */
const chargeLines = (charges: Charge[], book: Book): CalcLine[] => charges.map((c) => ({ qty: 1, rate: c.amount, taxPct: book === "ch" ? 0 : c.taxPct, cessPct: book === "ch" ? 0 : c.cessPct }));
type Book = "gst" | "ch";
/** Header fields that ride along with a document (all optional so older callers keep working). */
export interface Extra { shipTo?: ShipTo | null; bundles?: DocBundle[]; charges?: Charge[]; tcsPct?: number; agentId?: string | null; agentCommissionPct?: number; termsDays?: number; placeOfSupply?: string | null; transporterId?: string | null; lrNo?: string; validTill?: string | null; vendorBillNo?: string; vendorBillDate?: string | null; purchaseOrderId?: string | null; supplyType?: string; reverseCharge?: boolean }
/** Net of credit/debit notes, then payments received or made. Used by the list, the summary and the party context. */
const NET = `(d.total - coalesce((SELECT sum(c.total) FROM sales_docs c WHERE c.parent_id = d.id AND c.kind IN ('credit_note','debit_note') AND c.status <> 'cancelled'), 0))`;
const PAID = `coalesce((SELECT sum(a.amount) FROM payment_allocations a JOIN payments pm ON pm.id = a.payment_id WHERE a.invoice_id = d.id AND pm.status = 'confirmed'), 0)`;
const OUT = `(CASE WHEN d.kind IN ('invoice','bill') AND d.status <> 'cancelled' THEN greatest(${NET} - ${PAID}, 0) ELSE 0 END)`;
const SEL = `d.id, d.kind, d.book, d.number, d.status, d.party_id AS "partyId", p.name AS "partyName", to_char(d.doc_date, 'YYYY-MM-DD') AS date, d.total::float8 AS total, d.pair_id AS "pairId",
  (CASE WHEN d.book = 'gst' AND d.status <> 'cancelled' THEN coalesce((SELECT greatest(c.total - coalesce((SELECT sum(a.amount) FROM payment_allocations a JOIN payments pm ON pm.id = a.payment_id WHERE a.invoice_id = c.id AND pm.status = 'confirmed'), 0), 0) FROM sales_docs c WHERE c.id = d.pair_id AND c.status <> 'cancelled'), 0) ELSE 0 END)::float8 AS "chDue",
  ${PAID}::float8 AS paid, ${OUT}::float8 AS outstanding, to_char(d.due_date, 'YYYY-MM-DD') AS "dueDate", to_char(d.valid_till, 'YYYY-MM-DD') AS "validTill",
  coalesce((SELECT sum(l.qty) FROM sales_lines l WHERE l.doc_id = d.id), 0)::float8 AS qty, ag.name AS "agentName", d.fulfil_status AS fulfil, d.note, pd.number AS against, pd.id AS "againstId", d.lr_no AS "lrNo", to_char(pd.doc_date, 'YYYY-MM-DD') AS "againstDate", d.vendor_bill_no AS "vendorBillNo",
  (CASE WHEN d.kind <> 'invoice' OR d.book <> 'gst' OR p.gstin = '' OR d.status IN ('cancelled','draft') THEN 'not_needed' WHEN EXISTS (SELECT 1 FROM einvoice_requests e WHERE e.doc_id = d.id AND e.status = 'done') THEN 'done' ELSE 'pending' END) AS einv`;
const FROM = `FROM sales_docs d JOIN parties p ON p.id = d.party_id LEFT JOIN parties ag ON ag.id = d.agent_id LEFT JOIN sales_docs pd ON pd.id = d.parent_id AND d.kind IN ('credit_note','debit_note')`;
const r4 = (n: number) => Math.round((n + Number.EPSILON) * 10000) / 10000;
/** The product's own unit, short: m, kg, pcs, set. */
import { UNIT_SQL } from "../common/unit-sql";
const rupee = (n: number) => `Rs ${n.toLocaleString("en-IN", { maximumFractionDigits: 2 })}`;
const enc = (o: object) => Buffer.from(JSON.stringify(o)).toString("base64url");

@Injectable()
export class SalesService {
  constructor(private readonly payments: PaymentsService, private readonly db: Db, private readonly archive: ArchiveService, private readonly company: CompanyService, private readonly stock: StockService, private readonly audit: AuditService, private readonly commission: CommissionService, @Inject(CONFIG) private readonly cfg: AppConfig) {}

  private async party(id: string) {
    const p = await this.db.one<{ id: string; state_code: string | null; is_vendor: boolean; gstin: string; credit_days: number }>("SELECT id, state_code, is_vendor, gstin, credit_days FROM parties WHERE id = $1 AND NOT archived", [id]);
    if (!p) throw new BadRequestException("Unknown or archived party");
    return p;
  }

  /** The tax head of a document: see taxFor. `stored` is a place of supply already on the document or typed on the form; `parent` is the invoice/bill a note reverses. */
  private async intra(party: { state_code: string | null; gstin: string }, stored?: string | null, parent?: { place: string | null; inter: boolean }): Promise<{ intra: boolean; place: string | null; warning: string | null }> {
    const c = await this.company.get();
    return taxFor({ companyGstin: c.gstin ?? "", partyState: party.state_code, partyGstin: party.gstin, stored, parentPlace: parent?.place, parentInter: parent?.inter });
  }

  private checkLines(lines: { variantId: string }[]) {
    if (new Set(lines.map((l) => l.variantId)).size !== lines.length) throw new BadRequestException("An item is listed twice; change its quantity instead");
  }

  /** Agent and transporter must be parties of that kind; the commission defaults to the agent's own rate.
   *  The agent is decided once, when the document is made, and stored on it: an agent left out (undefined) is the customer's own agent
   *  (when he is still active); an explicit null is a Direct sale and nobody earns commission on it. */
  private async people(x: Extra, defaultFor?: string): Promise<{ agentId: string | null; commission: number; transporterId: string | null }> {
    let agentId = x.agentId;
    let commission = x.agentCommissionPct ?? 0;
    if (agentId === undefined && defaultFor) {
      const own = await this.db.one<{ id: string; rate: number }>("SELECT a.id, a.commission_rate::float8 AS rate FROM parties c JOIN parties a ON a.id = c.agent_id AND a.is_agent AND NOT a.archived WHERE c.id = $1", [defaultFor]);
      if (own) { agentId = own.id; if (x.agentCommissionPct === undefined) commission = own.rate; }
    }
    if (agentId) {
      const a = await this.db.one<{ commission_rate: number; archived: boolean; is_agent: boolean }>("SELECT commission_rate::float8 AS commission_rate, archived, is_agent FROM parties WHERE id = $1", [agentId]);
      if (!a?.is_agent) throw new BadRequestException("Choose a party marked as an agent");
      if (a.archived) throw new BadRequestException("That agent is archived. Choose another agent, or Direct for no agent.");
      if (x.agentCommissionPct === undefined && commission === 0) commission = a.commission_rate;
      // The customer's own rule for this agent beats the agent's default: the same rate the form shows and the one frozen on the bill.
      if (x.agentCommissionPct === undefined && defaultFor) { const cr = await this.db.one<{ rate: number }>("SELECT rate::float8 AS rate FROM commission_rules WHERE agent_id = $1 AND scope = 'customer' AND customer_id = $2", [agentId, defaultFor]); if (cr) commission = cr.rate; }
    }
    if (x.transporterId && !(await this.db.one("SELECT 1 FROM parties WHERE id = $1 AND is_transporter AND NOT archived", [x.transporterId]))) throw new BadRequestException("Choose a party marked as a transporter");
    return { agentId: agentId ?? null, commission: agentId ? commission : 0, transporterId: x.transporterId ?? null };
  }

  private async insertDoc(ctx: Ctx, d: { kind: DocKind; book: Book; status: string; partyId: string; date: string; intra: boolean; place: string | null; chPercent?: number; parentId?: string | null; pairId?: string | null; stockDocId?: string | null; godownId?: string | null; note: string; idem?: string | null; dueDays?: number; lines: InLine[]; x?: Extra; fulfil?: string; finalTotal?: number }): Promise<string> {
    const tcsPct = d.x?.tcsPct ?? 0, charges = d.x?.charges ?? [];
    const t = computeTotals([...d.lines, ...chargeLines(charges, d.book)], { book: d.book, intra: d.intra, tcsPct });
    // The last credit note of an invoice takes the exact remainder, so rounding of each part never leaves a rupee behind.
    if (d.finalTotal !== undefined && d.book === "gst") { t.roundOff = r2(d.finalTotal - t.subtotal - t.tax); t.total = d.finalTotal; }
    const number = await this.company.next(d.kind, d.book, d.date);
    const x = d.x ?? {};
    const ppl = await this.people(x, d.kind === "quotation" || d.kind === "order" || d.kind === "invoice" ? d.partyId : undefined);
    let due: string | null = null;
    const termsDays = x.termsDays ?? null;
    if (d.kind === "invoice" || d.kind === "bill") { const days = termsDays ?? d.dueDays ?? 0; due = new Date(Date.parse(d.date) + days * 86400000).toISOString().slice(0, 10); }
    const valid = d.kind === "quotation" ? (x.validTill ?? new Date(Date.parse(d.date) + 7 * 86400000).toISOString().slice(0, 10)) : null;
    const r = await this.db.one<{ id: string }>(
      `INSERT INTO sales_docs (team_id, kind, book, number, status, party_id, doc_date, due_date, place_of_supply, ch_percent, parent_id, pair_id, stock_doc_id, godown_id, note, idem_key, subtotal, cgst, sgst, igst, round_off, total, created_by,
         agent_id, agent_commission_pct, terms_days, transporter_id, lr_no, valid_till, vendor_bill_no, vendor_bill_date, fulfil_status, ship_to)
       VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16,$17,$18,$19,$20,$21,$22,$23,$24,$25,$26,$27,$28,$29,$30,$31,$32,$33::jsonb) RETURNING id`,
      [ctx.teamId, d.kind, d.book, number, d.status, d.partyId, d.date, due, d.place, d.chPercent ?? 0, d.parentId ?? null, d.pairId ?? null, d.stockDocId ?? null, d.godownId ?? null, d.note, d.idem ?? null, t.subtotal, t.cgst, t.sgst, t.igst, t.roundOff, t.total, ctx.userId,
       ppl.agentId, ppl.commission, termsDays, ppl.transporterId, x.lrNo ?? "", valid, x.vendorBillNo ?? "", x.vendorBillDate ?? null, d.fulfil ?? "to_pack", d.kind === "quotation" || d.kind === "order" || d.kind === "invoice" ? shipJson(x.shipTo) : null]);
    const id = r!.id;
    if ((x.supplyType && x.supplyType !== "regular") || x.reverseCharge) await this.db.q("UPDATE sales_docs SET supply_type = $2, reverse_charge = $3 WHERE id = $1", [id, x.supplyType ?? "regular", !!x.reverseCharge]);
    await this.insertLines(ctx, id, d.book, d.lines, d.intra);
    const bundles = fitBundles(x.bundles, d.lines);
    if (bundles.length) await this.db.q("UPDATE sales_docs SET bundles = $2::jsonb WHERE id = $1", [id, JSON.stringify(bundles)]);
    if (charges.length || tcsPct || t.cess) await this.db.q("UPDATE sales_docs SET cess = $2, tcs_pct = $3, tcs = $4, charges = $5::jsonb WHERE id = $1", [id, t.cess, tcsPct, t.tcs, JSON.stringify(charges)]);
    return id;
  }

  private async insertLines(ctx: Ctx, id: string, book: Book, lines: InLine[], intra: boolean): Promise<void> {
    let i = 0;
    for (const l of lines) {
      await this.db.q(`INSERT INTO sales_lines (team_id, doc_id, book, variant_id, qty, rate, tax_pct, taxable, tax, sort, disc_pct, cess_pct, cess, stocked)
        VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,coalesce($14::boolean, (SELECT p.track_stock FROM product_variants v JOIN products p ON p.id = v.product_id WHERE v.id = $4), true))`,
        [ctx.teamId, id, book, l.variantId, l.qty, l.rate, book === "ch" ? 0 : l.taxPct, lineTaxable(l), book === "ch" ? 0 : lineTax(l, intra), i++, l.discPct ?? 0, book === "ch" ? 0 : (l.cessPct ?? 0), book === "ch" ? 0 : lineCess(l), l.stocked ?? null]);
    }
  }

  private today = () => istToday();

  async createDoc(ctx: Ctx, b: { kind: "quotation" | "order"; partyId: string; date?: string; note: string; chPercent: number; lines: InLine[] } & Extra): Promise<SalesDoc> {
    this.checkLines(b.lines);
    b = { ...b, lines: await this.applySlabs(b.lines) };
    if (b.chPercent > 0 && !ctx.ch) throw new ForbiddenException("A split needs the CH right");
    const party = await this.party(b.partyId);
    const { intra, place } = await this.intra(party, b.placeOfSupply);
    const id = await this.insertDoc(ctx, { kind: b.kind, book: "gst", status: b.kind === "quotation" ? "draft" : "confirmed", partyId: b.partyId, date: b.date ?? this.today(), intra, place, chPercent: b.chPercent, note: b.note, lines: b.lines, x: b });
    return this.get(id, ctx);
  }

  async update(ctx: Ctx, id: string, b: { partyId: string; date?: string; note: string; chPercent: number; lines: InLine[] } & Extra): Promise<SalesDoc> {
    this.checkLines(b.lines);
    const d = await this.db.one<{ kind: DocKind; status: string; number: string }>("SELECT kind, status, number FROM sales_docs WHERE id = $1 FOR UPDATE", [id]);
    if (!d) throw new NotFoundException();
    if ((d.kind !== "quotation" && d.kind !== "order") || (d.status !== "draft" && d.status !== "confirmed")) throw new ConflictException("This document can no longer be edited");
    if (b.chPercent > 0 && !ctx.ch) throw new ForbiddenException("A split needs the CH right");
    const party = await this.party(b.partyId);
    const { intra, place } = await this.intra(party, b.placeOfSupply);
    const ppl = await this.people(b, b.partyId);
    const t = computeTotals([...b.lines, ...chargeLines(b.charges ?? [], "gst")], { book: "gst", intra, tcsPct: b.tcsPct ?? 0 });
    await this.db.q(`UPDATE sales_docs SET party_id=$2, doc_date=coalesce($3::date, doc_date), note=$4, ch_percent=coalesce($5::numeric, ch_percent), place_of_supply=$6, subtotal=$7, cgst=$8, sgst=$9, igst=$10, round_off=$11, total=$12,
        agent_id=$13, agent_commission_pct=$14, terms_days=$15, transporter_id=$16, lr_no=$17, valid_till=coalesce($18::date, valid_till),
        ship_to = CASE WHEN $19::boolean THEN $20::jsonb WHEN party_id <> $2 THEN NULL ELSE ship_to END WHERE id = $1`,
      [id, b.partyId, b.date ?? null, b.note, ctx.ch ? b.chPercent : null /* they cannot see the split, so their edit must not wipe it */, place, t.subtotal, t.cgst, t.sgst, t.igst, t.roundOff, t.total, ppl.agentId, ppl.commission, b.termsDays ?? null, ppl.transporterId, b.lrNo ?? "", b.validTill ?? null, b.shipTo !== undefined, shipJson(b.shipTo)]);
    await this.db.q("DELETE FROM sales_lines WHERE doc_id = $1", [id]);
    let i = 0;
    for (const l of b.lines) await this.db.q(`INSERT INTO sales_lines (team_id, doc_id, book, variant_id, qty, rate, tax_pct, taxable, tax, sort, disc_pct, cess_pct, cess) VALUES ($1,$2,'gst',$3,$4,$5,$6,$7,$8,$9,$10,$11,$12)`, [ctx.teamId, id, l.variantId, l.qty, l.rate, l.taxPct, lineTaxable(l), lineTax(l, intra), i++, l.discPct ?? 0, l.cessPct ?? 0, lineCess(l)]);
    // An app that does not send bundles leaves them as they are, less what the new lines no longer hold.
    const bundles = b.bundles ?? (await this.db.one<{ bundles: DocBundle[] }>("SELECT bundles FROM sales_docs WHERE id = $1", [id]))!.bundles;
    await this.db.q("UPDATE sales_docs SET bundles = $2::jsonb WHERE id = $1", [id, JSON.stringify(fitBundles(bundles, b.lines))]);
    return this.get(id, ctx);
  }

  /** The whole sale, as one transaction: stock out once, then the GST invoice and (when split) its CH bill in step. */
  /** Products with a price slab (5% up to a price, a higher rate above it): the rate follows the net unit price after discount, so a seller cannot bill a dear piece at the low rate. */
  private async applySlabs<T extends { variantId: string; rate: number; taxPct: number; discPct?: number }>(lines: T[]): Promise<T[]> {
    const s = await this.db.q<{ id: string; lim: number; pct: number }>("SELECT v.id, p.slab_limit::float8 AS lim, p.slab_pct::float8 AS pct FROM product_variants v JOIN products p ON p.id = v.product_id WHERE v.id = ANY($1::uuid[]) AND p.slab_limit IS NOT NULL AND p.slab_pct IS NOT NULL", [lines.map((l) => l.variantId)]);
    return lines.map((l) => { const x = s.find((y) => y.id === l.variantId); return x && l.rate * (1 - (l.discPct ?? 0) / 100) > x.lim ? { ...l, taxPct: x.pct } : l; });
  }

  private async issue(ctx: Ctx, o: { partyId: string; date: string; note: string; book: Book; chPercent: number; godownId: string; lines: InLine[]; parentId?: string | null; idem?: string | null; purchase?: boolean; stockLines?: { variantId: string; qty: number }[]; x?: Extra }): Promise<string> {
    this.checkLines(o.lines);
    if (!o.purchase) o = { ...o, lines: await this.applySlabs(o.lines) };
    if ((o.book === "ch" || o.chPercent > 0) && !ctx.ch) throw new ForbiddenException("The CH book needs the CH right");
    if (o.book === "ch" && o.chPercent > 0) throw new BadRequestException("A CH bill cannot also be split");
    const party = await this.party(o.partyId);
    if (o.purchase && !party.is_vendor) throw new BadRequestException("Choose a party marked as a supplier");
    const kind = o.purchase ? "bill" : "invoice";
    const x = o.x ?? {};
    const { intra, place } = await this.intra(party, x.placeOfSupply);
    const toStock = o.stockLines ?? o.lines; // a bill made from a purchase order only takes in the goods not yet received
    const stockDoc = toStock.length ? await this.stock.postSale(o.purchase ? "purchase" : "sale", ctx.userId, o.godownId, toStock, o.purchase ? "Purchase" : "Sale") : null;
    const base = { partyId: o.partyId, date: o.date, intra, place, note: o.note, godownId: o.godownId, dueDays: party.credit_days, parentId: o.parentId ?? null, x };
    if (o.book === "ch") return this.insertDoc(ctx, { ...base, kind, book: "ch", status: "confirmed", stockDocId: stockDoc, idem: o.idem, lines: o.lines.map((l) => ({ ...l, taxPct: 0 })) });
    if (o.chPercent <= 0) return this.insertDoc(ctx, { ...base, kind, book: "gst", status: "confirmed", stockDocId: stockDoc, idem: o.idem, lines: o.lines });
    const gstLines: InLine[] = [], chLines: InLine[] = [];
    for (const l of o.lines) {
      const s = splitAmount(lineTaxable(l), o.chPercent);
      gstLines.push({ ...l, taxable: s.gst, rate: r4(s.gst / l.qty), discPct: 0 });
      chLines.push({ ...l, taxable: s.ch, rate: r4(s.ch / l.qty), taxPct: 0, discPct: 0 });
    }
    const gst = await this.insertDoc(ctx, { ...base, kind, book: "gst", status: "confirmed", stockDocId: stockDoc, chPercent: o.chPercent, idem: o.idem, lines: gstLines });
    const ch = await this.insertDoc(ctx, { ...base, x: { ...x, agentId: null, agentCommissionPct: 0 }, kind, book: "ch", status: "confirmed", chPercent: o.chPercent, pairId: gst, lines: chLines });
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

  async createInvoice(ctx: Ctx, key: string | undefined, b: { partyId: string; date?: string; note: string; book: Book; chPercent: number; godownId: string; lines: InLine[] } & Extra): Promise<SalesDoc> {
    const id = await this.idempotent(ctx, key, () => this.issue(ctx, { ...b, date: b.date ?? this.today(), idem: key, x: b }));
    return this.get(id, ctx);
  }

  private async makeBill(ctx: Ctx, key: string | undefined, b: { partyId: string; date?: string; note: string; book: Book; chPercent: number; godownId: string; vendorBillNo: string; lines: InLine[]; stockLines?: { variantId: string; qty: number }[] } & Extra): Promise<string> {
    const vbn = (b.vendorBillNo ?? "").trim();
    if (vbn) {
      const dup = await this.db.one<{ number: string }>("SELECT number FROM sales_docs WHERE kind = 'bill' AND party_id = $1 AND status <> 'cancelled' AND lower(btrim(vendor_bill_no)) = lower($2) LIMIT 1", [b.partyId, vbn]);
      if (dup) throw new ConflictException(`This supplier's bill number ${vbn} is already entered as ${dup.number}. Entering it twice would claim the tax credit twice.`);
    }
    let stockLines = b.stockLines;
    const po = b.purchaseOrderId ? await this.db.one<{ party_id: string; status: string }>("SELECT party_id, status FROM purchase_orders WHERE id = $1 FOR UPDATE", [b.purchaseOrderId]) : null;
    const rows = po ? await this.db.q<{ variantId: string; ordered: number; received: number; billed: number }>(`SELECT variant_id AS "variantId", qty::float8 AS ordered, received_qty::float8 AS received, billed_qty::float8 AS billed FROM purchase_order_lines WHERE po_id = $1`, [b.purchaseOrderId]) : [];
    if (b.purchaseOrderId) {
      if (!po) throw new BadRequestException("Unknown purchase order");
      if (po.party_id !== b.partyId) throw new BadRequestException("That purchase order is for another supplier");
      if (po.status === "cancelled" || po.status === "draft" || (rows.length && rows.every((r) => r.billed >= r.ordered))) throw new ConflictException("That purchase order is already billed, cancelled or not placed");
      // goods already received on this order are in stock: the bill covers them without taking them in again
      stockLines = b.lines.map((l) => { const r = rows.find((x) => x.variantId === l.variantId); return { variantId: l.variantId, qty: roundQty(l.qty - (r ? Math.min(l.qty, Math.max(0, roundQty(r.received - r.billed))) : 0)) }; }).filter((l) => l.qty > 0);
    }
    // Stock is valued at what was paid: each product's cost becomes the weighted average of what is on hand and what this bill brings in.
    const costing = (stockLines ?? b.lines).filter((l) => l.qty > 0);
    const avg = await this.db.q<{ pid: string; cost: number; onhand: number }>(`SELECT p.id AS pid, p.cost::float8 AS cost, CASE WHEN p.track_stock THEN coalesce((SELECT sum(sl.qty) FROM stock_levels sl JOIN product_variants v2 ON v2.id = sl.variant_id WHERE v2.product_id = p.id), 0) ELSE 0 END::float8 AS onhand
        FROM products p WHERE p.id IN (SELECT product_id FROM product_variants WHERE id = ANY($1::uuid[])) AND NOT p.is_service`, [costing.map((l) => l.variantId)]);
    if (avg.length && b.book === "gst") {
      const vp = await this.db.q<{ id: string; pid: string }>("SELECT id, product_id AS pid FROM product_variants WHERE id = ANY($1::uuid[])", [costing.map((l) => l.variantId)]);
      for (const p of avg) {
        let q = 0, v = 0;
        for (const l of b.lines) { if (vp.find((x) => x.id === l.variantId)?.pid !== p.pid) continue; const sq = costing.find((c) => c.variantId === l.variantId)?.qty ?? 0; q += sq; v += sq * l.rate * (1 - (l.discPct ?? 0) / 100); }
        if (q <= 0) continue;
        const next = p.onhand > 0 && p.cost > 0 ? (p.onhand * p.cost + v) / (p.onhand + q) : v / q;
        await this.db.q("UPDATE products SET cost = $2 WHERE id = $1", [p.pid, Math.round(next * 100) / 100]);
      }
    }
    const bill = await this.issue(ctx, { ...b, date: b.date ?? this.today(), idem: key, purchase: true, stockLines, x: b });
    if (b.purchaseOrderId) {
      for (const l of b.lines) {
        const r = rows.find((x) => x.variantId === l.variantId);
        if (!r) continue;
        const stocked = stockLines!.find((x) => x.variantId === l.variantId)?.qty ?? 0;
        await this.db.q("UPDATE purchase_order_lines SET received_qty = received_qty + least($3::numeric, qty - received_qty), billed_qty = billed_qty + least($4::numeric, qty - billed_qty) WHERE po_id = $1 AND variant_id = $2", [b.purchaseOrderId, l.variantId, stocked, l.qty]);
      }
      await this.db.q("UPDATE purchase_orders SET status = CASE WHEN (SELECT bool_and(received_qty = qty) FROM purchase_order_lines WHERE po_id = $1) THEN 'received' ELSE 'part_received' END, bill_id = $2 WHERE id = $1", [b.purchaseOrderId, bill]);
    }
    return bill;
  }

  async createBill(ctx: Ctx, key: string | undefined, b: { partyId: string; date?: string; note: string; book: Book; chPercent: number; godownId: string; vendorBillNo: string; lines: InLine[]; stockLines?: { variantId: string; qty: number }[] } & Extra): Promise<SalesDoc> {
    return this.get(await this.idempotent(ctx, key, () => this.makeBill(ctx, key, b)), ctx);
  }

  /** Why a saved invoice or purchase bill can no longer be changed, in words for the person who asks; null when it can. */
  async editBlock(id: string): Promise<string | null> {
    const d = await this.db.one<{ status: string; noteType: string; date: string; pairId: string | null; pair: string | null; child: string | null; childKind: string | null; eway: string | null; irn: boolean }>(
      `SELECT d.status, d.note_type AS "noteType", to_char(d.doc_date, 'YYYY-MM-DD') AS date, d.pair_id AS "pairId", (SELECT x.status FROM sales_docs x WHERE x.id = d.pair_id) AS pair, c.number AS child, c.kind AS "childKind",
              (SELECT CASE WHEN w.status = 'draft' THEN 'draft' ELSE 'made' END FROM eway_bills w WHERE w.doc_id = d.id AND w.status <> 'cancelled' LIMIT 1) AS eway,
              EXISTS (SELECT 1 FROM einvoice_requests e WHERE e.doc_id = d.id AND e.status = 'done') AS irn
       FROM sales_docs d LEFT JOIN LATERAL (SELECT number, kind FROM sales_docs k WHERE k.parent_id = d.id AND k.status <> 'cancelled' ORDER BY k.created_at LIMIT 1) c ON TRUE WHERE d.id = $1`, [id]);
    if (!d) throw new NotFoundException();
    if (d.status !== "confirmed") return "This bill is cancelled, so it cannot be changed.";
    if (d.noteType === "debit") return "This is an extra charge added to another bill, so it cannot be changed. Cancel it and make it again.";
    if (d.pairId && d.pair !== "cancelled") return "This sale was saved as two bills together, so it cannot be changed. Cancel it and make it again.";
    if (d.child) return `${{ credit_note: "Sale return", debit_note: "Purchase return" }[d.childKind ?? ""] ?? "Extra charge"} ${d.child} was made against this bill. Cancel it first, then change the bill.`;
    if (d.irn) return "This bill has an e-invoice, so the government already has it as it is. To correct it, make a sale return, or cancel the e-invoice first.";
    if (d.eway) return d.eway === "draft" ? "An e-way bill was started for this bill. Delete the e-way bill first, then change the bill and make it again." : "This bill has an e-way bill, so the government already has it as it is. Cancel the e-way bill first, then change the bill.";
    const till = (await this.company.get()).booksLockedTill;
    if (till && d.date <= till) return `Your books are locked till ${till.split("-").reverse().join("/")}, so bills up to that date stay as they are. To correct this one, make a sale return, or change the lock date in Settings, Company.`;
    return null;
  }

  /** Correct a saved invoice or purchase bill. Its number and the money recorded on it stay; stock, tax, balance, product cost and agent commission follow the new figures, all in one step. */
  async editBill(ctx: Ctx, id: string, kind: "invoice" | "bill", b: { partyId: string; date?: string; note: string; book: Book; chPercent: number; godownId: string; vendorBillNo?: string; lines: InLine[] } & Extra): Promise<SalesDoc> {
    this.checkLines(b.lines);
    const bill = kind === "bill";
    // Parties before the bill: the same order a receipt takes them in, so a payment saved at this moment waits its turn.
    const now0 = await this.db.one<{ p: string }>("SELECT party_id AS p FROM sales_docs WHERE id = $1 AND kind = $2", [id, kind]);
    if (!now0) throw new NotFoundException();
    await this.db.q("SELECT 1 FROM parties WHERE id = ANY($1::uuid[]) ORDER BY id FOR NO KEY UPDATE", [[now0.p, b.partyId]]);
    const d = (await this.db.one<{ book: Book; number: string; party: string; partyName: string; date: string; total: number; subtotal: number; note: string; stockDoc: string | null; godown: string | null; parent: string | null; place: string | null; agent: string | null; agentPct: number; terms: number | null; transporter: string | null; lr: string; vbn: string; bundles: DocBundle[] }>(
      `SELECT d.book, d.number, d.party_id AS party, p.name AS "partyName", to_char(d.doc_date, 'YYYY-MM-DD') AS date, d.total::float8 AS total, d.subtotal::float8 AS subtotal, d.note, d.stock_doc_id AS "stockDoc", d.godown_id AS godown, d.parent_id AS parent, d.place_of_supply AS place,
              d.agent_id AS agent, d.agent_commission_pct::float8 AS "agentPct", d.terms_days AS terms, d.transporter_id AS transporter, d.lr_no AS lr, d.vendor_bill_no AS vbn, d.bundles FROM sales_docs d JOIN parties p ON p.id = d.party_id WHERE d.id = $1 FOR NO KEY UPDATE OF d`, [id]))!;
    if (d.party !== now0.p) throw new ConflictException("Someone else changed this bill just now. Open it again.");
    const why = await this.editBlock(id);
    if (why) throw new ConflictException(why);
    if (d.book === "ch" && !ctx.chManager) throw new ForbiddenException("Only a CH manager can change a CH bill");
    if (b.book !== d.book || b.chPercent > 0) throw new BadRequestException("A saved bill stays in its own book. Cancel it and make a new one instead.");

    const date = b.date ?? d.date, co = await this.company.get();
    if (co.booksLockedTill && date <= co.booksLockedTill) throw new ConflictException(`Your books are locked till ${co.booksLockedTill.split("-").reverse().join("/")}. Choose a later date.`);
    const fy = (x: string) => financialYear(new Date(`${x}T00:00:00Z`), co.fyStartMonth);
    if (fy(date) !== fy(d.date)) throw new BadRequestException(`Bill ${d.number} belongs to the year 20${fy(d.date)}. For a date in another year, cancel it and make a new bill.`);

    const party = await this.party(b.partyId), moved = b.partyId !== d.party;
    if (bill && !party.is_vendor) throw new BadRequestException("Choose a party marked as a supplier");
    const old = await this.db.q<InLine>(`SELECT variant_id AS "variantId", qty::float8 AS qty, rate::float8 AS rate, tax_pct::float8 AS "taxPct", disc_pct::float8 AS "discPct", stocked FROM sales_lines WHERE doc_id = $1 ORDER BY sort`, [id]);
    const lines = (bill ? b.lines : await this.applySlabs(b.lines)).map((l) => (d.book === "ch" ? { ...l, taxPct: 0, cessPct: 0 } : l));
    const qtyOf = (ls: InLine[], v: string) => ls.find((l) => l.variantId === v)?.qty ?? 0;
    const ids = [...new Set([...old, ...lines].map((l) => l.variantId))], otherGodown = !!d.godown && b.godownId !== d.godown;
    // An item whose quantity stays keeps what it did to stock, whatever the product is set to now.
    if (!bill && !otherGodown) for (const l of lines) { const o = old.find((k) => k.variantId === l.variantId); if (o?.qty === l.qty) l.stocked = o.stocked; }
    const goodsChanged = otherGodown || ids.some((v) => qtyOf(old, v) !== qtyOf(lines, v));

    if (bill) {
      const vbn = (b.vendorBillNo ?? "").trim();
      const dup = vbn ? await this.db.one<{ number: string }>("SELECT number FROM sales_docs WHERE kind = 'bill' AND id <> $3 AND party_id = $1 AND status <> 'cancelled' AND lower(btrim(vendor_bill_no)) = lower($2) LIMIT 1", [b.partyId, vbn, id]) : undefined;
      if (dup) throw new ConflictException(`This supplier's bill number ${vbn} is already entered as ${dup.number}. Entering it twice would claim the tax credit twice.`);
      if (goodsChanged || moved) {
        // The order remembers what was received and billed, and goods received earlier came in without this bill: neither can follow a new quantity.
        const po = await this.db.one<{ number: string }>("SELECT number FROM purchase_orders WHERE bill_id = $1 OR (party_id = $2 AND 'From ' || number = $3) LIMIT 1", [id, d.party, d.note]);
        const took = await this.db.q<{ v: string; q: number }>("SELECT variant_id AS v, sum(abs(qty))::float8 AS q FROM stock_moves WHERE doc_id = $1 AND variant_id IS NOT NULL GROUP BY variant_id", [d.stockDoc]);
        const goods = new Set((await this.db.q<{ id: string }>("SELECT v.id FROM product_variants v JOIN products p ON p.id = v.product_id WHERE v.id = ANY($1::uuid[]) AND NOT p.is_service", [ids])).map((x) => x.id));
        if (po || old.some((l) => l.stocked && goods.has(l.variantId) && roundQty(l.qty - (took.find((t) => t.v === l.variantId)?.q ?? 0)) !== 0))
          throw new ConflictException(`This bill was made from a purchase order${po ? ` (${po.number})` : ""}, so its supplier, items and quantities stay the same. The price, discount and date can be changed.`);
      }
    } else {
      if (moved && d.parent) throw new ConflictException("This bill was made from an order, so its customer stays the same. Cancel it and make a new one for another customer.");
      const dc = moved || goodsChanged ? await this.db.one<{ number: string }>("SELECT number FROM delivery_challans WHERE doc_id = $1 AND status = 'open' LIMIT 1", [id]) : undefined;
      if (dc) throw new ConflictException(`Delivery challan ${dc.number} was made for this bill. Cancel the challan first to change the customer or the items.`);
    }

    // Money already recorded stays on the bill, so it moves to the new customer with it. A receipt that also paid something else cannot be on two customers.
    const pays = await this.db.q<{ id: string; number: string; kind: string; adv: number; others: number }>(
      `SELECT p.id, p.number, p.kind, p.advance_left::float8 AS adv, (SELECT count(*)::int FROM payment_allocations o WHERE o.payment_id = p.id AND o.invoice_id IS DISTINCT FROM $1::uuid) AS others
       FROM payments p WHERE p.status = 'confirmed' AND EXISTS (SELECT 1 FROM payment_allocations a WHERE a.payment_id = p.id AND a.invoice_id = $1) ORDER BY p.pay_date DESC, p.created_at DESC FOR UPDATE OF p`, [id]);
    if (moved) {
      const shared = pays.find((p) => p.others > 0 || p.adv > 0);
      if (shared) throw new ConflictException(`${shared.kind === "receipt" ? "Receipt" : "Payment"} ${shared.number} also has money of ${d.partyName} that is not for this bill, so the ${bill ? "supplier" : "customer"} cannot be changed. Cancel that ${shared.kind === "receipt" ? "receipt" : "payment"} first.`);
      for (const p of pays) {
        await this.db.q("UPDATE payments SET party_id = $2 WHERE id = $1", [p.id, b.partyId]);
        await this.audit.log(ctx.teamId, ctx.userId, "edit", "payment", p.id, `Moved with bill ${d.number}`, d.book);
      }
    }

    // Stock: what the bill moved before is put back and the new goods are moved, only for the items that changed.
    const pick = (ls: InLine[]) => ls.filter((l) => l.stocked !== false).filter((l) => bill || otherGodown || qtyOf(old, l.variantId) !== qtyOf(lines, l.variantId)).map((l) => ({ variantId: l.variantId, qty: l.qty }));
    let stockDoc = d.stockDoc;
    const before = new Map<string, number>();
    const priceOf = (l?: InLine) => (l ? l.rate * (1 - (l.discPct ?? 0) / 100) : 0);
    const recost = bill && d.book === "gst" && ids.some((v) => { const o = old.find((l) => l.variantId === v), x = lines.find((l) => l.variantId === v); return o?.qty !== x?.qty || priceOf(o) !== priceOf(x); });
    const onHand = () => this.db.q<{ pid: string; cost: number; q: number; vs: string[] }>(`SELECT p.id AS pid, p.cost::float8 AS cost, CASE WHEN p.track_stock THEN coalesce((SELECT sum(sl.qty) FROM stock_levels sl JOIN product_variants v2 ON v2.id = sl.variant_id WHERE v2.product_id = p.id), 0) ELSE 0 END::float8 AS q,
        (SELECT array_agg(v.id::text) FROM product_variants v WHERE v.product_id = p.id AND v.id = ANY($1::uuid[])) AS vs FROM products p WHERE NOT p.is_service AND p.id IN (SELECT product_id FROM product_variants WHERE id = ANY($1::uuid[]))`, [ids]);
    if (recost) for (const p of await onHand()) before.set(p.pid, p.q);
    if (goodsChanged) {
      const note = `${bill ? "Purchase bill" : "Bill"} ${d.number} changed`, was = pick(old), will = pick(lines);
      if (bill) {
        // In first, then out, so goods that stay on the bill are never seen as missing for a moment.
        stockDoc = await this.stock.postSale("purchase", ctx.userId, b.godownId, will, note);
        try { if (d.godown && d.stockDoc) await this.stock.postSale("purchase_return", ctx.userId, d.godown, was, note, true); } catch (e) {
          const m = e instanceof BadRequestException ? /^Not enough stock(?: of (.+?))?: /.exec(e.message) : null;
          if (m) throw new BadRequestException(`${m[1] ? `Some of ${m[1].replace(/, $/, "")}` : "Some of these goods"} from this bill ${m[1] ? "is" : "are"} already sold or moved, so the bill cannot be lowered that much.`);
          throw e;
        }
      } else {
        if (d.godown && d.stockDoc && was.length) await this.stock.postSale("return", ctx.userId, d.godown, was, note, true);
        const out = will.length ? await this.stock.postSale("sale", ctx.userId, b.godownId, will, note) : null;
        stockDoc = d.stockDoc ?? out;
      }
    }
    if (recost) for (const p of await onHand()) {
      const sum = (ls: InLine[]) => ls.filter((l) => p.vs.includes(l.variantId)).reduce((a, l) => ({ q: a.q + l.qty, v: a.v + l.qty * priceOf(l) }), { q: 0, v: 0 }), o = sum(old), x = sum(lines);
      const cost = costAfterEdit({ cost: p.cost, before: before.get(p.pid) ?? 0, after: p.q, oldQty: o.q, oldRate: o.q ? o.v / o.q : 0, newQty: x.q, newRate: x.q ? x.v / x.q : 0 });
      if (cost !== p.cost) await this.db.q("UPDATE products SET cost = $2 WHERE id = $1", [p.pid, cost]);
    }

    // The bill itself. An agent or transporter archived since stays on it; a new one must be active.
    const { intra, place } = await this.intra(party, b.placeOfSupply === undefined && !moved ? d.place : b.placeOfSupply);
    const sameAgent = !!b.agentId && b.agentId === d.agent, sameTransport = !!b.transporterId && b.transporterId === d.transporter;
    const ppl = await this.people({ ...b, agentId: sameAgent ? null : b.agentId, transporterId: sameTransport ? null : b.transporterId }, bill ? undefined : b.partyId);
    const agentId = sameAgent ? d.agent : ppl.agentId, agentPct = sameAgent ? b.agentCommissionPct ?? d.agentPct : ppl.commission, transporterId = sameTransport ? d.transporter : ppl.transporterId;
    const tcsPct = b.tcsPct ?? 0, charges = b.charges ?? [], terms = b.termsDays ?? (moved ? null : d.terms);
    const t = computeTotals([...lines, ...chargeLines(charges, d.book)], { book: d.book, intra, tcsPct });
    const due = new Date(Date.parse(date) + (terms ?? party.credit_days) * 86400000).toISOString().slice(0, 10);
    await this.db.q(`UPDATE sales_docs SET party_id = $2, doc_date = $3, due_date = $4, place_of_supply = $5, stock_doc_id = $6, godown_id = $7, note = $8, subtotal = $9, cgst = $10, sgst = $11, igst = $12, round_off = $13, total = $14, agent_id = $15, agent_commission_pct = $16, terms_days = $17,
        transporter_id = $18, lr_no = $19, cess = $20, tcs_pct = $21, tcs = $22, charges = $23::jsonb, supply_type = $24, reverse_charge = $25, bundles = $26::jsonb, vendor_bill_no = coalesce($27, vendor_bill_no), vendor_bill_date = CASE WHEN $28::boolean THEN $29::date ELSE vendor_bill_date END,
        ship_to = CASE WHEN $30::boolean THEN $31::jsonb WHEN party_id <> $2 THEN NULL ELSE ship_to END WHERE id = $1`,
      [id, b.partyId, date, due, place, stockDoc, b.godownId, b.note, t.subtotal, t.cgst, t.sgst, t.igst, t.roundOff, t.total, agentId, agentPct, terms, transporterId, b.lrNo ?? "", t.cess, tcsPct, t.tcs, JSON.stringify(charges), b.supplyType ?? "regular", !!b.reverseCharge,
        JSON.stringify(fitBundles(b.bundles ?? d.bundles, lines)), bill ? (b.vendorBillNo ?? "").trim() : null, b.vendorBillDate !== undefined, b.vendorBillDate ?? null, !bill && b.shipTo !== undefined, bill ? null : shipJson(b.shipTo)]);
    await this.db.q("DELETE FROM sales_lines WHERE doc_id = $1", [id]);
    await this.insertLines(ctx, id, d.book, lines, intra);

    // More money on the bill than it is worth now: the extra (latest payment first) becomes the party's advance.
    const allocs = await this.db.q<{ id: string; pay: string; amount: number }>("SELECT a.id, a.payment_id AS pay, a.amount::float8 AS amount FROM payment_allocations a JOIN payments p ON p.id = a.payment_id WHERE a.invoice_id = $1 AND p.status = 'confirmed' ORDER BY p.pay_date DESC, p.created_at DESC", [id]);
    let extra = r2(allocs.reduce((a, x) => a + x.amount, 0) - t.total);
    for (const a of allocs) {
      if (extra <= 0) break;
      const cut = r2(Math.min(extra, a.amount)); extra = r2(extra - cut); a.amount = r2(a.amount - cut);
      await this.db.q(a.amount > 0 ? "UPDATE payment_allocations SET amount = $2 WHERE id = $1" : "DELETE FROM payment_allocations WHERE id = $1 AND $2::numeric <= 0", [a.id, a.amount]);
      await this.db.q("UPDATE payments SET advance_left = advance_left + $2 WHERE id = $1", [a.pay, cut]);
    }

    const labels = new Map((await this.db.q<{ id: string; name: string }>("SELECT v.id, p.name || coalesce(' ' || c.name, '') || CASE WHEN (SELECT count(*) FROM product_variants x WHERE x.product_id = p.id) > 1 THEN ' ' || s.name ELSE '' END AS name FROM product_variants v JOIN products p ON p.id = v.product_id JOIN sizes s ON s.id = v.size_id LEFT JOIN colours c ON c.id = v.colour_id WHERE v.id = ANY($1::uuid[])", [ids])).map((x) => [x.id, x.name]));
    const items = lineChanges(old, lines, (v) => labels.get(v) ?? "Item");
    // The agent earns on what was paid, at the bill's own figures: taken back and counted again when those changed.
    if (!bill && allocs.length && (moved || items.length || t.total !== d.total || t.subtotal !== d.subtotal || agentId !== d.agent || agentPct !== d.agentPct)) {
      for (const a of allocs) {
        await this.commission.reverseForPayment(ctx.teamId, a.pay, "Bill changed", [id]);
        if (a.amount > 0) await this.commission.earnOnAllocation(ctx.teamId, a.pay, id, a.amount, this.today());
      }
    }
    // An order this bill was made from: what is still to be sent follows the new quantities.
    if (!bill && d.parent && goodsChanged) {
      const sent = await this.dispatchedBy(d.parent), want = await this.db.q<{ v: string; q: number }>("SELECT variant_id AS v, qty::float8 AS q FROM sales_lines WHERE doc_id = $1", [d.parent]);
      const all = want.every((l) => roundQty(l.q - (sent.get(l.v) ?? 0)) <= 0);
      await this.db.q(all ? "UPDATE sales_docs SET status = 'invoiced', fulfil_status = 'delivered' WHERE id = $1 AND kind = 'order' AND status = 'confirmed'" : "UPDATE sales_docs SET status = 'confirmed', fulfil_status = 'ready' WHERE id = $1 AND kind = 'order' AND status = 'invoiced'", [d.parent]);
    }

    const day = (x: string) => x.split("-").reverse().join("/");
    const said = [t.total !== d.total ? `Total ${rupee(d.total)} → ${rupee(t.total)}` : "", moved ? `${bill ? "Supplier" : "Customer"} ${d.partyName} → ${(await this.db.one<{ n: string }>("SELECT name AS n FROM parties WHERE id = $1", [b.partyId]))!.n}` : "", date !== d.date ? `Date ${day(d.date)} → ${day(date)}` : "", ...items].filter(Boolean);
    await this.audit.log(ctx.teamId, ctx.userId, "edit", kind, id, said.join("; ") || "Other details", d.book);
    return this.get(id, ctx);
  }

  /** Transporter, LR number, vehicle and dispatch date can be added or corrected after the invoice is made (the LR often arrives later). A made e-way bill with those blank picks them up. */
  async dispatch(ctx: Ctx, id: string, b: { transporterId?: string | null; lrNo: string; vehicleNo: string; dispatchedOn?: string | null; note?: string; bales?: number; freightTerms?: string; shipTo?: ShipTo | null }): Promise<SalesDoc> {
    const d = await this.db.one<{ kind: DocKind; status: string }>("SELECT kind, status FROM sales_docs WHERE id = $1 FOR UPDATE", [id]);
    if (!d) throw new NotFoundException();
    if ((d.kind !== "invoice" && d.kind !== "order") || d.status === "cancelled" || d.status === "draft") throw new ConflictException("Dispatch details can be set on a confirmed bill or order");
    if (b.transporterId && !(await this.db.one("SELECT 1 FROM parties WHERE id = $1 AND is_transporter AND NOT archived", [b.transporterId]))) throw new BadRequestException("Choose a party marked as a transporter");
    await this.db.q("UPDATE sales_docs SET transporter_id = $2, lr_no = $3, vehicle_no = $4, dispatched_on = $5, note = coalesce($6, note), bales = coalesce($7, bales), freight_terms = coalesce($8, freight_terms), ship_to = CASE WHEN $9::boolean THEN $10::jsonb ELSE ship_to END WHERE id = $1", [id, b.transporterId ?? null, b.lrNo, b.vehicleNo, b.dispatchedOn ?? null, b.note ?? null, b.bales ?? null, b.freightTerms ?? null, b.shipTo !== undefined, shipJson(b.shipTo)]);
    await this.db.q(`UPDATE eway_bills SET trans_doc_no = CASE WHEN trans_doc_no = '' THEN $2 ELSE trans_doc_no END, transporter_id = coalesce(transporter_id, $3), vehicle_no = CASE WHEN vehicle_no = '' THEN $4 ELSE vehicle_no END WHERE doc_id = $1 AND status <> 'cancelled' AND bill_no = ''`, [id, b.lrNo, b.transporterId ?? null, b.vehicleNo]);
    await this.audit.log(ctx.teamId, ctx.userId, "dispatch", d.kind, id, `${b.lrNo} ${b.vehicleNo}`.trim(), "gst");
    return this.get(id, ctx);
  }

  /** Metres promised on open sales orders and not yet invoiced, per item (optionally leaving one order out). */
  async committed(variantIds: string[], exceptOrder?: string): Promise<Map<string, number>> {
    if (!variantIds.length) return new Map();
    const rows = await this.db.q<{ v: string; q: number }>(`SELECT l.variant_id AS v, sum(l.qty - coalesce((SELECT sum(il.qty) FROM sales_lines il JOIN sales_docs i ON i.id = il.doc_id WHERE i.parent_id = o.id AND i.kind = 'invoice' AND i.status <> 'cancelled' AND il.variant_id = l.variant_id), 0))::float8 AS q
      FROM sales_lines l JOIN sales_docs o ON o.id = l.doc_id WHERE o.kind = 'order' AND o.status = 'confirmed' AND l.variant_id = ANY($1) AND ($2::uuid IS NULL OR o.id <> $2) GROUP BY l.variant_id`, [variantIds, exceptOrder ?? null]);
    return new Map(rows.map((r) => [r.v, Math.max(0, r.q)]));
  }

  /** Quantity per item already invoiced from an order (cancelled invoices do not count). */
  private async dispatchedBy(orderId: string): Promise<Map<string, number>> {
    const rows = await this.db.q<{ variantId: string; q: number }>("SELECT l.variant_id AS \"variantId\", sum(l.qty)::float8 AS q FROM sales_lines l JOIN sales_docs c ON c.id = l.doc_id WHERE c.parent_id = $1 AND c.kind = 'invoice' AND c.status <> 'cancelled' GROUP BY l.variant_id", [orderId]);
    return new Map(rows.map((r) => [r.variantId, r.q]));
  }

  async convert(ctx: Ctx, id: string, key: string | undefined, b: { godownId?: string; date?: string; shipTo?: ShipTo | null; lines?: { variantId: string; qty: number }[] }): Promise<SalesDoc> {
    if (key) { // a retried request (the first answer was lost) returns the document it already made, never a 409
      await this.db.q("SELECT pg_advisory_xact_lock(hashtext($1))", [`${ctx.teamId}:${key}`]);
      const seen = await this.db.one<{ id: string }>("SELECT id FROM sales_docs WHERE idem_key = $1", [key]);
      if (seen) return this.get(seen.id, ctx);
    }
    const d = await this.db.one<{ kind: DocKind; status: string; party_id: string; note: string; ch_percent: number; agent_id: string | null; agent_commission_pct: number; terms_days: number | null; transporter_id: string | null; lr_no: string; place: string | null; bundles: DocBundle[]; ship_to: ShipTo | null }>(
      "SELECT kind, status, party_id, note, ship_to, ch_percent::float8, agent_id, agent_commission_pct::float8, terms_days, transporter_id, lr_no, place_of_supply AS place, bundles FROM sales_docs WHERE id = $1 FOR UPDATE", [id]);
    if (!d) throw new NotFoundException();
    const lines = await this.db.q<InLine>(`SELECT variant_id AS "variantId", qty::float8 AS qty, rate::float8 AS rate, tax_pct::float8 AS "taxPct", disc_pct::float8 AS "discPct" FROM sales_lines WHERE doc_id = $1 ORDER BY sort`, [id]);
    const x: Extra = { agentId: d.agent_id, agentCommissionPct: d.agent_id ? d.agent_commission_pct : undefined, termsDays: d.terms_days ?? undefined, transporterId: d.transporter_id, lrNo: d.lr_no, placeOfSupply: d.place, bundles: d.bundles, shipTo: b.shipTo === undefined ? d.ship_to : b.shipTo };
    if (d.kind === "quotation" && d.status === "draft") {
      const party = await this.party(d.party_id);
      const { intra, place } = await this.intra(party, d.place);
      const order = await this.insertDoc(ctx, { kind: "order", book: "gst", status: "confirmed", partyId: d.party_id, date: b.date ?? this.today(), intra, place, chPercent: d.ch_percent, parentId: id, note: d.note, lines, x, idem: key });
      await this.db.q("UPDATE sales_docs SET status = 'converted' WHERE id = $1", [id]);
      return this.get(order, ctx);
    }
    if (d.kind === "order" && d.status === "confirmed") {
      if (!b.godownId) throw new BadRequestException("Choose the godown the goods leave from");
      const done = await this.dispatchedBy(id);
      const pending = lines.map((l) => ({ ...l, qty: roundQty(l.qty - (done.get(l.variantId) ?? 0)) })).filter((l) => l.qty > 0);
      if (!pending.length) throw new ConflictException("Everything on this order is already billed");
      let send = pending;
      if (b.lines?.length) {
        send = [];
        for (const w of b.lines) {
          const l = pending.find((x) => x.variantId === w.variantId);
          if (!l) throw new BadRequestException("That item is not pending on this order");
          if (w.qty > l.qty) throw new BadRequestException(`Only ${fmtQty(l.qty)} is still pending for that item`);
          send.push({ ...l, qty: w.qty });
        }
      }
      const inv = await this.idempotent(ctx, key, () => this.issue(ctx, { partyId: d.party_id, date: b.date ?? this.today(), note: d.note, book: "gst", chPercent: d.ch_percent, godownId: b.godownId!, lines: send, parentId: id, idem: key, x }));
      const left = (await this.dispatchedBy(id)); // includes the invoice just made
      const all = lines.every((l) => roundQty(l.qty - (left.get(l.variantId) ?? 0)) <= 0);
      await this.db.q(all ? "UPDATE sales_docs SET status = 'invoiced', fulfil_status = 'delivered' WHERE id = $1" : "UPDATE sales_docs SET fulfil_status = 'ready' WHERE id = $1", [id]);
      return this.get(inv, ctx);
    }
    throw new ConflictException("This document cannot be converted");
  }

  /** Orders move through to pack, ready to ship, delivered; invoicing an order marks it delivered. */
  async fulfil(ctx: Ctx, id: string, status: "to_pack" | "ready" | "delivered"): Promise<SalesDoc> {
    const d = await this.db.one<{ kind: DocKind; status: string }>("SELECT kind, status FROM sales_docs WHERE id = $1 FOR UPDATE", [id]);
    if (!d) throw new NotFoundException();
    if (d.kind !== "order" || d.status === "cancelled") throw new ConflictException("Only an open order has a packing status");
    await this.db.q("UPDATE sales_docs SET fulfil_status = $2 WHERE id = $1", [id, status]);
    return this.get(id, ctx);
  }

  /** What still depends on this document. Deleting is refused until each one is deleted or cancelled first. */
  async deleteCheck(id: string): Promise<{ blockers: { text: string; href: string }[]; notes: string[] }> {
    const d = await this.db.one<{ kind: DocKind; book: Book; status: string; pair_id: string | null; fulfil: string }>("SELECT kind, book, status, pair_id, fulfil_status AS fulfil FROM sales_docs WHERE id = $1", [id]);
    if (!d) throw new NotFoundException();
    const base: Record<DocKind, [string, string]> = { quotation: ["quotation", "/app/quotations"], order: ["order", "/app/sales-orders"], invoice: ["invoice", "/app/invoices"], bill: ["bill", "/app/vendor-bills"], credit_note: ["sale return", "/app/credit-notes"], debit_note: ["purchase return", "/app/debit-notes"] } as Record<DocKind, [string, string]>;
    const out: { text: string; href: string }[] = [], notes: string[] = [];
    if (d.kind === "order" && d.status === "confirmed" && d.fulfil === "delivered") out.push({ text: "This order is marked Delivered. Set it back to To pack (cancel the delivery) first.", href: `/app/sales-orders/${id}` });
    const kids = await this.db.q<{ id: string; kind: DocKind; number: string }>("SELECT id, kind, number FROM sales_docs WHERE parent_id = $1 AND status <> 'cancelled' ORDER BY created_at", [id]);
    for (const k of kids) { const [w, h] = base[k.kind]; out.push({ text: `The ${w} ${k.number} was made from this. Go there and ${k.kind === "debit_note" ? "cancel" : "delete"} it first.`, href: `${h}/${k.id}` }); }
    if (d.kind === "invoice" || d.kind === "bill") {
      const pays = await this.db.q<{ id: string; number: string; kind: string }>(`SELECT DISTINCT p.id, p.number, p.kind FROM payment_allocations a JOIN payments p ON p.team_id = a.team_id AND p.id = a.payment_id WHERE a.invoice_id = $1 AND p.status = 'confirmed'`, [id]);
      for (const p of pays) out.push({ text: `${p.kind === "receipt" ? "Receipt" : "Payment"} ${p.number} was recorded against this. Go there and cancel it first.`, href: `/app/payments/${p.id}` });
      if (d.book === "gst" && d.pair_id) {
        const pair = await this.db.one<{ id: string; number: string; status: string }>("SELECT id, number, status FROM sales_docs WHERE id = $1", [d.pair_id]);
        if (pair && pair.status !== "cancelled") out.push({ text: `The CH bill ${pair.number} goes with this. Go there and delete it first.`, href: `${base[d.kind][1]}/${pair.id}` });
      }
    }
    if (d.kind === "invoice") {
      // A generated e-way bill or e-invoice (IRN) is live on the GST portal: the owner cancels it there first (the portal allows 24 hours), then here. Anything not yet generated is cancelled with the invoice.
      const ews = await this.db.q<{ id: string; bill_no: string; status: string }>("SELECT id, bill_no, status FROM eway_bills WHERE doc_id = $1 AND status <> 'cancelled'", [id]);
      for (const w of ews) {
        if (w.status === "draft") notes.push("Its pending e-way bill will be cancelled too.");
        else out.push({ text: `e-Way bill ${w.bill_no} is still generated for this bill. Cancel the e-way bill first (the portal allows this only within 24 hours of generating it).`, href: `/app/e-way-bill/${w.id}` });
      }
      const eis = await this.db.q<{ status: string; irn: string }>("SELECT status, irn FROM einvoice_requests WHERE doc_id = $1 AND status IN ('queued','failed','done')", [id]);
      for (const e of eis) {
        if (e.status === "done") out.push({ text: `This bill has an IRN (${e.irn.slice(0, 12)}...). Cancel the IRN on the e-invoice portal (within 24 hours of generating it) and mark it cancelled on the e-Invoice page first.`, href: "/app/e-invoice" });
        else notes.push("Its e-invoice request will be cancelled too.");
      }
    }
    return { blockers: out, notes };
  }

  /** Everything one sale touched: the quotation it came from, its order, invoices (and CH pair) and the receipts recorded against them. */
  async undoPlan(id: string): Promise<UndoPlan & { _docs: { id: string; kind: DocKind; book: Book }[]; _pays: string[]; _keep: string[]; _money: string[] }> {
    const me = await this.db.one<{ id: string }>("SELECT id FROM sales_docs WHERE id = $1", [id]);
    if (!me) throw new NotFoundException();
    const tree = await this.db.q<{ id: string; kind: DocKind; book: Book; number: string; status: string }>(
      `WITH RECURSIVE up AS (SELECT id, parent_id, 0 AS n FROM sales_docs WHERE id = $1 UNION ALL SELECT d.id, d.parent_id, up.n + 1 FROM sales_docs d JOIN up ON d.id = up.parent_id WHERE up.n < 6),
       root AS (SELECT id FROM up WHERE parent_id IS NULL LIMIT 1),
       down AS (SELECT d.id FROM sales_docs d JOIN root ON d.id = root.id UNION SELECT c.id FROM sales_docs c JOIN down ON c.parent_id = down.id OR c.pair_id = down.id)
       SELECT d.id, d.kind, d.book, d.number, d.status FROM sales_docs d JOIN down ON d.id = down.id ORDER BY d.created_at`, [id]);
    const live = tree.filter((d) => d.status !== "cancelled");
    const money = live.filter((d) => d.kind === "invoice" || d.kind === "bill").map((d) => d.id);
    // A receipt used only by this sale is cancelled with it. One that also paid other bills (or kept an advance) stays: only its share of this sale is taken off.
    const pays = money.length ? await this.db.q<{ id: string; number: string; kind: string; amount: number; other: number; mine: number; adv: number }>(`SELECT p.id, p.number, p.kind, p.amount::float8 AS amount, (SELECT count(*)::int FROM payment_allocations x WHERE x.payment_id = p.id AND (x.invoice_id IS NULL OR x.invoice_id <> ALL($1::uuid[]))) AS other, (SELECT coalesce(sum(x.amount), 0)::float8 FROM payment_allocations x WHERE x.payment_id = p.id AND x.invoice_id = ANY($1::uuid[])) AS mine, p.advance_left::float8 AS adv FROM payments p WHERE p.status = 'confirmed' AND EXISTS (SELECT 1 FROM payment_allocations a WHERE a.payment_id = p.id AND a.invoice_id = ANY($1::uuid[]))`, [money]) : [];
    const keep = pays.filter((p) => p.other > 0 || p.adv > 0), drop = pays.filter((p) => !(p.other > 0 || p.adv > 0));
    const rank = (d: { kind: DocKind; book: Book }) => (d.kind === "credit_note" || d.kind === "debit_note" ? (d.book === "ch" ? -2 : -1) : d.kind === "invoice" || d.kind === "bill" ? (d.book === "ch" ? 0 : 1) : d.kind === "order" ? 2 : 3);
    const docs = [...live].sort((a, b) => rank(a) - rank(b));
    const label: Record<string, string> = { quotation: "Estimate", order: "Order", invoice: "Bill", bill: "Bill", credit_note: "Sale return", debit_note: "Purchase return" };
    const href: Record<string, string> = { quotation: "/app/quotations", order: "/app/sales-orders", invoice: "/app/invoices", bill: "/app/vendor-bills", credit_note: "/app/credit-notes", debit_note: "/app/debit-notes" };
    return {
      items: [...drop.map((p) => ({ label: p.kind === "receipt" ? "Receipt" : "Payment", detail: rupee(p.amount), number: p.number, href: `/app/payments/${p.id}` })), ...docs.map((d) => ({ label: label[d.kind] ?? d.kind, number: d.number, href: `${href[d.kind] ?? "/app"}/${d.id}` }))],
      stays: keep.map((p) => ({ label: p.kind === "receipt" ? "Receipt" : "Payment", number: p.number, href: `/app/payments/${p.id}`, text: `${rupee(p.mine)} of it was paid on this sale. The ${p.kind === "receipt" ? "receipt" : "payment"} itself is not cancelled${p.other > 0 ? ` (it also paid ${p.other} other bill${p.other > 1 ? "s" : ""}, which stay paid)` : ""}; that ${rupee(p.mine)} goes back to ${p.kind === "receipt" ? "the customer's" : "the supplier's"} advance.` })),
      _docs: docs, _pays: drop.map((p) => p.id), _keep: keep.map((p) => p.id), _money: money,
    };
  }

  async undoCheck(id: string): Promise<UndoPlan> { const { items, stays } = await this.undoPlan(id); return { items, stays }; }

  /** Cancel the whole chain for one sale, newest first, with one reason. Numbers stay in the books as Cancelled. */
  async undo(ctx: Ctx, id: string, reason: string, canPay: boolean): Promise<UndoPlan> {
    if (reason.trim().length < 3) throw new BadRequestException("Say why it is cancelled");
    const plan = await this.undoPlan(id);
    if ((plan._pays.length || plan._keep.length) && !canPay) throw new ForbiddenException("A receipt is part of this sale and you may not cancel receipts");
    for (const pid of plan._pays) await this.payments.cancel(ctx, pid, reason);
    for (const pid of plan._keep) await this.payments.detach(ctx, pid, plan._money, reason);
    for (const d of plan._docs) await this.cancel(ctx, d.id, reason, true);
    return { items: plan.items, stays: plan.stays };
  }

  async cancel(ctx: Ctx, id: string, reason: string, inChain = false): Promise<SalesDoc> {
    const d = await this.db.one<{ kind: DocKind; book: Book; status: string; pair_id: string | null; stock_doc_id: string | null; godown_id: string | null; parent_id: string | null }>(
      "SELECT kind, book, status, pair_id, stock_doc_id, godown_id, parent_id FROM sales_docs WHERE id = $1 FOR UPDATE", [id]);
    if (!d) throw new NotFoundException();
    if (d.status === "cancelled") throw new ConflictException("Already cancelled");
    if ((d.kind === "invoice" || d.kind === "bill" || d.kind === "credit_note" || d.kind === "debit_note") && reason.trim().length < 3) throw new BadRequestException("Say why it is cancelled");
    if (!reason.trim()) reason = "Cancelled";
    const dep = (await this.deleteCheck(id)).blockers[0];
    if (dep) throw new ConflictException(dep.text);
    const note = d.kind === "credit_note" || d.kind === "debit_note";
    if (d.kind === "invoice" || d.kind === "bill" || note) {
      if (d.book === "ch" && !ctx.chManager) throw new ForbiddenException("Only a CH manager can cancel a CH bill");
      if (d.book === "gst" && d.pair_id) {
        const pair = await this.db.one<{ status: string }>("SELECT status FROM sales_docs WHERE id = $1", [d.pair_id]);
        if (pair && pair.status !== "cancelled") throw new ConflictException("Cancel the CH bill first");
      }
      if (!note && await this.db.one("SELECT 1 FROM sales_docs WHERE parent_id = $1 AND kind IN ('credit_note','debit_note') AND status <> 'cancelled'", [id])) throw new ConflictException("This document has sale or purchase returns");
      if (d.stock_doc_id && d.godown_id) {
        const lines = d.kind === "bill"
          ? await this.db.q<{ variantId: string; qty: number }>(`SELECT variant_id AS "variantId", sum(abs(qty))::float8 AS qty FROM stock_moves WHERE doc_id = $1 AND variant_id IS NOT NULL GROUP BY variant_id`, [d.stock_doc_id]) // only what the bill took in (a bill from a purchase order may cover goods received earlier)
          : await this.db.q<{ variantId: string; qty: number }>(`SELECT variant_id AS "variantId", qty::float8 AS qty FROM sales_lines WHERE doc_id = $1 AND stocked`, [id]);
        // A cancelled invoice puts its goods back; a cancelled credit note takes the returned goods out again (and the other way round for bills and debit notes).
        const back = d.kind === "invoice" ? "return" : d.kind === "bill" ? "purchase_return" : d.kind === "credit_note" ? "sale" : "purchase";
        await this.stock.postSale(back, ctx.userId, d.godown_id, lines, `${note ? (d.kind === "credit_note" ? "Sale" : "Purchase") + " return" : "Bill"} cancelled`, true);
      }
      if (note) await this.db.q("DELETE FROM commission_entries WHERE credit_note_id = $1", [id]); // the commission taken back for this note comes back with it
      if (d.parent_id && !note) await this.db.q("UPDATE sales_docs SET status = 'confirmed', fulfil_status = 'to_pack' WHERE id = $1 AND kind = 'order' ", [d.parent_id]); // a cancelled invoice leaves its quantity pending on the order again
    } else if (!inChain && (d.status === "converted" || d.status === "invoiced")) throw new ConflictException("This document has already been used");
    await this.db.q("UPDATE sales_docs SET status = 'cancelled', cancel_reason = $2 WHERE id = $1", [id, reason]);
    if (d.kind === "invoice") {
      await this.db.q("UPDATE eway_bills SET status = 'cancelled', cancel_reason = 4, cancel_remarks = 'Bill cancelled' WHERE doc_id = $1 AND status = 'draft'", [id]);
      await this.db.q("UPDATE einvoice_requests SET status = 'cancelled' WHERE doc_id = $1 AND status IN ('queued','failed')", [id]);
    }
    // A quotation whose order was cancelled is open again: it can be converted again or deleted on its own.
    if (d.kind === "order" && d.parent_id) await this.db.q("UPDATE sales_docs SET status = 'draft' WHERE id = $1 AND kind = 'quotation' AND status = 'converted' AND NOT EXISTS (SELECT 1 FROM sales_docs o WHERE o.parent_id = $1 AND o.status <> 'cancelled')", [d.parent_id]);
    await this.audit.log(ctx.teamId, ctx.userId, "cancel", d.kind, id, reason, d.book);
    return this.get(id, ctx);
  }

  /** A credit note for a price only (rate difference or a discount after billing): no goods move. The value is spread over the invoice's tax rates so tax and GSTR-1 stay right. */
  async valueNote(ctx: Ctx, id: string, key: string | undefined, b: { type: "rate_difference" | "discount" | "debit"; amount: number; reason: string }): Promise<SalesDoc> {
    const out = await this.idempotent(ctx, key, async () => {
      const inv = await this.db.one<{ id: string; kind: DocKind; book: Book; status: string; pair_id: string | null; party_id: string; place: string | null; igst: number; subtotal: number }>(
        "SELECT id, kind, book, status, pair_id, party_id, place_of_supply AS place, igst::float8, subtotal::float8 FROM sales_docs WHERE id = $1 FOR UPDATE", [id]);
      if (!inv) throw new NotFoundException();
      if (inv.kind !== "invoice" || inv.status === "cancelled") throw new ConflictException("A price correction is made against an active bill");
      if (inv.pair_id) throw new ConflictException("This sale is split into two bills. Make the sale return by goods instead.");
      const lines = await this.db.q<{ variantId: string; taxPct: number; taxable: number }>(`SELECT variant_id AS "variantId", tax_pct::float8 AS "taxPct", taxable::float8 AS taxable FROM sales_lines WHERE doc_id = $1 ORDER BY sort`, [id]);
      const used = (await this.db.one<{ s: number }>("SELECT coalesce(sum(subtotal),0)::float8 AS s FROM sales_docs WHERE parent_id = $1 AND kind = 'credit_note' AND status <> 'cancelled'", [id]))!.s;
      if (b.type !== "debit" && b.amount > r2(inv.subtotal - used) + 0.001) throw new BadRequestException(`A sale return cannot be more than what is left on the bill (${r2(inv.subtotal - used)} before tax)`);
      const total = lines.reduce((a, l) => a + l.taxable, 0) || 1, out: InLine[] = [];
      let left = r2(b.amount);
      lines.forEach((l, n) => { const part = n === lines.length - 1 ? left : r2(b.amount * l.taxable / total); left = r2(left - part); if (part > 0) out.push({ variantId: l.variantId, qty: 1, rate: part, taxPct: l.taxPct, taxable: part }); });
      const party = await this.party(inv.party_id);
      const { intra, place } = await this.intra(party, null, { place: inv.place, inter: inv.igst > 0 });
      // An upward correction (rate rise, extra freight, interest) is a debit note under section 34: money owed by the customer, so it is an invoice-type document in the books and goes to GSTR-1 as a debit note.
      const note = await this.insertDoc(ctx, { kind: b.type === "debit" ? "invoice" : "credit_note", book: inv.book, status: "confirmed", partyId: inv.party_id, date: this.today(), intra, place, parentId: id, note: b.reason, lines: out });
      await this.db.q("UPDATE sales_docs SET note_type = $2 WHERE id = $1", [note, b.type]);
      await this.audit.log(ctx.teamId, ctx.userId, b.type === "debit" ? "debit_note" : "credit_note", "invoice", id, `${b.type === "discount" ? "Discount" : b.type === "debit" ? "Purchase return" : "Rate difference"}: ${b.reason}`, inv.book);
      return note;
    });
    return this.get(out, ctx);
  }

  async creditNote(ctx: Ctx, id: string, key: string | undefined, b: { reason: string; godownId?: string | null; lines: { variantId: string; qty: number }[] }): Promise<SalesDoc> {
    const out = await this.idempotent(ctx, key, async () => {
      this.checkLines(b.lines);
      const inv = await this.db.one<{ id: string; kind: DocKind; book: Book; status: string; pair_id: string | null; party_id: string; place: string | null; cgst: number; igst: number }>(
        "SELECT id, kind, book, status, pair_id, party_id, place_of_supply AS place, cgst::float8, igst::float8 FROM sales_docs WHERE id = $1 FOR UPDATE", [id]);
      if (!inv) throw new NotFoundException();
      if ((inv.kind !== "invoice" && inv.kind !== "bill") || inv.status === "cancelled") throw new ConflictException("Sale and purchase returns are issued against an active bill");
      const noteKind = inv.kind === "bill" ? "debit_note" : "credit_note";
      const pair = inv.pair_id ? await this.db.one<{ id: string; status: string }>("SELECT id, status FROM sales_docs WHERE id = $1", [inv.pair_id]) : undefined;
      if (inv.pair_id && !pair) throw new ForbiddenException(ctx.ch ? "This sale is split: a sale return needs the CH right" : "This sale was saved as two bills together, so a return cannot be made on it here.");
      const makeFor = async (docId: string, book: Book, parent: boolean) => {
        const lines = await this.db.q<{ variantId: string; qty: number; rate: number; taxPct: number; cessPct: number; taxable: number; credited: number }>(
          `SELECT l.variant_id AS "variantId", l.qty::float8 AS qty, l.rate::float8 AS rate, l.tax_pct::float8 AS "taxPct", l.cess_pct::float8 AS "cessPct", l.taxable::float8 AS taxable,
             coalesce((SELECT sum(c.qty) FROM sales_lines c JOIN sales_docs cd ON cd.id = c.doc_id WHERE cd.parent_id = $1 AND cd.kind IN ('credit_note','debit_note') AND cd.note_type = 'return' AND cd.status <> 'cancelled' AND c.variant_id = l.variant_id), 0)::float8 AS credited
           FROM sales_lines l WHERE l.doc_id = $1`, [docId]);
        // Price-only credit notes already took part of the value back: goods returned later are credited at the same reduced value.
        const vn = (await this.db.one<{ v: number; s: number }>("SELECT coalesce((SELECT sum(c.subtotal) FROM sales_docs c WHERE c.parent_id = $1 AND c.kind = 'credit_note' AND c.note_type <> 'return' AND c.status <> 'cancelled'), 0)::float8 AS v, (SELECT subtotal::float8 FROM sales_docs WHERE id = $1) AS s", [docId]))!;
        const scale = vn.s > 0 ? Math.max(0, (vn.s - vn.v) / vn.s) : 1;
        const out: InLine[] = [];
        for (const w of b.lines) {
          const l = lines.find((x) => x.variantId === w.variantId);
          if (!l) throw new BadRequestException("That item is not on the bill");
          if (w.qty > roundQty(l.qty - l.credited)) throw new BadRequestException(`Only ${fmtQty(l.qty - l.credited)} can still be credited for this item`);
          out.push({ variantId: w.variantId, qty: w.qty, rate: l.rate, taxPct: l.taxPct, cessPct: l.cessPct, taxable: r2(l.taxable * w.qty / l.qty * scale) });
        }
        const party = await this.party(inv.party_id);
        const { intra, place } = await this.intra(party, null, { place: inv.place, inter: inv.igst > 0 });
        // When this note returns everything that is left on every line, it also takes the exact money left on the invoice.
        const closes = lines.every((l) => { const w = out.find((o) => o.variantId === l.variantId); return roundQty(l.qty - l.credited - (w?.qty ?? 0)) <= 0; });
        let finalTotal: number | undefined;
        if (closes) {
          const tot = await this.db.one<{ total: number; noted: number }>("SELECT d.total::float8 AS total, coalesce((SELECT sum(c.total) FROM sales_docs c WHERE c.parent_id = d.id AND c.kind IN ('credit_note','debit_note') AND c.status <> 'cancelled'), 0)::float8 AS noted FROM sales_docs d WHERE d.id = $1", [docId]);
          if (tot) finalTotal = r2(tot.total - tot.noted);
        }
        const note = await this.insertDoc(ctx, { kind: noteKind, book, status: "confirmed", partyId: inv.party_id, date: this.today(), intra, place, parentId: parent ? docId : docId, note: b.reason, lines: out, finalTotal });
        await this.commission.reverseForCreditNote(ctx.teamId, note); // a credit note on cash already received takes commission back
        return note;
      };
      const main = await makeFor(inv.id, inv.book, true);
      if (pair && pair.status !== "cancelled") { const p = await makeFor(pair.id, inv.book === "gst" ? "ch" : "gst", true); await this.db.q("UPDATE sales_docs SET pair_id = $2 WHERE id = $1", [main, p]); await this.db.q("UPDATE sales_docs SET pair_id = $2 WHERE id = $1", [p, main]); }
      if (b.godownId) {
        const took = new Set((await this.db.q<{ v: string }>("SELECT variant_id AS v FROM sales_lines WHERE doc_id = $1 AND stocked", [inv.id])).map((l) => l.v));
        await this.db.q("UPDATE sales_lines SET stocked = variant_id = ANY($2::uuid[]) WHERE doc_id = $1", [main, [...took]]);
        const sd = await this.stock.postSale(inv.kind === "bill" ? "purchase_return" : "return", ctx.userId, b.godownId, b.lines.filter((l) => took.has(l.variantId)), `${inv.kind === "bill" ? "Debit" : "Credit"} note: ${b.reason}`, true);
        await this.db.q("UPDATE sales_docs SET stock_doc_id = $2, godown_id = $3 WHERE id = $1", [main, sd, b.godownId]); // so cancelling the note can take the goods out again
      }
      await this.audit.log(ctx.teamId, ctx.userId, noteKind, inv.kind, id, b.reason, inv.book);
      return main;
    });
    return this.get(out, ctx);
  }

  async list(f: { kind?: string; status?: string; state?: string; partyId?: string; transporterId?: string; agentId?: string; q?: string; from?: string; to?: string; book?: string; pay?: string; einv?: string; archived?: "0"; cursor?: string; page?: number; sort?: string; limit: number }): Promise<SalesDocPage> {
    if (f.status === "draft" && (f.kind === "invoice" || f.kind === "bill")) return this.listDrafts(f.kind, f.q, f.limit, f.partyId, f.page);
    const where = ["TRUE"]; const args: unknown[] = [];
    const arg = (v: unknown) => { args.push(v); return `$${args.length}`; };
    if (f.kind) where.push(`d.kind = ${arg(f.kind)}`);
    if (f.archived === "0") where.push("NOT d.archived");
    if (f.status === "active") where.push("d.status <> 'cancelled'"); else if (f.status) where.push(`d.status = ${arg(f.status)}`);
    if (f.partyId) where.push(`d.party_id = ANY(${arg(f.partyId.split(","))}::uuid[])`);
    if (f.transporterId) where.push(`d.transporter_id = ${arg(f.transporterId)}::uuid`);
    if (f.agentId) { const ids = f.agentId.split(","), real = ids.filter((x) => x !== "none"); where.push(ids.includes("none") ? (real.length ? `(d.agent_id IS NULL OR d.agent_id = ANY(${arg(real)}::uuid[]))` : "d.agent_id IS NULL") : `d.agent_id = ANY(${arg(real)}::uuid[])`); }
    if (f.book) where.push(`d.book = ${arg(f.book)}`);
    if (f.from) where.push(`d.doc_date >= ${arg(f.from)}::date`);
    if (f.to) where.push(`d.doc_date <= ${arg(f.to)}::date`);
    if (f.q) { const n = arg(`%${f.q.replace(/[\\%_]/g, (c) => `\\${c}`)}%`); where.push(`(d.number ILIKE ${n} OR p.name ILIKE ${n} OR d.vendor_bill_no ILIKE ${n})`); }
    // Quotations: open / won / expired. Orders: to pack / ready to ship / delivered. Invoices and bills: unpaid / paid / part paid.
    if (f.state === "open") where.push("d.status = 'draft' AND (d.valid_till IS NULL OR d.valid_till >= current_date)");
    else if (f.state === "won") where.push("d.status = 'converted'");
    else if (f.state === "expired") where.push("d.status = 'draft' AND d.valid_till < current_date");
    else if (f.state === "to_pack" || f.state === "ready" || f.state === "delivered") where.push(`d.status <> 'cancelled' AND d.fulfil_status = ${arg(f.state)}`);
    if (f.pay === "unpaid") where.push(`${OUT} > 0`);
    else if (f.pay === "paid") where.push(`d.status <> 'cancelled' AND ${OUT} = 0`);
    else if (f.pay === "overdue") where.push(`d.status <> 'cancelled' AND ${OUT} > 0 AND d.due_date < current_date`);
    else if (f.pay === "part") where.push(`${OUT} > 0 AND ${PAID} > 0`);
    if (f.einv === "pending") where.push(`d.kind = 'invoice' AND d.book = 'gst' AND d.status <> 'cancelled' AND p.gstin <> '' AND NOT EXISTS (SELECT 1 FROM einvoice_requests e WHERE e.doc_id = d.id AND e.status = 'done')`);
    if (f.cursor && !f.page) {
      let c: { t: string; id: string };
      try { c = z.object({ t: z.string(), id: z.string().uuid() }).parse(JSON.parse(Buffer.from(f.cursor, "base64url").toString())); } catch { throw new BadRequestException("Bad cursor"); }
      where.push(`(d.created_at, d.id) < (${arg(c.t)}::timestamptz, ${arg(c.id)}::uuid)`);
    }
    // Sorting goes with page numbers; the cursor only knows newest first.
    const order = (f.page && { old: "d.doc_date, d.created_at, d.id", high: "d.total DESC, d.id", low: "d.total, d.id", party: "lower(p.name), d.created_at DESC, d.id", due: `(${OUT} > 0) DESC, d.due_date NULLS LAST, d.id`, number: "length(d.number), d.number, d.id" }[f.sort ?? ""]) || "d.created_at DESC, d.id DESC";
    const found = f.page ? (await this.db.one<{ n: number }>(`SELECT count(*)::int AS n ${FROM} WHERE ${where.join(" AND ")}`, args))!.n : undefined;
    const rows = await this.db.q<SalesDocItem & { ts: string }>(
      `SELECT ${SEL}, to_char(d.created_at AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.US"Z"') AS ts ${FROM} WHERE ${where.join(" AND ")} ORDER BY ${order} LIMIT ${f.limit + 1} OFFSET ${f.page ? (f.page - 1) * f.limit : 0}`, args);
    const page = rows.slice(0, f.limit), last = page[page.length - 1];
    return { items: page.map(({ ts: _t, ...r }) => r), nextCursor: rows.length > f.limit && last ? enc({ t: last.ts, id: last.id }) : null, ...(found === undefined ? {} : { found }) };
  }

  /** The four tiles above the invoice list (or the three above vendor bills), for one book. */
  async summary(kind: "invoice" | "bill", book: Book): Promise<DocSummary> {
    const r = await this.db.one<DocSummary>(
      `WITH x AS (SELECT d.*, ${OUT} AS o, (d.doc_date >= date_trunc('month', current_date)::date AND d.doc_date < (date_trunc('month', current_date) + interval '1 month')::date) AS m,
                  (d.kind = 'invoice' AND d.book = 'gst' AND p.gstin <> '' AND NOT EXISTS (SELECT 1 FROM einvoice_requests e WHERE e.doc_id = d.id AND e.status = 'done')) AS ep
                FROM sales_docs d JOIN parties p ON p.id = d.party_id WHERE d.kind = $1 AND d.book = $2 AND d.status <> 'cancelled')
       SELECT coalesce(sum(total) FILTER (WHERE m), 0)::float8 AS billed, (count(*) FILTER (WHERE m))::int AS "billedCount",
              coalesce(sum(o), 0)::float8 AS unpaid, 0::float8 AS owed, 0::int AS "owedParties", (count(DISTINCT party_id) FILTER (WHERE o > 0))::int AS "unpaidParties", (count(*) FILTER (WHERE ep))::int AS "einvPending",
              coalesce(sum(total) FILTER (WHERE m AND o = 0), 0)::float8 AS paid, (count(*) FILTER (WHERE m AND o = 0))::int AS "paidCount",
              coalesce(sum(o) FILTER (WHERE o > 0 AND due_date BETWEEN current_date AND current_date + 7), 0)::float8 AS "dueWeek", (count(*) FILTER (WHERE o > 0 AND due_date BETWEEN current_date AND current_date + 7))::int AS "dueWeekCount",
              coalesce(sum(cgst + sgst + igst) FILTER (WHERE m), 0)::float8 AS "inputGst"
       FROM x`, [kind, book]);
    const o = await outstanding(this.db, kind === "invoice" ? "receivable" : "payable", istToday(), book);
    return { ...r!, owed: o.total, owedParties: o.parties };
  }

  /** The customer's (or vendor's) side of the form: defaults for agent and terms, credit limit, and what they owe now. Net of advances and credit notes (the same figure as the party ledger); negative means the party has credit with us. */
  async context(partyId: string, kind: "invoice" | "bill"): Promise<PartyContext> {
    const r = await this.db.one<PartyContext>(
      `SELECT p.id, p.name, p.gstin, p.state_code AS "stateCode", p.credit_days AS "creditDays", p.credit_limit::float8 AS "creditLimit", CASE WHEN ag.archived THEN NULL ELSE p.agent_id END AS "agentId", (SELECT t.id FROM parties t WHERE t.id = p.transporter_id AND NOT t.archived) AS "transporterId", (SELECT g.id FROM godowns g WHERE g.id = p.godown_id) AS "godownId", CASE WHEN ag.archived THEN NULL ELSE ag.name END AS "agentName", CASE WHEN ag.archived THEN ag.name END AS "archivedAgentName",
              CASE WHEN ag.archived THEN 0 ELSE coalesce((SELECT cr.rate FROM commission_rules cr WHERE cr.agent_id = p.agent_id AND cr.scope = 'customer' AND cr.customer_id = p.id), ag.commission_rate, 0) END::float8 AS "agentCommissionPct", p.phone, p.address, p.city, p.pincode, p.delivery_address AS "deliveryAddress",
              coalesce((SELECT jsonb_agg(jsonb_build_object('id', pl.id, 'kind', pl.kind, 'label', pl.label, 'contactName', pl.contact_name, 'phone', pl.phone, 'address', pl.address, 'city', pl.city, 'pincode', pl.pincode) ORDER BY pl.created_at) FROM party_places pl WHERE pl.party_id = p.id AND pl.kind = 'address'), '[]') AS places,
              (coalesce((SELECT sum(${OUT}) FROM sales_docs d WHERE d.party_id = p.id AND d.kind = $2), 0)
               + coalesce((SELECT sum(o.amount - coalesce((SELECT sum(a.amount) FROM payment_allocations a JOIN payments pm ON pm.id = a.payment_id WHERE a.opening_id = o.id AND pm.status = 'confirmed'), 0))
                           FROM opening_bills o WHERE o.party_id = p.id AND o.type = CASE WHEN $2 = 'invoice' THEN 'receivable' ELSE 'payable' END), 0)
               - coalesce((SELECT sum(pm.advance_left) FROM payments pm WHERE pm.party_id = p.id AND pm.kind = CASE WHEN $2 = 'invoice' THEN 'receipt' ELSE 'payment' END AND pm.status = 'confirmed'), 0)
               - coalesce((SELECT sum(greatest(${PAID} - ${NET}, 0)) FROM sales_docs d WHERE d.party_id = p.id AND d.kind = $2 AND d.status <> 'cancelled'), 0)
               + coalesce((SELECT sum(pm.amount) FROM payments pm WHERE pm.party_id = p.id AND pm.refund AND pm.kind = CASE WHEN $2 = 'invoice' THEN 'payment' ELSE 'receipt' END AND pm.status = 'confirmed'), 0))::float8 AS outstanding,
              greatest(coalesce((SELECT sum(greatest(${PAID} - ${NET}, 0)) FROM sales_docs d WHERE d.party_id = p.id AND d.kind = $2 AND d.status <> 'cancelled'), 0)
               - coalesce((SELECT sum(pm.amount) FROM payments pm WHERE pm.party_id = p.id AND pm.refund AND pm.kind = CASE WHEN $2 = 'invoice' THEN 'payment' ELSE 'receipt' END AND pm.status = 'confirmed'), 0), 0)::float8 AS refundable
       FROM parties p LEFT JOIN parties ag ON ag.id = p.agent_id WHERE p.id = $1`, [partyId, kind]);
    if (!r) throw new NotFoundException();
    return r;
  }

  /** The document as a PDF (what the mobile app downloads, shares and attaches to a WhatsApp message). */
  async pdf(id: string, ctx?: Ctx): Promise<{ bytes: Buffer; name: string }> {
    const d = await this.get(id, ctx);
    return { bytes: docPdf(d, await this.company.forPrint()), name: docPdfName(d) };
  }

  async get(id: string, ctx?: Ctx): Promise<SalesDoc> {
    const d = await this.db.one<SalesDocItem & { cess: number; tcs: number; tcsPct: number; charges: Charge[]; bundles: DocBundle[]; subtotal: number; cgst: number; sgst: number; igst: number; roundOff: number; placeOfSupply: string | null; chPercent: number; parentId: string | null; cancelReason: string; agentId: string | null; agentCommissionPct: number; termsDays: number | null; transporterId: string | null; transporterName: string | null; lrNo: string; vendorBillDate: string | null; partyGstin: string; partyAddress: string; partyCity: string; partyPhone: string; partyDelivery: string; godownId: string | null }>(
      `SELECT ${SEL}, d.archived, d.subtotal::float8, d.cgst::float8, d.sgst::float8, d.igst::float8, d.cess::float8, d.tcs::float8, d.tcs_pct::float8 AS "tcsPct", d.charges, d.bundles, d.round_off::float8 AS "roundOff", d.place_of_supply AS "placeOfSupply",
              d.ch_percent::float8 AS "chPercent", d.parent_id AS "parentId", d.cancel_reason AS "cancelReason", d.agent_id AS "agentId", d.agent_commission_pct::float8 AS "agentCommissionPct", d.terms_days AS "termsDays",
              d.transporter_id AS "transporterId", tr.name AS "transporterName", d.lr_no AS "lrNo", d.vehicle_no AS "vehicleNo", d.bales::int AS bales, d.freight_terms AS "freightTerms", to_char(d.dispatched_on, 'YYYY-MM-DD') AS "dispatchedOn", to_char(d.vendor_bill_date, 'YYYY-MM-DD') AS "vendorBillDate",
              p.gstin AS "partyGstin", p.address AS "partyAddress", p.city AS "partyCity", p.phone AS "partyPhone", ${deliverySql("d.ship_to")} AS "partyDelivery", d.ship_to AS "shipTo", d.godown_id AS "godownId", d.supply_type AS "supplyType", d.reverse_charge AS "reverseCharge"
       ${FROM} LEFT JOIN parties tr ON tr.id = d.transporter_id WHERE d.id = $1`, [id]);
    if (!d) throw new NotFoundException();
    const lines = await this.db.q<SalesDoc["lines"][number]>(
      `SELECT l.id, l.variant_id AS "variantId", v.sku, pr.design_no || ' · ' || s.name || coalesce(' · ' || c.name, '') AS label, l.qty::float8 AS qty, l.rate::float8 AS rate, l.disc_pct::float8 AS "discPct", l.tax_pct::float8 AS "taxPct", l.taxable::float8 AS taxable, l.tax::float8 AS tax, l.cess_pct::float8 AS "cessPct", l.cess::float8 AS cess,
              pr.hsn, pr.design_no AS "designNo", pr.name, coalesce(c.name, '') AS colour, s.name AS size, c.hex, ${UNIT_SQL} AS unit
       FROM sales_lines l JOIN product_variants v ON v.id = l.variant_id JOIN products pr ON pr.id = v.product_id LEFT JOIN units u ON u.id = pr.unit_id JOIN sizes s ON s.id = v.size_id LEFT JOIN colours c ON c.id = v.colour_id WHERE l.doc_id = $1 ORDER BY l.sort`, [id]);
    if (d.kind === "order") {
      const done = await this.dispatchedBy(id), com = await this.committed(lines.map((l) => l.variantId), id);
      const on = await this.db.q<{ v: string; q: number }>("SELECT v.id AS v, coalesce((SELECT sum(l.qty) FROM stock_levels l WHERE l.variant_id = v.id), 0)::float8 AS q FROM product_variants v JOIN products p ON p.id = v.product_id WHERE v.id = ANY($1) AND p.track_stock AND NOT p.is_service", [lines.map((l) => l.variantId)]);
      for (const l of lines) { l.dispatchedQty = done.get(l.variantId) ?? 0; const have = on.find((x) => x.v === l.variantId); if (have) l.availableQty = roundQty(have.q - (com.get(l.variantId) ?? 0)); /* not counted: nothing limits what can be sent */ }
    }
    const related = await this.db.q<SalesDoc["related"][number]>(
      `SELECT d.id, d.kind, d.book, d.number, d.status, d.total::float8 AS total, coalesce(nullif(d.ship_to->>'label', ''), ${deliverySql("d.ship_to")}) AS deliver FROM sales_docs d JOIN parties p ON p.id = d.party_id WHERE d.id <> $1 AND (d.parent_id = $1 OR d.id = $2 OR d.pair_id = $1 OR d.id = $3) ORDER BY d.created_at`, [id, d.parentId, d.pairId]);
    const cr = await this.db.q<{ variantId: string; q: number }>(
      `SELECT l.variant_id AS "variantId", sum(l.qty)::float8 AS q FROM sales_lines l JOIN sales_docs c ON c.id = l.doc_id WHERE c.parent_id = $1 AND c.kind IN ('credit_note','debit_note') AND c.note_type = 'return' AND c.status <> 'cancelled' GROUP BY l.variant_id`, [id]);
    const ein = await this.db.one<{ irn: string; ackNo: string; ackDate: string | null; irnQr: string }>(`SELECT irn, signed_qr AS "irnQr", ack_no AS "ackNo", to_char(coalesce(ack_date, created_at::date), 'YYYY-MM-DD') AS "ackDate" FROM einvoice_requests WHERE doc_id = $1 AND status = 'done'`, [id]);
    const payments = d.kind === "invoice" || d.kind === "bill" ? await this.db.q<SalesDoc["payments"][number]>(
      `SELECT p.id, p.number, a.amount::float8 AS amount, to_char(p.pay_date, 'YYYY-MM-DD') AS date, p.mode FROM payment_allocations a JOIN payments p ON p.id = a.payment_id WHERE a.invoice_id = $1 AND p.status = 'confirmed' ORDER BY p.pay_date, p.created_at`, [id]) : [];
    const purchaseOrders = d.kind === "bill" ? await this.db.q<{ id: string; number: string; status: string }>("SELECT id, number, status FROM purchase_orders WHERE bill_id = $1 OR (party_id = $2 AND 'From ' || number = $3) ORDER BY number", [id, d.partyId, d.note]) : undefined;
    const showCh = ctx?.ch ?? true;
    const co = d.book === "gst" ? await this.company.get() : null;
    return { ...d, editBlock: (d.kind === "invoice" || d.kind === "bill") && d.status !== "cancelled" ? await this.editBlock(id) : null, taxWarning: co ? taxWarning(co.gstin ?? "", d.partyGstin, d.cgst + d.sgst, d.igst) : null, irn: ein?.irn ?? "", irnQr: ein?.irnQr ?? "", ackNo: ein?.ackNo ?? "", ackDate: ein?.ackDate ?? null, tax: r2(d.cgst + d.sgst + d.igst), chPercent: showCh && d.chPercent > 0 ? d.chPercent : null, lines, related, purchaseOrders, payments, credited: Object.fromEntries(cr.map((x) => [x.variantId, x.q])) };
  }

  /** The item picker: designs by number, name or SKU, with the price this customer pays (their price list, else Retail, else the Sale price; a price of 0 counts as not set) and the tax rate.
   *  Buying: the last price from this supplier, else the cost, else the sale price as a starting point. */
  /** `ids`: exactly these items, archived ones too, such as the lines of a saved draft; the search is then not used. */
  async items(q: string, partyId?: string, purchase = false, categoryId?: string, ids?: string[]): Promise<SalesItem[]> {
    const n = `%${q.replace(/[\\%_]/g, (c) => `\\${c}`)}%`;
    const rows = await this.db.q<SalesItem & { imageId: string | null }>(
      `SELECT v.id AS "variantId", v.sku, pr.design_no || ' · ' || s.name || coalesce(' · ' || c.name, '') AS label, pr.design_no AS "designNo", pr.name, coalesce(c.name, '') AS colour, s.name AS size, c.hex, im.id AS "imageId", coalesce(im.colour_id = v.colour_id, false) AS "colourImage",
              (CASE WHEN $3::boolean THEN coalesce((SELECT bl.rate FROM sales_lines bl JOIN sales_docs bd ON bd.id = bl.doc_id WHERE bd.kind = 'bill' AND bd.status <> 'cancelled' AND bd.party_id = $2::uuid AND bl.variant_id = v.id ORDER BY bd.doc_date DESC, bd.created_at DESC LIMIT 1), NULLIF(pr.cost, 0), NULLIF(pr.price_wholesale, 0), pr.mrp, 0) ELSE coalesce(NULLIF(pi.price, 0), lp.price, NULLIF(v.mrp, 0), NULLIF(pr.mrp, 0), pr.price_wholesale, 0) END)::float8 AS rate,
              CASE WHEN $3::boolean OR coalesce(NULLIF(pi.price, 0), lp.price) IS NULL THEN 'MRP' ELSE pl.name END AS "priceSource", coalesce(t.rate, 0)::float8 AS "taxPct",
              coalesce((SELECT sum(l.qty) FROM stock_levels l WHERE l.variant_id = v.id), 0)::float8 AS stock, ${UNIT_SQL} AS unit, (pr.is_service OR NOT pr.track_stock) AS service, pr.slab_limit::float8 AS "slabLimit", pr.slab_pct::float8 AS "slabPct"
       FROM product_variants v JOIN products pr ON pr.id = v.product_id LEFT JOIN units u ON u.id = pr.unit_id JOIN sizes s ON s.id = v.size_id LEFT JOIN colours c ON c.id = v.colour_id LEFT JOIN tax_rates t ON t.id = pr.tax_rate_id
       LEFT JOIN LATERAL (SELECT i.id, i.colour_id FROM product_images i WHERE i.product_id = pr.id ORDER BY (i.colour_id IS NOT DISTINCT FROM v.colour_id AND v.colour_id IS NOT NULL) DESC, (i.slot = 'front') DESC, i.position, i.created_at LIMIT 1) im ON TRUE
       LEFT JOIN parties pa ON pa.id = $2::uuid LEFT JOIN pricelists pl ON pl.id = pa.pricelist_id AND NOT pl.archived
       LEFT JOIN pricelist_items pi ON pi.pricelist_id = pl.id AND pi.product_id = pr.id
       LEFT JOIN LATERAL (SELECT CASE pl.price_code WHEN 'wholesale' THEN NULLIF(pr.price_wholesale, 0) WHEN 'lowest' THEN NULLIF(pr.price_lowest, 0) WHEN 'retail' THEN NULLIF(pr.mrp, 0) END::numeric AS price) lp ON TRUE
       WHERE CASE WHEN $7::uuid[] IS NOT NULL THEN v.id = ANY($7::uuid[]) ELSE NOT v.archived AND NOT pr.archived AND ($1 = '%%' OR v.sku ILIKE $1 OR pr.design_no ILIKE $1 OR pr.name ILIKE $1 OR c.name ILIKE $1 OR v.ean13 = $4
         OR (cardinality($6::text[]) > 1 AND NOT EXISTS (SELECT 1 FROM unnest($6::text[]) w WHERE NOT (v.sku ILIKE w OR pr.design_no ILIKE w OR pr.name ILIKE w OR coalesce(c.name, '') ILIKE w OR s.name ILIKE w)))) AND ($5::uuid IS NULL OR pr.category_id = $5::uuid) END ORDER BY pr.design_no, v.sku LIMIT ${ids ? 200 : 150}`, [q ? n : "%%", partyId ?? null, purchase, q, categoryId ?? null, q.split(/\s+/).filter(Boolean).map((w) => `%${w.replace(/[\\%_]/g, (c) => `\\${c}`)}%`), ids ?? null]);
    const url = (id: string) => `/img/${id}/thumb?s=${signImage(this.cfg.jwtSecret, id)}`;
    const com = purchase ? new Map<string, number>() : await this.committed(rows.map((r) => r.variantId));
    return rows.map(({ imageId, ...r }) => ({ ...r, committed: com.get(r.variantId) ?? 0, thumbUrl: imageId ? url(imageId) : null }));
  }

  // ---- Drafts: an invoice or bill that is saved but not issued. No number, no stock, no effect on any report. ----

  private async draftChecks(ctx: Ctx, b: DraftInput) {
    if ((b.book === "ch" || b.chPercent > 0) && !ctx.ch) throw new ForbiddenException("The CH book needs the CH right");
    const party = await this.party(b.partyId);
    if (b.kind === "bill" && !party.is_vendor) throw new BadRequestException("Choose a party marked as a supplier");
    await this.people(b);
    return party;
  }

  private draftTotal(b: DraftInput, intra: boolean): number { return computeTotals([...b.lines, ...chargeLines(b.charges ?? [], b.book)], { book: b.book, intra, tcsPct: b.tcsPct ?? 0 }).total; }

  private async readDraft(id: string): Promise<DraftInfo & { kind: "invoice" | "bill" }> {
    const r = await this.db.one<{ id: string; kind: "invoice" | "bill"; payload: DraftInput; partyName: string; total: number; updatedAt: string }>(
      `SELECT d.id, d.kind, d.payload, p.name AS "partyName", d.total::float8 AS total, to_char(d.updated_at AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS"Z"') AS "updatedAt" FROM sales_drafts d LEFT JOIN parties p ON p.id = d.party_id WHERE d.id = $1`, [id]);
    if (!r) throw new NotFoundException();
    return { ...r.payload, id: r.id, kind: r.kind, partyName: r.partyName, total: r.total, updatedAt: r.updatedAt };
  }

  async createDraft(ctx: Ctx, b: DraftInput): Promise<DraftInfo> {
    this.checkLines(b.lines);
    const party = await this.draftChecks(ctx, b);
    const { intra } = await this.intra(party, b.placeOfSupply);
    const r = await this.db.one<{ id: string }>(
      "INSERT INTO sales_drafts (team_id, kind, party_id, doc_date, total, ch, payload, created_by) VALUES ($1,$2,$3,coalesce($4::date, current_date),$5,$6,$7,$8) RETURNING id",
      [ctx.teamId, b.kind, b.partyId, b.date ?? null, this.draftTotal(b, intra), b.book === "ch" || b.chPercent > 0, JSON.stringify(b), ctx.userId]);
    return this.readDraft(r!.id);
  }

  async updateDraft(ctx: Ctx, id: string, b: DraftInput): Promise<DraftInfo> {
    this.checkLines(b.lines);
    const cur = await this.db.one<{ kind: string }>("SELECT kind FROM sales_drafts WHERE id = $1 FOR UPDATE", [id]);
    if (!cur) throw new NotFoundException();
    if (cur.kind !== b.kind) throw new BadRequestException("A draft cannot change its type");
    const party = await this.draftChecks(ctx, b);
    const { intra } = await this.intra(party, b.placeOfSupply);
    await this.db.q("UPDATE sales_drafts SET party_id = $2, doc_date = coalesce($3::date, current_date), total = $4, ch = $5, payload = $6, updated_at = clock_timestamp() WHERE id = $1",
      [id, b.partyId, b.date ?? null, this.draftTotal(b, intra), b.book === "ch" || b.chPercent > 0, JSON.stringify(b)]);
    return this.readDraft(id);
  }

  getDraft(id: string): Promise<DraftInfo> { return this.readDraft(id); }

  async deleteDraft(id: string): Promise<void> {
    const d = await this.readDraft(id), bill = d.kind === "bill";
    await this.archive.keep(bill ? "purchase_draft" : "sales_draft", "sales_drafts", id, bill ? "purchase" : "sales", `${d.partyName ?? "No name"}, Rs ${d.total.toLocaleString("en-IN")}`, `${d.lines.length} item${d.lines.length === 1 ? "" : "s"}`, [], d.book === "ch" || d.chPercent > 0 ? "ch" : "gst");
    await this.db.q("DELETE FROM sales_drafts WHERE id = $1", [id]);
  }

  private async listDrafts(kind: "invoice" | "bill", q: string | undefined, limit: number, partyId?: string, page?: number): Promise<SalesDocPage> {
    const args: unknown[] = [kind]; const where = ["d.kind = $1"];
    if (partyId) { args.push(partyId.split(",")); where.push(`d.party_id = ANY($${args.length}::uuid[])`); }
    if (q) { args.push(`%${q.replace(/[\\%_]/g, (c) => `\\${c}`)}%`); where.push(`p.name ILIKE $${args.length}`); }
    const rows = await this.db.q<{ id: string; book: "gst" | "ch"; partyId: string; partyName: string; date: string; total: number; note: string; vendorBillNo: string; qty: number }>(
      `SELECT d.id, CASE WHEN d.payload->>'book' = 'ch' THEN 'ch' ELSE 'gst' END AS book, d.party_id AS "partyId", coalesce(p.name, '') AS "partyName", to_char(d.doc_date, 'YYYY-MM-DD') AS date, d.total::float8 AS total,
              coalesce(d.payload->>'note', '') AS note, coalesce(d.payload->>'vendorBillNo', '') AS "vendorBillNo",
              coalesce((SELECT sum((l->>'qty')::numeric) FROM jsonb_array_elements(d.payload->'lines') l), 0)::float8 AS qty
       FROM sales_drafts d LEFT JOIN parties p ON p.id = d.party_id WHERE ${where.join(" AND ")} ORDER BY d.updated_at DESC, d.id DESC LIMIT ${limit} OFFSET ${page ? (page - 1) * limit : 0}`, args);
    const found = page ? (await this.db.one<{ n: number }>(`SELECT count(*)::int AS n FROM sales_drafts d LEFT JOIN parties p ON p.id = d.party_id WHERE ${where.join(" AND ")}`, args))!.n : undefined;
    return { nextCursor: null, ...(found === undefined ? {} : { found }), items: rows.map((r) => ({ ...r, kind, number: "Draft", status: "draft", pairId: null, paid: 0, outstanding: 0, dueDate: null, validTill: null, agentName: null, fulfil: "to_pack" as const, einv: "not_needed" as const, against: null })) };
  }

  /** Issue the real document from a saved draft, then drop the draft. The same key returns the same document if the request is repeated. */
  async confirmDraft(ctx: Ctx, id: string, key: string | undefined): Promise<SalesDoc> {
    const out = await this.idempotent(ctx, key, async () => {
      const row = await this.db.one<{ kind: "invoice" | "bill"; payload: DraftInput }>("SELECT kind, payload FROM sales_drafts WHERE id = $1 FOR UPDATE", [id]);
      if (!row) throw new NotFoundException();
      const { kind: _k, ...rest } = row.payload; void _k;
      if (!rest.godownId) throw new BadRequestException(row.kind === "bill" ? "Choose the godown the goods arrive in" : "Choose the godown the goods leave from");
      const doc = row.kind === "bill" ? await this.makeBill(ctx, key, parse(BillSchema, rest)) : await this.issue(ctx, { ...parse(InvoiceSchema, rest), date: rest.date ?? this.today(), idem: key, x: rest });
      await this.db.q("DELETE FROM sales_drafts WHERE id = $1", [id]);
      return doc;
    });
    return this.get(out, ctx);
  }
}
