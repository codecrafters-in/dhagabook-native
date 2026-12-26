import { BadRequestException, ConflictException, Injectable, NotFoundException } from "@nestjs/common";
import { z } from "zod";
import { computeTotals, fmtQty, roundQty, lineTax, lineTaxable, type PurchaseOrder, type PurchaseOrderItem, type PurchaseOrderPage } from "@dhagabook/shared";
import { AuditService } from "../audit/audit.service";
import { ArchiveService } from "../archive/archive.service";
import { Db } from "../db/db.service";
import { UNIT_SQL } from "../common/unit-sql";
import { CompanyService } from "../settings/company.service";
import { SalesService, type Ctx } from "../sales/sales.service";
import { StockService } from "../stock/stock.service";
import { istToday } from "../today";

interface InLine { variantId: string; qty: number; rate: number; taxPct: number }
interface Input { partyId: string; date?: string; expectedDate?: string | null; godownId?: string | null; note: string; status: "draft" | "sent"; lines: InLine[] }
interface Row { id: string; status: string; party_id: string; number: string; bill_id: string | null }
const SEL = `o.id, o.number, o.status, o.party_id AS "partyId", p.name AS "partyName", to_char(o.po_date, 'YYYY-MM-DD') AS date, to_char(o.expected_date, 'YYYY-MM-DD') AS "expectedDate", o.total::float8 AS total,
  coalesce((SELECT sum(l.qty) FROM purchase_order_lines l WHERE l.po_id = o.id), 0)::float8 AS qty, coalesce((SELECT sum(l.received_qty) FROM purchase_order_lines l WHERE l.po_id = o.id), 0)::float8 AS "receivedQty"`;
const enc = (o: object) => Buffer.from(JSON.stringify(o)).toString("base64url");

@Injectable()
export class PurchaseOrdersService {
  constructor(private readonly db: Db, private readonly archive: ArchiveService, private readonly company: CompanyService, private readonly stock: StockService, private readonly sales: SalesService, private readonly audit: AuditService) {}

  private async vendor(id: string) {
    const p = await this.db.one<{ is_vendor: boolean }>("SELECT is_vendor FROM parties WHERE id = $1 AND NOT archived", [id]);
    if (!p) throw new BadRequestException("Unknown or archived party");
    if (!p.is_vendor) throw new BadRequestException("Choose a party marked as a supplier");
  }
  private check(b: Input) {
    if (new Set(b.lines.map((l) => l.variantId)).size !== b.lines.length) throw new BadRequestException("An item is listed twice; change its quantity instead");
    if (b.expectedDate && b.date && b.expectedDate < b.date) throw new BadRequestException("The expected date is before the order date");
  }
  private async number(): Promise<string> {
    await this.db.q("INSERT INTO numbering_series (team_id, doc_type, book, pattern, reset_fy) VALUES (app_tid(), 'purchase_order', 'gst', 'PO-{####}', false) ON CONFLICT DO NOTHING");
    return this.company.next("purchase_order", "gst");
  }
  private async writeLines(ctx: Ctx, id: string, lines: InLine[]) {
    let i = 0;
    for (const l of lines) await this.db.q(`INSERT INTO purchase_order_lines (team_id, po_id, variant_id, qty, rate, tax_pct, taxable, tax, sort) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9)`, [ctx.teamId, id, l.variantId, l.qty, l.rate, l.taxPct, lineTaxable(l), lineTax(l, true), i++]);
  }
  private today = () => istToday();

  async create(ctx: Ctx, b: Input): Promise<PurchaseOrder> {
    this.check(b); await this.vendor(b.partyId);
    const t = computeTotals(b.lines, { book: "gst", intra: true });
    const r = await this.db.one<{ id: string }>(
      `INSERT INTO purchase_orders (team_id, number, status, party_id, po_date, expected_date, godown_id, note, subtotal, tax, total, created_by) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12) RETURNING id`,
      [ctx.teamId, await this.number(), b.status, b.partyId, b.date ?? this.today(), b.expectedDate ?? null, b.godownId ?? null, b.note, t.subtotal, t.tax, t.total, ctx.userId]);
    await this.writeLines(ctx, r!.id, b.lines);
    return this.get(r!.id);
  }

  async update(ctx: Ctx, id: string, b: Input): Promise<PurchaseOrder> {
    this.check(b);
    const o = await this.lock(id);
    if (o.status !== "draft" && o.status !== "sent") throw new ConflictException("This order can no longer be edited");
    await this.vendor(b.partyId);
    const t = computeTotals(b.lines, { book: "gst", intra: true });
    await this.db.q(`UPDATE purchase_orders SET status=$2, party_id=$3, po_date=coalesce($4::date, po_date), expected_date=$5, godown_id=$6, note=$7, subtotal=$8, tax=$9, total=$10 WHERE id=$1`,
      [id, b.status, b.partyId, b.date ?? null, b.expectedDate ?? null, b.godownId ?? null, b.note, t.subtotal, t.tax, t.total]);
    await this.db.q("DELETE FROM purchase_order_lines WHERE po_id = $1", [id]);
    await this.writeLines(ctx, id, b.lines);
    return this.get(id);
  }

  private async lock(id: string): Promise<Row> {
    const o = await this.db.one<Row>("SELECT id, status, party_id, number, bill_id FROM purchase_orders WHERE id = $1 FOR UPDATE", [id]);
    if (!o) throw new NotFoundException();
    return o;
  }

  /** Goods arrive (all or part). The stock goes in once per receipt: a retried request with the same Idempotency-Key changes nothing. */
  async receive(ctx: Ctx, id: string, key: string | undefined, b: { godownId: string; lines: { variantId: string; qty: number }[] }): Promise<PurchaseOrder> {
    const o = await this.lock(id);
    if (key) {
      await this.db.q("SELECT pg_advisory_xact_lock(hashtext($1))", [`${ctx.teamId}:${key}`]);
      if (await this.db.one("SELECT 1 FROM purchase_receipts WHERE idem_key = $1", [key])) return this.get(id);
    }
    if (o.status !== "sent" && o.status !== "part_received") throw new ConflictException(o.status === "draft" ? "Mark the order as sent before receiving goods" : "No goods are due on this order");
    if (new Set(b.lines.map((l) => l.variantId)).size !== b.lines.length) throw new BadRequestException("An item is listed twice");
    const lines = await this.db.q<{ variantId: string; qty: number; received: number }>(`SELECT variant_id AS "variantId", qty::float8 AS qty, received_qty::float8 AS received FROM purchase_order_lines WHERE po_id = $1`, [id]);
    for (const w of b.lines) {
      const l = lines.find((x) => x.variantId === w.variantId);
      if (!l) throw new BadRequestException("That item is not on the order");
      if (w.qty > roundQty(l.qty - l.received)) throw new BadRequestException(`Only ${fmtQty(l.qty - l.received)} can still be received for this item`);
    }
    const stockDoc = await this.stock.postSale("purchase", ctx.userId, b.godownId, b.lines, `Received against ${o.number}`);
    await this.db.q("INSERT INTO purchase_receipts (team_id, po_id, godown_id, stock_doc_id, idem_key, created_by) VALUES ($1,$2,$3,$4,$5,$6)", [ctx.teamId, id, b.godownId, stockDoc, key ?? null, ctx.userId]);
    for (const w of b.lines) await this.db.q("UPDATE purchase_order_lines SET received_qty = received_qty + $3 WHERE po_id = $1 AND variant_id = $2", [id, w.variantId, w.qty]);
    await this.db.q(`UPDATE purchase_orders SET status = CASE WHEN (SELECT bool_and(received_qty = qty) FROM purchase_order_lines WHERE po_id = $1) THEN 'received' ELSE 'part_received' END WHERE id = $1`, [id]);
    return this.get(id);
  }

  /** The vendor bill: everything already received but not yet billed, plus (optionally) goods arriving with the bill, which it takes into stock. Received goods are never left unbilled. */
  async convert(ctx: Ctx, id: string, key: string | undefined, b: { godownId: string; vendorBillNo: string; lines?: { variantId: string; qty: number }[] }): Promise<{ billId: string; order: PurchaseOrder }> {
    const o = await this.lock(id);
    if (key) { // a retried request: the bill already exists
      const seen = await this.db.one<{ id: string }>("SELECT id FROM sales_docs WHERE idem_key = $1", [key]);
      if (seen) return { billId: seen.id, order: await this.get(id) };
    }
    if (o.status === "cancelled" || o.status === "draft") throw new ConflictException(o.status === "cancelled" ? "A cancelled order cannot be billed" : "Mark the order as sent before billing it");
    const rows = await this.db.q<InLine & { received: number; billed: number; ordered: number }>(`SELECT variant_id AS "variantId", qty::float8 AS ordered, received_qty::float8 AS received, billed_qty::float8 AS billed, rate::float8 AS rate, tax_pct::float8 AS "taxPct", 0 AS qty FROM purchase_order_lines WHERE po_id = $1 ORDER BY sort`, [id]);
    if (rows.every((r) => r.billed >= r.ordered)) throw new ConflictException("This order is already billed in full");
    if (b.lines) {
      if (new Set(b.lines.map((l) => l.variantId)).size !== b.lines.length) throw new BadRequestException("An item is listed twice");
      for (const w of b.lines) {
        const r = rows.find((x) => x.variantId === w.variantId);
        if (!r) throw new BadRequestException("That item is not on this order");
        if (w.qty > roundQty(r.ordered - r.received)) throw new BadRequestException(`Only ${fmtQty(r.ordered - r.received)} can still be received for this item`);
      }
    }
    // Per item: stock-in = goods arriving with this bill; billed = those plus what was received earlier and is still unbilled.
    const lines = rows.map((r) => {
      const arriving = b.lines ? (b.lines.find((w) => w.variantId === r.variantId)?.qty ?? 0) : roundQty(r.ordered - r.received);
      return { variantId: r.variantId, rate: r.rate, taxPct: r.taxPct, arriving, qty: roundQty(Math.max(0, r.received - r.billed) + arriving) };
    }).filter((l) => l.qty > 0);
    if (!lines.length) throw new BadRequestException("Nothing to bill: no goods were received and none were counted");
    const stockLines = lines.filter((l) => l.arriving > 0).map((l) => ({ variantId: l.variantId, qty: l.arriving }));
    const bill = await this.sales.createBill(ctx, key, { partyId: o.party_id, note: `From ${o.number}`, book: "gst", chPercent: 0, godownId: b.godownId, vendorBillNo: b.vendorBillNo, lines: lines.map(({ arriving: _a, ...l }) => l), stockLines });
    for (const l of lines) await this.db.q("UPDATE purchase_order_lines SET received_qty = received_qty + $3, billed_qty = billed_qty + $4 WHERE po_id = $1 AND variant_id = $2", [id, l.variantId, l.arriving, l.qty]);
    await this.db.q(`UPDATE purchase_orders SET status = CASE WHEN (SELECT bool_and(received_qty = qty) FROM purchase_order_lines WHERE po_id = $1) THEN 'received' ELSE 'part_received' END, bill_id = $2 WHERE id = $1`, [id, bill.id]);
    await this.audit.log(ctx.teamId, ctx.userId, "convert", "purchase_order", id, `Bill ${bill.number}`, "gst");
    return { billId: bill.id, order: await this.get(id) };
  }

  /** What stops this order from being cancelled: a bill made from it, or goods already received. */
  async deleteCheck(id: string): Promise<{ blockers: { text: string; href: string; step?: number }[] }> {
    const o = await this.db.one<{ status: string; number: string; bill_id: string | null; qty: number }>("SELECT o.status, o.number, o.bill_id, coalesce((SELECT sum(l.received_qty) FROM purchase_order_lines l WHERE l.po_id = o.id), 0)::float8 AS qty FROM purchase_orders o WHERE o.id = $1", [id]);
    if (!o) throw new NotFoundException();
    const out: { text: string; href: string; step?: number }[] = [];
    if (o.bill_id) {
      const b = await this.db.one<{ number: string; status: string }>("SELECT number, status FROM sales_docs WHERE id = $1", [o.bill_id]);
      if (b && b.status !== "cancelled") out.push({ step: 1, text: `Purchase bill ${b.number} was made from this order. Cancel it first.`, href: `/app/vendor-bills/${o.bill_id}` });
    }
    if (o.status === "part_received" || o.status === "received") out.push({ step: 2, text: `${fmtQty(o.qty)} received into stock against this order. Reverse that stock under Stock first, then the order can be closed.`, href: "/app/stock" });
    return { blockers: out };
  }

  async cancel(ctx: Ctx, id: string, reason: string): Promise<PurchaseOrder> {
    const o = await this.lock(id);
    if (o.status === "cancelled") throw new ConflictException("Already cancelled");
    const stop = (await this.deleteCheck(id)).blockers[0];
    if (stop) throw new ConflictException(stop.text);
    if (o.status !== "draft" && o.status !== "sent") throw new ConflictException("Goods have been received against this order");
    await this.db.q("UPDATE purchase_orders SET status = 'cancelled', cancel_reason = $2 WHERE id = $1", [id, reason]);
    await this.audit.log(ctx.teamId, ctx.userId, "cancel", "purchase_order", id, reason, "gst");
    return this.get(id);
  }

  /** A draft that was never sent can simply be thrown away, so a mistake leaves no cancelled order behind. */
  async removeDraft(ctx: Ctx, id: string): Promise<{ ok: true }> {
    const o = await this.lock(id);
    if (o.status !== "draft") throw new ConflictException("Only a draft that was never sent can be deleted. Cancel the order instead.");
    const x = (await this.db.one<{ number: string; name: string }>("SELECT o.number, p.name FROM purchase_orders o JOIN parties p ON p.id = o.party_id WHERE o.id = $1", [id]))!;
    await this.archive.keep("purchase_order", "purchase_orders", id, "purchase", x.number, x.name);
    await this.db.q("DELETE FROM purchase_orders WHERE id = $1 AND status = 'draft'", [id]);
    await this.audit.log(ctx.teamId, ctx.userId, "delete", "purchase_order", id, "Draft deleted", "gst");
    return { ok: true };
  }

  async list(f: { status?: string; partyId?: string; q?: string; from?: string; to?: string; archived?: "0"; cursor?: string; page?: number; sort?: string; limit: number }): Promise<PurchaseOrderPage> {
    const where = ["TRUE"]; const args: unknown[] = [];
    const arg = (v: unknown) => { args.push(v); return `$${args.length}`; };
    if (f.archived === "0") where.push("NOT o.archived");
    if (f.status) where.push(`o.status = ${arg(f.status)}`);
    if (f.partyId) where.push(`o.party_id = ANY(${arg(f.partyId.split(","))}::uuid[])`);
    if (f.from) where.push(`o.po_date >= ${arg(f.from)}::date`);
    if (f.to) where.push(`o.po_date <= ${arg(f.to)}::date`);
    if (f.q) { const n = arg(`%${f.q.replace(/[\\%_]/g, (c) => `\\${c}`)}%`); where.push(`(o.number ILIKE ${n} OR p.name ILIKE ${n})`); }
    if (f.cursor && !f.page) {
      let c: { t: string; id: string };
      try { c = z.object({ t: z.string(), id: z.string().uuid() }).parse(JSON.parse(Buffer.from(f.cursor, "base64url").toString())); } catch { throw new BadRequestException("Bad cursor"); }
      where.push(`(o.created_at, o.id) < (${arg(c.t)}::timestamptz, ${arg(c.id)}::uuid)`);
    }
    // Sorting goes with page numbers; the cursor only knows newest first.
    const order = (f.page && { old: "o.po_date, o.created_at, o.id", high: "o.total DESC, o.id", due: "o.expected_date NULLS LAST, o.id" }[f.sort ?? ""]) || "o.created_at DESC, o.id DESC";
    const found = f.page ? (await this.db.one<{ n: number }>(`SELECT count(*)::int AS n FROM purchase_orders o JOIN parties p ON p.id = o.party_id WHERE ${where.join(" AND ")}`, args))!.n : undefined;
    const rows = await this.db.q<PurchaseOrderItem & { ts: string }>(
      `SELECT ${SEL}, to_char(o.created_at AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.US"Z"') AS ts FROM purchase_orders o JOIN parties p ON p.id = o.party_id WHERE ${where.join(" AND ")} ORDER BY ${order} LIMIT ${f.limit + 1} OFFSET ${f.page ? (f.page - 1) * f.limit : 0}`, args);
    const page = rows.slice(0, f.limit), last = page[page.length - 1];
    return { items: page.map(({ ts: _t, ...r }) => r), nextCursor: rows.length > f.limit && last ? enc({ t: last.ts, id: last.id }) : null, ...(found === undefined ? {} : { found }) };
  }

  async get(id: string): Promise<PurchaseOrder> {
    const d = await this.db.one<Omit<PurchaseOrder, "lines" | "bills" | "source">>(
      `SELECT ${SEL}, o.archived, o.godown_id AS "godownId", o.bill_id AS "billId", b.number AS "billNumber", o.note, o.cancel_reason AS "cancelReason", o.subtotal::float8, o.tax::float8
       FROM purchase_orders o JOIN parties p ON p.id = o.party_id LEFT JOIN sales_docs b ON b.id = o.bill_id WHERE o.id = $1`, [id]);
    if (!d) throw new NotFoundException();
    const lines = await this.db.q<PurchaseOrder["lines"][number]>(
      `SELECT l.id, l.variant_id AS "variantId", v.sku, pr.design_no || ' · ' || s.name || coalesce(' · ' || c.name, '') AS label, l.qty::float8 AS qty, l.received_qty::float8 AS "receivedQty", l.billed_qty::float8 AS "billedQty", l.rate::float8 AS rate, l.tax_pct::float8 AS "taxPct", l.taxable::float8 AS taxable, l.tax::float8 AS tax, coalesce(${UNIT_SQL}, '') AS unit, pr.hsn AS hsn
       FROM purchase_order_lines l JOIN product_variants v ON v.id = l.variant_id JOIN products pr ON pr.id = v.product_id LEFT JOIN units u ON u.id = pr.unit_id JOIN sizes s ON s.id = v.size_id LEFT JOIN colours c ON c.id = v.colour_id WHERE l.po_id = $1 ORDER BY l.sort`, [id]);
    // Every vendor bill made from this order (a part receipt makes one bill each time), not just the last.
    const bills = await this.db.q<{ id: string; number: string; total: number }>(
      `SELECT id, number, total::float8 AS total FROM sales_docs WHERE note = $1 AND kind = 'bill' AND status <> 'cancelled' UNION SELECT id, number, total::float8 FROM sales_docs WHERE id = $2 AND status <> 'cancelled' ORDER BY number`, [`From ${d.number}`, d.billId]);
    const source = await this.db.one<NonNullable<PurchaseOrder["source"]>>(
      `SELECT o.source_kind AS kind, o.source_id AS id, coalesce(sd.number, pl.number, jw.number) AS number FROM purchase_orders o
         LEFT JOIN sales_docs sd ON o.source_kind = 'sales_order' AND sd.id = o.source_id LEFT JOIN production_plans pl ON o.source_kind = 'production' AND pl.id = o.source_id LEFT JOIN job_works jw ON o.source_kind = 'job_work' AND jw.id = o.source_id
        WHERE o.id = $1 AND coalesce(sd.number, pl.number, jw.number) IS NOT NULL`, [id]);
    return { ...d, lines, bills, source: source ?? null };
  }
}
