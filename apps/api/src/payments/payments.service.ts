import { BadRequestException, ConflictException, ForbiddenException, Injectable, NotFoundException } from "@nestjs/common";
import { onceWithin } from "../common/dedupe";
import { z } from "zod";
import { r2, type AccountBalance, type BankEntry, type DayEntries, type ExpenseItem, type ExpenseReport, type LedgerRow, type OpenBill, type PaymentInfo, type PaymentItem, type PaymentSummary, type TransferItem } from "@dhagabook/shared";
import { ArchiveService } from "../archive/archive.service";
import { Db } from "../db/db.service";
import { CompanyService } from "../settings/company.service";
import { AuditService } from "../audit/audit.service";
import { CommissionService } from "../commission/commission.service";
import type { Ctx } from "../sales/sales.service";
import { istToday } from "../today";

type Book = "gst" | "ch";
const rupee = (n: number) => `Rs ${n.toLocaleString("en-IN", { maximumFractionDigits: 2 })}`;
const enc = (o: object) => Buffer.from(JSON.stringify(o)).toString("base64url");
interface PayIn { againstId?: string; kind: "receipt" | "payment"; mode?: string; reference?: string; partyId: string; accountId: string; book: Book; amount: number; deduction: number; deductionKind?: string; date?: string; note: string; refund?: boolean; rest?: "advance" | "oldest" }

const rs = (n: number) => `Rs ${n.toLocaleString("en-IN")}`;

@Injectable()
export class PaymentsService {
  constructor(private readonly db: Db, private readonly archive: ArchiveService, private readonly company: CompanyService, private readonly audit: AuditService, private readonly commission: CommissionService) {}

  private needBook(book: Book, ctx: Ctx) { if (book === "ch" && !ctx.ch) throw new ForbiddenException("The CH book needs the CH right"); }

  /** Everything the party still owes (receipts) or we still owe the party (payments), oldest first. Cancelled documents never count. */
  async openBills(partyId: string, book: Book, kind: "receipt" | "payment"): Promise<OpenBill[]> {
    const docKind = kind === "receipt" ? "invoice" : "bill", noteKind = kind === "receipt" ? "credit_note" : "debit_note";
    const inv = `
      SELECT d.id, 'invoice' AS target, d.number AS ref, d.doc_date AS dt, coalesce(d.due_date, d.doc_date) AS due, d.created_at AS ts,
        d.total - coalesce((SELECT sum(c.total) FROM sales_docs c WHERE c.parent_id = d.id AND c.kind = '${noteKind}' AND c.status <> 'cancelled'), 0)
                - coalesce((SELECT sum(a.amount) FROM payment_allocations a JOIN payments p ON p.id = a.payment_id WHERE a.invoice_id = d.id AND p.status = 'confirmed'), 0) AS left
      FROM sales_docs d WHERE d.kind = '${docKind}' AND d.status <> 'cancelled' AND d.party_id = $1 AND d.book = $2
      UNION ALL`;
    return this.db.q<OpenBill>(
      `SELECT target, id, ref, to_char(dt, 'YYYY-MM-DD') AS date, to_char(due, 'YYYY-MM-DD') AS due, "left"::float8 AS outstanding FROM (${inv}
        SELECT o.id, 'opening' AS target, coalesce(nullif(o.ref, ''), 'Opening') AS ref, o.bill_date AS dt, coalesce(o.due_date, o.bill_date) AS due, o.created_at AS ts,
          o.amount - coalesce((SELECT sum(a.amount) FROM payment_allocations a JOIN payments p ON p.id = a.payment_id WHERE a.opening_id = o.id AND p.status = 'confirmed'), 0) AS left
        FROM opening_bills o WHERE o.party_id = $1 AND o.book = $2 AND o.type = $3) t WHERE "left" > 0 ORDER BY dt, ts`,
      [partyId, book, kind === "receipt" ? "receivable" : "payable"]);
  }

  private async insertAllocs(teamId: string, book: Book, paymentId: string, a: { target: string; id: string; amount: number }[]) {
    for (const x of a) {
      await this.db.q(`INSERT INTO payment_allocations (team_id, book, payment_id, invoice_id, opening_id, amount) VALUES ($1,$2,$3,$4,$5,$6)`,
        [teamId, book, paymentId, x.target === "invoice" ? x.id : null, x.target === "opening" ? x.id : null, x.amount]);
      if (x.target === "invoice") await this.commission.earnOnAllocation(teamId, paymentId, x.id, x.amount, null); // agent commission is earned as the customer pays
    }
  }

  /** Money going out of a cash account may not take it below zero (unless the account is set to allow that). Bank accounts can run an overdraft. */
  private async checkFunds(b: PayIn, _book: Book) {
    if (b.kind !== "payment") return;
    const a = await this.db.one<{ name: string; kind: string; allow: boolean; balance: number }>(
      `SELECT a.name, a.kind, a.allow_overdraft AS allow, (a.opening_amount
          + coalesce((SELECT sum(CASE WHEN p.kind = 'receipt' THEN p.amount ELSE -p.amount END) FROM payments p WHERE p.account_id = a.id AND p.status = 'confirmed'), 0)
          - coalesce((SELECT sum(e.amount) FROM expenses e WHERE e.account_id = a.id), 0)
          - coalesce((SELECT sum(t.amount) FROM account_transfers t WHERE t.from_account_id = a.id), 0)
          + coalesce((SELECT sum(t.amount) FROM account_transfers t WHERE t.to_account_id = a.id), 0))::float8 AS balance
       FROM accounts a WHERE a.id = $1`, [b.accountId]);
    if (a && a.kind === "cash" && !a.allow && r2(a.balance - b.amount) < 0) throw new BadRequestException(`${a.name} has only ${rupee(Math.max(0, a.balance))}; this payment is ${rupee(b.amount)}. Pay from another account, or put money into ${a.name} first.`);
  }

  /** A refund can only return credit the party really has: a credit note larger than what the invoice had left (customers), or a debit note on a settled bill (vendors). */
  private async checkRefund(b: PayIn) {
    const docKind = b.kind === "payment" ? "invoice" : "bill";
    const r = await this.db.one<{ credit: number; refunded: number }>(
      `SELECT coalesce((SELECT sum(greatest(coalesce((SELECT sum(a.amount) FROM payment_allocations a JOIN payments pm ON pm.id = a.payment_id WHERE a.invoice_id = d.id AND pm.status = 'confirmed'), 0)
                  - (d.total - coalesce((SELECT sum(c.total) FROM sales_docs c WHERE c.parent_id = d.id AND c.kind IN ('credit_note','debit_note') AND c.status <> 'cancelled'), 0)), 0))
               FROM sales_docs d WHERE d.party_id = $1 AND d.book = $2 AND d.kind = $3 AND d.status <> 'cancelled'), 0)::float8 AS credit,
              coalesce((SELECT sum(p.amount) FROM payments p WHERE p.party_id = $1 AND p.book = $2 AND p.refund AND p.kind = $4 AND p.status = 'confirmed'), 0)::float8 AS refunded`,
      [b.partyId, b.book, docKind, b.kind]);
    const room = r2((r?.credit ?? 0) - (r?.refunded ?? 0));
    if (b.amount > room) throw new BadRequestException(room > 0 ? `Only ${rupee(room)} can be refunded: that is the sale return value above what was owed.` : "There is nothing to refund: no sale return exceeds what this party owed.");
  }

  /** One amount, applied to the oldest bills first. What is left over stays as an advance on the party. */
  private async make(ctx: Ctx, key: string | undefined, b: PayIn): Promise<string> {
    this.needBook(b.book, ctx);
    if (key) {
      await this.db.q("SELECT pg_advisory_xact_lock(hashtext($1))", [`${ctx.teamId}:pay:${key}`]);
      const seen = await this.db.one<{ id: string }>("SELECT id FROM payments WHERE idem_key = $1", [key]);
      if (seen) return seen.id;
    }
    if (!(await this.db.one("SELECT 1 FROM parties WHERE id = $1 AND NOT archived FOR UPDATE", [b.partyId]))) throw new BadRequestException("Unknown or archived party");
    const acc = await this.db.one<{ book: Book }>("SELECT book FROM accounts WHERE id = $1 AND NOT archived", [b.accountId]);
    if (!acc) throw new BadRequestException("Unknown or archived account");
    if (acc.book !== b.book) throw new BadRequestException(`That account belongs to the ${acc.book.toUpperCase()} book`);
    const settle = r2(b.amount + b.deduction);
    const today = istToday(), last = new Date(Date.parse(`${today}T00:00:00Z`) + (b.mode === "cheque" ? 180 : 7) * 86_400_000).toISOString().slice(0, 10);
    if (b.date && b.date > last) throw new BadRequestException(b.mode === "cheque" ? `A cheque date can be at most 6 months ahead (up to ${last}).` : `${b.date} is in the future. Use today's date, or choose Cheque for a post-dated cheque.`);
    if (b.kind === "payment" || b.refund) await this.checkFunds(b, acc.book);
    if (b.refund) await this.checkRefund(b);
    let bills = b.refund ? [] : await this.openBills(b.partyId, b.book, b.kind);
    // Paid from one document: money beyond it never lands on another bill unless the user said so ("oldest"); otherwise it stays as an advance.
    if (b.againstId && (b.rest ?? "advance") === "advance") bills = bills.filter((x) => x.id === b.againstId);
    if (b.againstId) bills.sort((x, y) => Number(y.id === b.againstId) - Number(x.id === b.againstId)); // stable: the chosen document first, the others keep their oldest-first order
    let left = b.refund ? 0 : settle; const allocs: { target: string; id: string; amount: number }[] = [];
    for (const bill of bills) { if (left <= 0) break; const a = Math.min(left, r2(bill.outstanding)); allocs.push({ target: bill.target, id: bill.id, amount: r2(a) }); left = r2(left - a); }
    const number = await this.company.next(b.kind, b.book);
    const p = await this.db.one<{ id: string }>(
      `INSERT INTO payments (team_id, kind, book, number, party_id, account_id, amount, deduction, deduction_kind, advance_left, pay_date, note, idem_key, created_by, mode, reference, cheque_status, refund)
       VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,coalesce($11::date, current_date),$12,$13,$14,$15,$16,CASE WHEN $15 = 'cheque' THEN 'pending' END,$17) RETURNING id`,
      [ctx.teamId, b.kind, b.book, number, b.partyId, b.accountId, b.amount, b.deduction, b.deduction > 0 ? b.deductionKind : "", left, b.date ?? null, b.note, key ?? null, ctx.userId, b.mode ?? "cash", b.reference ?? "", b.refund ?? false]);
    await this.insertAllocs(ctx.teamId, b.book, p!.id, allocs);
    return p!.id;
  }

  async create(ctx: Ctx, key: string | undefined, b: PayIn): Promise<PaymentInfo> { return this.get(await this.make(ctx, key, b)); }

  /** Use money received earlier (an advance) against bills that were issued after it. */
  async applyAdvance(ctx: Ctx, partyId: string, book: Book): Promise<{ applied: number }> {
    this.needBook(book, ctx);
    await this.db.q("SELECT 1 FROM parties WHERE id = $1 FOR UPDATE", [partyId]);
    const pays = await this.db.q<{ id: string; adv: number }>(`SELECT id, advance_left::float8 AS adv FROM payments WHERE party_id = $1 AND book = $2 AND kind = 'receipt' AND status = 'confirmed' AND advance_left > 0 ORDER BY pay_date, created_at FOR UPDATE`, [partyId, book]);
    const bills = await this.openBills(partyId, book, "receipt");
    let applied = 0;
    for (const p of pays) {
      let adv = p.adv; const allocs: { target: string; id: string; amount: number }[] = [];
      for (const bill of bills) { if (adv <= 0) break; if (bill.outstanding <= 0) continue; const a = r2(Math.min(adv, bill.outstanding)); allocs.push({ target: bill.target, id: bill.id, amount: a }); bill.outstanding = r2(bill.outstanding - a); adv = r2(adv - a); applied = r2(applied + a); }
      if (allocs.length) { await this.insertAllocs(ctx.teamId, book, p.id, allocs); await this.db.q("UPDATE payments SET advance_left = $2 WHERE id = $1", [p.id, adv]); }
    }
    return { applied };
  }

  /** A receipt that also paid other bills (or kept an advance) stays when one sale is undone: only its share on `invoiceIds` is taken off, the cash it covered returns to the party as an advance. */
  async detach(ctx: Ctx, id: string, invoiceIds: string[], reason: string): Promise<PaymentInfo> {
    const p = await this.db.one<{ book: Book; status: string }>("SELECT book, status FROM payments WHERE id = $1 FOR UPDATE", [id]);
    if (!p) throw new NotFoundException();
    if (p.status === "cancelled") return this.get(id);
    if (p.book === "ch" && !ctx.chManager) throw new ForbiddenException("Only a CH manager can change a CH payment");
    const freed = (await this.db.one<{ n: number }>("SELECT coalesce(sum(amount), 0)::float8 AS n FROM payment_allocations WHERE payment_id = $1 AND invoice_id = ANY($2::uuid[])", [id, invoiceIds]))!.n;
    if (freed <= 0) return this.get(id);
    await this.db.q("DELETE FROM payment_allocations WHERE payment_id = $1 AND invoice_id = ANY($2::uuid[])", [id, invoiceIds]);
    await this.db.q("UPDATE payments SET advance_left = advance_left + $2 WHERE id = $1", [id, freed]);
    await this.commission.reverseForPayment(ctx.teamId, id, "Sale undone", invoiceIds);
    await this.audit.log(ctx.teamId, ctx.userId, "detach", "payment", id, reason, p.book);
    return this.get(id);
  }

  async cancel(ctx: Ctx, id: string, reason: string): Promise<PaymentInfo> {
    const p = await this.db.one<{ book: Book; status: string }>("SELECT book, status FROM payments WHERE id = $1 FOR UPDATE", [id]);
    if (!p) throw new NotFoundException();
    if (p.status === "cancelled") throw new ConflictException("Already cancelled");
    if (p.book === "ch" && !ctx.chManager) throw new ForbiddenException("Only a CH manager can cancel a CH payment");
    await this.db.q("UPDATE payments SET status = 'cancelled', cancel_reason = $2, advance_left = 0 WHERE id = $1", [id, reason]);
    await this.commission.reverseForPayment(ctx.teamId, id, "Receipt cancelled");
    await this.audit.log(ctx.teamId, ctx.userId, "cancel", "payment", id, reason, p.book);
    return this.get(id);
  }

  /** Fix date, how it was paid, reference, note or account of a saved receipt/payment. The amount and what it settled never change. */
  async edit(ctx: Ctx, id: string, b: { date: string; mode: string; reference: string; note: string; accountId: string }): Promise<PaymentInfo> {
    const p = await this.db.one<{ book: Book; status: string; mode: string }>("SELECT book, status, mode FROM payments WHERE id = $1 FOR UPDATE", [id]);
    if (!p) throw new NotFoundException();
    if (p.status !== "confirmed") throw new ConflictException("A cancelled receipt cannot be changed");
    if (p.book === "ch" && !ctx.chManager) throw new ForbiddenException("Only a CH manager can change a CH payment");
    if ((p.mode === "cheque") !== (b.mode === "cheque")) throw new BadRequestException("A cheque cannot be switched to another way, or the other way round. Cancel and enter it again.");
    const acc = await this.db.one<{ id: string }>("SELECT id FROM accounts WHERE id = $1", [b.accountId]);
    if (!acc) throw new BadRequestException("Pick an account");
    await this.db.q("UPDATE payments SET pay_date = $2::date, mode = $3, reference = $4, note = $5, account_id = $6 WHERE id = $1", [id, b.date, b.mode, b.reference, b.note, b.accountId]);
    await this.audit.log(ctx.teamId, ctx.userId, "update", "payment", id, "Receipt details changed", p.book);
    return this.get(id);
  }

  async get(id: string): Promise<PaymentInfo> {
    const p = await this.db.one<Omit<PaymentInfo, "allocations">>(
      `SELECT p.id, p.kind, p.book, p.number, p.party_id AS "partyId", pa.name AS "partyName", p.account_id AS "accountId", p.amount::float8 AS amount, p.deduction::float8 AS deduction,
              p.deduction_kind AS "deductionKind", p.advance_left::float8 AS "advanceLeft", to_char(p.pay_date, 'YYYY-MM-DD') AS date, p.note, p.status, p.cancel_reason AS "cancelReason",
              p.mode, p.reference, p.cheque_status AS "chequeStatus", p.archived
       FROM payments p JOIN parties pa ON pa.id = p.party_id WHERE p.id = $1`, [id]);
    if (!p) throw new NotFoundException();
    const allocations = await this.db.q<PaymentInfo["allocations"][number]>(
      `SELECT CASE WHEN a.invoice_id IS NOT NULL THEN 'invoice' ELSE 'opening' END AS target, coalesce(a.invoice_id, a.opening_id) AS id, coalesce(d.number, nullif(o.ref, ''), 'Opening') AS ref, a.amount::float8 AS amount
       FROM payment_allocations a LEFT JOIN sales_docs d ON d.id = a.invoice_id LEFT JOIN opening_bills o ON o.id = a.opening_id WHERE a.payment_id = $1 ORDER BY d.doc_date NULLS FIRST, o.bill_date NULLS FIRST, a.id`, [id]);
    return { ...p, allocations };
  }

  async list(f: { partyId?: string; kind?: string; mode?: string; from?: string; to?: string; q?: string; cheques?: boolean; archived?: "0"; cursor?: string; page?: number; sort?: string; limit: number }): Promise<{ items: PaymentItem[]; nextCursor: string | null; found?: number }> {
    const where = ["TRUE"]; const args: unknown[] = [];
    const arg = (v: unknown) => { args.push(v); return `$${args.length}`; };
    if (f.partyId) where.push(`p.party_id = ${arg(f.partyId)}::uuid`);
    if (f.kind) where.push(`p.kind = ${arg(f.kind)}`);
    if (f.mode) where.push(`p.mode = ${arg(f.mode)}`);
    if (f.archived === "0") where.push("NOT p.archived");
    if (f.cheques) where.push(`p.mode = 'cheque'`);
    if (f.from) where.push(`p.pay_date >= ${arg(f.from)}::date`);
    if (f.to) where.push(`p.pay_date <= ${arg(f.to)}::date`);
    if (f.q) { const n = arg(`%${f.q.replace(/[\\%_]/g, (c) => `\\${c}`)}%`); where.push(`(p.number ILIKE ${n} OR pa.name ILIKE ${n} OR p.reference ILIKE ${n})`); }
    if (f.cursor && !f.page) {
      let c: { t: string; id: string };
      try { c = z.object({ t: z.string(), id: z.string().uuid() }).parse(JSON.parse(Buffer.from(f.cursor, "base64url").toString())); } catch { throw new BadRequestException("Bad cursor"); }
      where.push(`(p.created_at, p.id) < (${arg(c.t)}::timestamptz, ${arg(c.id)}::uuid)`);
    }
    // Sorting goes with page numbers; the cursor only knows newest first.
    const order = (f.page && { old: "p.pay_date, p.created_at, p.id", high: "p.amount DESC, p.id", low: "p.amount, p.id" }[f.sort ?? ""]) || "p.created_at DESC, p.id DESC";
    const found = f.page ? (await this.db.one<{ n: number }>(`SELECT count(*)::int AS n FROM payments p JOIN parties pa ON pa.id = p.party_id WHERE ${where.join(" AND ")}`, args))!.n : undefined;
    const rows = await this.db.q<PaymentItem & { ts: string }>(
      `SELECT p.id, p.kind, p.book, p.number, p.party_id AS "partyId", pa.name AS "partyName", p.amount::float8 AS amount, p.deduction::float8 AS deduction, to_char(p.pay_date, 'YYYY-MM-DD') AS date, p.status,
              p.mode, p.reference, p.cheque_status AS "chequeStatus", ac.name AS "accountName",
              CASE WHEN p.refund THEN 'Refund' WHEN p.advance_left > 0 AND NOT EXISTS (SELECT 1 FROM payment_allocations a WHERE a.payment_id = p.id) THEN 'Advance'
                   ELSE coalesce((SELECT string_agg(coalesce(d.number, nullif(o.ref, ''), 'Opening'), ', ' ORDER BY d.doc_date NULLS FIRST, a.id) FROM payment_allocations a LEFT JOIN sales_docs d ON d.id = a.invoice_id LEFT JOIN opening_bills o ON o.id = a.opening_id WHERE a.payment_id = p.id), '') ||
                        CASE WHEN p.advance_left > 0 THEN ' + Advance' ELSE '' END END AS against,
              coalesce((SELECT json_agg(json_build_object('id', d.id, 'ref', d.number) ORDER BY d.doc_date, a.id) FROM payment_allocations a JOIN sales_docs d ON d.id = a.invoice_id WHERE a.payment_id = p.id), '[]'::json) AS "againstDocs",
              to_char(p.created_at AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.US"Z"') AS ts
       FROM payments p JOIN parties pa ON pa.id = p.party_id JOIN accounts ac ON ac.id = p.account_id WHERE ${where.join(" AND ")} ORDER BY ${order} LIMIT ${f.limit + 1} OFFSET ${f.page ? (f.page - 1) * f.limit : 0}`, args);
    const page = rows.slice(0, f.limit), last = page[page.length - 1];
    return { items: page.map(({ ts: _t, ...r }) => r), nextCursor: rows.length > f.limit && last ? enc({ t: last.ts, id: last.id }) : null, ...(found === undefined ? {} : { found }) };
  }

  /** Totals for the three cards on top of the Payments screen. Cancelled payments never count. */
  async summary(from: string, to: string): Promise<PaymentSummary> {
    const r = await this.db.one<PaymentSummary>(
      `SELECT coalesce(sum(amount) FILTER (WHERE kind = 'receipt'), 0)::float8 AS received, count(*) FILTER (WHERE kind = 'receipt')::int AS "receivedCount",
              coalesce(sum(amount) FILTER (WHERE kind = 'payment'), 0)::float8 AS paid, count(*) FILTER (WHERE kind = 'payment')::int AS "paidCount",
              coalesce(sum(amount) FILTER (WHERE mode = 'cheque' AND cheque_status = 'pending'), 0)::float8 AS "chequesPending", count(*) FILTER (WHERE mode = 'cheque' AND cheque_status = 'pending')::int AS "chequesPendingCount"
       FROM payments WHERE status = 'confirmed' AND (pay_date BETWEEN $1::date AND $2::date OR (mode = 'cheque' AND cheque_status = 'pending'))`, [from, to]);
    // The month filter applies to received/paid only; pending cheques are counted whenever they were written.
    const m = await this.db.one<{ received: number; receivedCount: number; paid: number; paidCount: number }>(
      `SELECT coalesce(sum(amount) FILTER (WHERE kind = 'receipt'), 0)::float8 AS received, count(*) FILTER (WHERE kind = 'receipt')::int AS "receivedCount",
              coalesce(sum(amount) FILTER (WHERE kind = 'payment'), 0)::float8 AS paid, count(*) FILTER (WHERE kind = 'payment')::int AS "paidCount"
       FROM payments WHERE status = 'confirmed' AND pay_date BETWEEN $1::date AND $2::date`, [from, to]);
    return { ...r!, ...m! };
  }

  /** A cheque clears, or bounces: a bounced cheque cancels the payment so the bills it settled are open again. */
  async cheque(ctx: Ctx, id: string, status: "cleared" | "bounced"): Promise<PaymentInfo> {
    const p = await this.db.one<{ book: Book; chequeStatus: string | null; status: string }>('SELECT book, cheque_status AS "chequeStatus", status FROM payments WHERE id = $1 FOR UPDATE', [id]);
    if (!p) throw new NotFoundException();
    if (p.chequeStatus !== "pending") throw new ConflictException("This is not a pending cheque");
    if (status === "bounced") {
      if (p.book === "ch" && !ctx.chManager) throw new ForbiddenException("Only a CH manager can bounce a CH cheque");
      await this.db.q("UPDATE payments SET cheque_status = 'bounced', status = 'cancelled', cancel_reason = 'Cheque bounced', advance_left = 0 WHERE id = $1", [id]);
      await this.commission.reverseForPayment(ctx.teamId, id, "Cheque bounced");
      await this.audit.log(ctx.teamId, ctx.userId, "cancel", "payment", id, "Cheque bounced", p.book);
    } else await this.db.q("UPDATE payments SET cheque_status = 'cleared' WHERE id = $1", [id]);
    return this.get(id);
  }

  /** Every line that changes what the party owes, with a running balance. Positive: the party owes us. */
  async ledger(partyId: string, book: Book, ctx: Ctx): Promise<{ rows: LedgerRow[]; closing: number }> {
    this.needBook(book, ctx);
    if (!(await this.db.one("SELECT 1 FROM parties WHERE id = $1", [partyId]))) throw new NotFoundException();
    const rows = await this.db.q<LedgerRow>(
      `WITH r AS (
         SELECT o.bill_date AS dt, o.created_at AS ts, 'opening' AS kind, coalesce(nullif(o.ref, ''), 'Opening') AS ref, NULL::text AS rid, CASE WHEN o.type = 'receivable' THEN o.amount ELSE 0 END AS dr, CASE WHEN o.type = 'payable' THEN o.amount ELSE 0 END AS cr
           FROM opening_bills o WHERE o.party_id = $1 AND o.book = $2
         UNION ALL SELECT d.doc_date, d.created_at, d.kind, d.number, d.id::text, CASE WHEN d.kind IN ('invoice', 'debit_note') THEN d.total ELSE 0 END, CASE WHEN d.kind IN ('credit_note', 'bill') THEN d.total ELSE 0 END
           FROM sales_docs d WHERE d.party_id = $1 AND d.book = $2 AND d.kind IN ('invoice', 'credit_note', 'bill', 'debit_note') AND d.status <> 'cancelled'
         UNION ALL SELECT p.pay_date, p.created_at, p.kind, p.number, p.id::text, CASE WHEN p.kind = 'payment' THEN p.amount ELSE 0 END, CASE WHEN p.kind = 'receipt' THEN p.amount ELSE 0 END
           FROM payments p WHERE p.party_id = $1 AND p.book = $2 AND p.status = 'confirmed' AND p.amount > 0
         UNION ALL SELECT p.pay_date, p.created_at + interval '1 microsecond', p.deduction_kind, p.number, p.id::text, CASE WHEN p.kind = 'payment' THEN p.deduction ELSE 0 END, CASE WHEN p.kind = 'receipt' THEN p.deduction ELSE 0 END
           FROM payments p WHERE p.party_id = $1 AND p.book = $2 AND p.status = 'confirmed' AND p.deduction > 0)
       SELECT to_char(dt, 'YYYY-MM-DD') AS date, kind, ref, rid AS id, dr::float8 AS debit, cr::float8 AS credit, sum(dr - cr) OVER (ORDER BY dt, ts)::float8 AS balance FROM r ORDER BY dt, ts`, [partyId, book]);
    const last = rows[rows.length - 1];
    return { rows: rows.map((r) => ({ ...r, balance: r2(r.balance) })), closing: last ? r2(last.balance) : 0 };
  }

  async balances(): Promise<AccountBalance[]> {
    return this.db.q<AccountBalance>(
      `SELECT a.id, a.name, a.kind, a.book, (a.opening_amount
          + coalesce((SELECT sum(CASE WHEN p.kind = 'receipt' THEN p.amount ELSE -p.amount END) FROM payments p WHERE p.account_id = a.id AND p.status = 'confirmed'), 0)
          - coalesce((SELECT sum(e.amount) FROM expenses e WHERE e.account_id = a.id), 0)
          - coalesce((SELECT sum(t.amount) FROM account_transfers t WHERE t.from_account_id = a.id), 0)
          + coalesce((SELECT sum(t.amount) FROM account_transfers t WHERE t.to_account_id = a.id), 0))::float8 AS balance,
          coalesce(m.last4, '') AS last4, coalesce(m.note, '') AS note, to_char(m.last_matched_at AT TIME ZONE 'Asia/Kolkata', 'YYYY-MM-DD') AS "lastMatchedAt"
       FROM accounts a LEFT JOIN account_meta m ON m.account_id = a.id WHERE NOT a.archived ORDER BY a.kind, lower(a.name)`);
  }

  async setMeta(ctx: Ctx, accountId: string, b: { last4: string; note: string }): Promise<AccountBalance[]> {
    const acc = await this.db.one<{ book: Book }>("SELECT book FROM accounts WHERE id = $1", [accountId]);
    if (!acc) throw new NotFoundException();
    this.needBook(acc.book, ctx);
    await this.db.q(`INSERT INTO account_meta (team_id, account_id, book, last4, note) VALUES ($1,$2,$3,$4,$5) ON CONFLICT (team_id, account_id) DO UPDATE SET last4 = $4, note = $5`, [ctx.teamId, accountId, acc.book, b.last4, b.note]);
    return this.balances();
  }

  async addExpense(ctx: Ctx, b: { accountId: string; category: string; amount: number; date?: string; note: string; mode?: string; paidTo?: string }): Promise<ExpenseItem[]> {
    await onceWithin(this.db, ctx.userId, "expense", b);
    const acc = await this.db.one<{ book: Book }>("SELECT book FROM accounts WHERE id = $1 AND NOT archived", [b.accountId]);
    if (!acc) throw new BadRequestException("Unknown or archived account");
    this.needBook(acc.book, ctx);
    await this.db.q(`INSERT INTO expenses (team_id, book, account_id, category, amount, exp_date, note, created_by, mode, paid_to) VALUES ($1,$2,$3,$4,$5,coalesce($6::date, current_date),$7,$8,$9,$10)`, [ctx.teamId, acc.book, b.accountId, b.category, b.amount, b.date ?? null, b.note, ctx.userId, b.mode ?? "cash", b.paidTo ?? ""]);
    return this.expenses();
  }

  async expenseReport(f: { from?: string; to?: string; category?: string; mode?: string; q?: string }): Promise<ExpenseReport> {
    const where = ["TRUE"]; const args: unknown[] = [];
    const arg = (v: unknown) => { args.push(v); return `$${args.length}`; };
    if (f.from) where.push(`e.exp_date >= ${arg(f.from)}::date`);
    if (f.to) where.push(`e.exp_date <= ${arg(f.to)}::date`);
    if (f.category) where.push(`e.category = ${arg(f.category)}`);
    if (f.mode) where.push(`e.mode = ${arg(f.mode)}`);
    if (f.q) { const n = arg(`%${f.q.replace(/[\\%_]/g, (c) => `\\${c}`)}%`); where.push(`(e.note ILIKE ${n} OR e.paid_to ILIKE ${n} OR e.category ILIKE ${n})`); }
    const items = await this.db.q<ExpenseReport["items"][number]>(
      `SELECT e.id, e.account_id AS "accountId", e.book, to_char(e.exp_date, 'YYYY-MM-DD') AS date, e.category, e.paid_to AS "paidTo", e.mode, e.note, e.amount::float8 AS amount, ac.name AS "accountName"
       FROM expenses e JOIN accounts ac ON ac.id = e.account_id WHERE ${where.join(" AND ")} ORDER BY e.exp_date DESC, e.created_at DESC LIMIT 500`, args);
    const by = new Map<string, number>();
    for (const i of items) by.set(i.category, r2((by.get(i.category) ?? 0) + i.amount));
    const top = [...by.entries()].sort((a, b) => b[1] - a[1])[0];
    const cats = await this.db.q<{ category: string }>("SELECT DISTINCT category FROM expenses ORDER BY category");
    return { items, total: r2(items.reduce((a, i) => a + i.amount, 0)), count: items.length, biggest: top ? { category: top[0], amount: top[1] } : null, categories: cats.map((c) => c.category) };
  }

  async editExpense(ctx: Ctx, id: string, b: { accountId: string; category: string; amount: number; date?: string; note: string; mode?: string; paidTo?: string }): Promise<void> {
    const e = await this.db.one<{ book: Book }>("SELECT book FROM expenses WHERE id = $1 FOR UPDATE", [id]);
    if (!e) throw new NotFoundException();
    if (e.book === "ch" && !ctx.chManager) throw new ForbiddenException("Only a CH manager can change a CH expense");
    if (await this.db.one("SELECT 1 FROM bank_entries WHERE match_kind = 'expense' AND match_id = $1", [id])) throw new ConflictException("This expense is matched to a bank entry. Unmatch it first.");
    const acc = await this.db.one<{ book: Book }>("SELECT book FROM accounts WHERE id = $1 AND NOT archived", [b.accountId]);
    if (!acc) throw new BadRequestException("Unknown or archived account");
    this.needBook(acc.book, ctx);
    await this.db.q("UPDATE expenses SET book = $2, account_id = $3, category = $4, amount = $5, exp_date = coalesce($6::date, exp_date), note = $7, mode = $8, paid_to = $9 WHERE id = $1", [id, acc.book, b.accountId, b.category, b.amount, b.date ?? null, b.note, b.mode ?? "cash", b.paidTo ?? ""]);
    await this.audit.log(ctx.teamId, ctx.userId, "update", "expense", id, `${b.category} ${b.amount}`, acc.book);
  }
  async deleteExpense(ctx: Ctx, id: string): Promise<void> {
    const e = await this.db.one<{ book: Book; category: string; amount: number; note: string; date: string }>("SELECT book, category, amount::float8 AS amount, note, to_char(exp_date, 'DD/MM/YYYY') AS date FROM expenses WHERE id = $1 FOR UPDATE", [id]);
    if (!e) throw new NotFoundException();
    if (e.book === "ch" && !ctx.chManager) throw new ForbiddenException("Only a CH manager can delete a CH expense");
    if (await this.db.one("SELECT 1 FROM bank_entries WHERE match_kind = 'expense' AND match_id = $1", [id])) throw new ConflictException("This expense is matched to a bank entry");
    await this.archive.keep("expense", "expenses", id, "payments", `${e.category}, ${rs(e.amount)}`, [e.date, e.note].filter(Boolean).join(", "), [], e.book);
    await this.db.q("DELETE FROM expenses WHERE id = $1", [id]);
    await this.audit.log(ctx.teamId, ctx.userId, "delete", "expense", id, "", e.book);
  }
  expenses(): Promise<ExpenseItem[]> {
    return this.db.q<ExpenseItem>(`SELECT id, book, account_id AS "accountId", category, amount::float8 AS amount, to_char(exp_date, 'YYYY-MM-DD') AS date, note FROM expenses ORDER BY exp_date DESC, created_at DESC LIMIT 200`);
  }

  async transfer(ctx: Ctx, b: { fromAccountId: string; toAccountId: string; amount: number; date?: string; note: string }) {
    await onceWithin(this.db, ctx.userId, "account-transfer", b);
    const accs = await this.db.q<{ id: string; book: Book }>("SELECT id, book FROM accounts WHERE id = ANY($1::uuid[]) AND NOT archived", [[b.fromAccountId, b.toAccountId]]);
    const from = accs.find((a) => a.id === b.fromAccountId), to = accs.find((a) => a.id === b.toAccountId);
    if (!from || !to) throw new BadRequestException("Unknown or archived account");
    if (from.book !== to.book) this.needBook("ch", ctx);
    this.needBook(from.book, ctx); this.needBook(to.book, ctx);
    await this.db.q(`INSERT INTO account_transfers (team_id, from_book, to_book, from_account_id, to_account_id, amount, tr_date, note, created_by) VALUES ($1,$2,$3,$4,$5,$6,coalesce($7::date, current_date),$8,$9)`,
      [ctx.teamId, from.book, to.book, b.fromAccountId, b.toAccountId, b.amount, b.date ?? null, b.note, ctx.userId]);
    return this.balances();
  }

  transfers(): Promise<TransferItem[]> {
    return this.db.q<TransferItem>(`SELECT t.id, to_char(t.tr_date, 'YYYY-MM-DD') AS date, t.from_account_id AS "fromAccountId", t.to_account_id AS "toAccountId", fa.name AS "fromName", ta.name AS "toName", t.amount::float8 AS amount, t.note
      FROM account_transfers t JOIN accounts fa ON fa.id = t.from_account_id JOIN accounts ta ON ta.id = t.to_account_id ORDER BY t.tr_date DESC, t.created_at DESC LIMIT 50`);
  }
  async editTransfer(ctx: Ctx, id: string, b: { fromAccountId: string; toAccountId: string; amount: number; date?: string; note: string }) {
    const t = await this.db.one<{ from_book: Book; to_book: Book }>("SELECT from_book, to_book FROM account_transfers WHERE id = $1 FOR UPDATE", [id]);
    if (!t) throw new NotFoundException();
    this.needBook(t.from_book, ctx); this.needBook(t.to_book, ctx);
    const accs = await this.db.q<{ id: string; book: Book }>("SELECT id, book FROM accounts WHERE id = ANY($1::uuid[]) AND NOT archived", [[b.fromAccountId, b.toAccountId]]);
    const from = accs.find((a) => a.id === b.fromAccountId), to = accs.find((a) => a.id === b.toAccountId);
    if (!from || !to) throw new BadRequestException("Unknown or archived account");
    this.needBook(from.book, ctx); this.needBook(to.book, ctx);
    await this.db.q("UPDATE account_transfers SET from_book = $2, to_book = $3, from_account_id = $4, to_account_id = $5, amount = $6, tr_date = coalesce($7::date, tr_date), note = $8 WHERE id = $1", [id, from.book, to.book, b.fromAccountId, b.toAccountId, b.amount, b.date ?? null, b.note]);
    await this.audit.log(ctx.teamId, ctx.userId, "update", "transfer", id, `${b.amount}`, from.book);
    return this.balances();
  }
  async deleteTransfer(ctx: Ctx, id: string) {
    const t = await this.db.one<{ from_book: Book; to_book: Book; amount: number; date: string; way: string }>(`SELECT t.from_book, t.to_book, t.amount::float8 AS amount, to_char(t.tr_date, 'DD/MM/YYYY') AS date, fa.name || ' to ' || ta.name AS way
      FROM account_transfers t JOIN accounts fa ON fa.id = t.from_account_id JOIN accounts ta ON ta.id = t.to_account_id WHERE t.id = $1 FOR UPDATE OF t`, [id]);
    if (!t) throw new NotFoundException();
    this.needBook(t.from_book, ctx); this.needBook(t.to_book, ctx);
    await this.archive.keep("transfer", "account_transfers", id, "payments", `${rs(t.amount)}, ${t.way}`, t.date, [], t.from_book === "ch" || t.to_book === "ch" ? "ch" : "gst");
    await this.db.q("DELETE FROM account_transfers WHERE id = $1", [id]);
    await this.audit.log(ctx.teamId, ctx.userId, "delete", "transfer", id, `${t.amount}`, t.from_book);
    return this.balances();
  }

  /**
   * The day book: money movements only (receipts, payments, expenses, transfers), in time order. Invoices and bills are not here:
   * a credit sale moves no money. Transfers show both sides but are left out of the In and Out totals, because they only move money between accounts.
   */
  async dayEntries(from: string, to: string, book?: Book): Promise<DayEntries> {
    const rows = await this.db.q<DayEntries["rows"][number]>(
      `SELECT to_char(x.dt, 'YYYY-MM-DD') AS date, to_char(x.ts AT TIME ZONE 'Asia/Kolkata', 'HH24:MI') AS time, x.kind, x.type, x.ref, x.party, x.account, x."accountId", x."inAmt", x."outAmt", x.book, x."docId" FROM (
         SELECT p.pay_date AS dt, p.created_at AS ts, p.kind, CASE p.kind WHEN 'receipt' THEN 'Receipt' ELSE 'Payment' END AS type, p.number AS ref, pa.name AS party, ac.name AS account, ac.id AS "accountId",
                CASE WHEN p.kind = 'receipt' THEN p.amount ELSE 0 END::float8 AS "inAmt", CASE WHEN p.kind = 'payment' THEN p.amount ELSE 0 END::float8 AS "outAmt", p.book, p.id AS "docId"
           FROM payments p JOIN parties pa ON pa.id = p.party_id JOIN accounts ac ON ac.id = p.account_id WHERE p.status = 'confirmed' AND p.amount > 0 AND p.pay_date BETWEEN $1::date AND $2::date
         UNION ALL SELECT e.exp_date, e.created_at, 'expense', 'Expense', e.category, e.paid_to, ac.name, ac.id, 0, e.amount::float8, e.book, NULL::uuid
           FROM expenses e JOIN accounts ac ON ac.id = e.account_id WHERE e.exp_date BETWEEN $1::date AND $2::date
         UNION ALL SELECT t.tr_date, t.created_at, 'transfer', 'Transfer', fa.name || ' to ' || ta.name, '', fa.name, fa.id, 0, t.amount::float8, fa.book, NULL::uuid
           FROM account_transfers t JOIN accounts fa ON fa.id = t.from_account_id JOIN accounts ta ON ta.id = t.to_account_id WHERE t.tr_date BETWEEN $1::date AND $2::date
         UNION ALL SELECT t.tr_date, t.created_at, 'transfer', 'Transfer', fa.name || ' to ' || ta.name, '', ta.name, ta.id, t.amount::float8, 0, ta.book, NULL::uuid
           FROM account_transfers t JOIN accounts fa ON fa.id = t.from_account_id JOIN accounts ta ON ta.id = t.to_account_id WHERE t.tr_date BETWEEN $1::date AND $2::date
       ) x WHERE ($3::text IS NULL OR x.book = $3) ORDER BY x.dt, x.ts`, [from, to, book ?? null]);
    const real = rows.filter((r) => r.kind !== "transfer");
    return { rows, totalIn: r2(real.reduce((a, r) => a + r.inAmt, 0)), totalOut: r2(real.reduce((a, r) => a + r.outAmt, 0)) };
  }

  // ---- bank statement matching ----
  async bankEntries(accountId: string | undefined, status: "open" | "matched" | "ignored" = "open"): Promise<BankEntry[]> {
    const rows = await this.db.q<BankEntry & { matchKind: string | null }>(
      `SELECT b.id, b.account_id AS "accountId", to_char(b.entry_date, 'YYYY-MM-DD') AS date, b.text, b.amount::float8 AS amount, b.match_kind IS NOT NULL AS matched, b.match_kind AS "matchKind",
              coalesce((SELECT p.number FROM payments p WHERE b.match_kind = 'payment' AND p.id = b.match_id), (SELECT e.category FROM expenses e WHERE b.match_kind = 'expense' AND e.id = b.match_id), '') AS "matchRef"
       FROM bank_entries b WHERE ($1::uuid IS NULL OR b.account_id = $1) AND (CASE $2::text
              WHEN 'matched' THEN b.match_kind IS NOT NULL
              WHEN 'ignored' THEN b.ignored_at IS NOT NULL
              ELSE b.match_kind IS NULL AND b.ignored_at IS NULL END)
       ORDER BY b.entry_date DESC, b.created_at DESC LIMIT 200`, [accountId ?? null, status]);
    for (const r of rows) {
      r.candidates = [];
      if (r.matched || status !== "open") continue;
      const pays = await this.db.q<{ id: string; ref: string }>(
        `SELECT p.id, p.number AS ref FROM payments p WHERE p.account_id = $1 AND p.status = 'confirmed' AND p.amount = abs($2::numeric) AND (p.kind = 'receipt') = ($2::numeric > 0)
           AND NOT EXISTS (SELECT 1 FROM bank_entries x WHERE x.match_kind = 'payment' AND x.match_id = p.id) AND abs(p.pay_date - $3::date) <= 7 ORDER BY abs(p.pay_date - $3::date) LIMIT 3`, [r.accountId, r.amount, r.date]);
      r.candidates.push(...pays.map((p) => ({ kind: "payment" as const, id: p.id, ref: p.ref })));
      if (r.amount < 0) {
        const exps = await this.db.q<{ id: string; ref: string }>(
          `SELECT e.id, e.category AS ref FROM expenses e WHERE e.account_id = $1 AND e.amount = abs($2::numeric) AND NOT EXISTS (SELECT 1 FROM bank_entries x WHERE x.match_kind = 'expense' AND x.match_id = e.id) AND abs(e.exp_date - $3::date) <= 7 LIMIT 3`, [r.accountId, r.amount, r.date]);
        r.candidates.push(...exps.map((e) => ({ kind: "expense" as const, id: e.id, ref: e.ref })));
      }
    }
    return rows.map(({ matchKind: _k, ...r }) => r);
  }

  async importBank(ctx: Ctx, b: { accountId: string; rows: { date: string; text: string; amount: number }[] }): Promise<BankEntry[]> {
    const acc = await this.db.one<{ book: Book; kind: string }>("SELECT book, kind FROM accounts WHERE id = $1 AND NOT archived", [b.accountId]);
    if (!acc) throw new BadRequestException("Unknown or archived account");
    this.needBook(acc.book, ctx);
    for (const r of b.rows) {
      if (await this.db.one("SELECT 1 FROM bank_entries WHERE account_id = $1 AND entry_date = $2::date AND text = $3 AND amount = $4", [b.accountId, r.date, r.text, r.amount])) continue;
      await this.db.q("INSERT INTO bank_entries (team_id, book, account_id, entry_date, text, amount, created_by) VALUES ($1,$2,$3,$4,$5,$6,$7)", [ctx.teamId, acc.book, b.accountId, r.date, r.text, r.amount, ctx.userId]);
    }
    return this.bankEntries(b.accountId, "open");
  }

  /** Match a statement line to a payment or expense already recorded, or record it now from a party or as an expense. */
  async matchBank(ctx: Ctx, id: string, m: { to: "payment" | "expense" | "party"; id?: string; partyId?: string; category?: string }): Promise<BankEntry[]> {
    const e = await this.db.one<{ accountId: string; book: Book; date: string; text: string; amount: number; matched: boolean; ignored: boolean }>(
      `SELECT account_id AS "accountId", book, to_char(entry_date, 'YYYY-MM-DD') AS date, text, amount::float8 AS amount, match_kind IS NOT NULL AS matched, ignored_at IS NOT NULL AS ignored FROM bank_entries WHERE id = $1 FOR UPDATE`, [id]);
    if (!e) throw new NotFoundException();
    if (e.matched) throw new ConflictException("Already matched");
    if (e.ignored) throw new ConflictException("This line is ignored. Restore it first");
    let kind: "payment" | "expense", target: string;
    if (m.to === "party") {
      target = await this.make(ctx, undefined, { kind: e.amount > 0 ? "receipt" : "payment", mode: "bank", reference: e.text.slice(0, 60), partyId: m.partyId!, accountId: e.accountId, book: e.book, amount: Math.abs(e.amount), deduction: 0, date: e.date, note: "From bank statement" });
      kind = "payment";
    } else if (m.to === "expense") {
      if (e.amount > 0) throw new BadRequestException("Money in cannot be an expense");
      const x = await this.db.one<{ id: string }>(`INSERT INTO expenses (team_id, book, account_id, category, amount, exp_date, note, created_by, mode, paid_to) VALUES ($1,$2,$3,$4,$5,$6::date,$7,$8,'bank',$9) RETURNING id`,
        [ctx.teamId, e.book, e.accountId, m.category || "Other", Math.abs(e.amount), e.date, "From bank statement", ctx.userId, e.text.slice(0, 80)]);
      target = x!.id; kind = "expense";
    } else {
      const ok = await this.db.one("SELECT 1 FROM payments WHERE id = $1 AND account_id = $2 AND status = 'confirmed'", [m.id, e.accountId]);
      if (!ok) throw new BadRequestException("That payment is not in this account");
      target = m.id!; kind = "payment";
    }
    await this.db.q("UPDATE bank_entries SET match_kind = $2, match_id = $3, matched_at = now(), created_match = $4 WHERE id = $1", [id, kind, target, m.to !== "payment"]);
    await this.db.q(`INSERT INTO account_meta (team_id, account_id, book, last_matched_at) VALUES ($1,$2,$3,now()) ON CONFLICT (team_id, account_id) DO UPDATE SET last_matched_at = now()`, [ctx.teamId, e.accountId, e.book]);
    return this.bankEntries(e.accountId, "open");
  }

  /** A line that is not a real bank entry (or is already dealt with elsewhere) is ignored; Restore puts it back in the open list. */
  async ignoreBank(id: string, ignore: boolean): Promise<BankEntry[]> {
    const e = await this.db.one<{ accountId: string; matched: boolean }>("SELECT account_id AS \"accountId\", match_kind IS NOT NULL AS matched FROM bank_entries WHERE id = $1 FOR UPDATE", [id]);
    if (!e) throw new NotFoundException();
    if (ignore && e.matched) throw new ConflictException("This line is matched. Undo the match first");
    await this.db.q("UPDATE bank_entries SET ignored_at = CASE WHEN $2 THEN now() ELSE NULL END WHERE id = $1", [id, ignore]);
    return this.bankEntries(e.accountId, "open");
  }

  /** Undo a match. A payment or expense that the match itself created is removed again (a payment is cancelled, with the reason kept); one that was only linked is left as it was. */
  async unmatchBank(ctx: Ctx, id: string): Promise<BankEntry[]> {
    const e = await this.db.one<{ accountId: string; kind: string | null; target: string | null; created: boolean }>(
      'SELECT account_id AS "accountId", match_kind AS kind, match_id AS target, created_match AS created FROM bank_entries WHERE id = $1 FOR UPDATE', [id]);
    if (!e) throw new NotFoundException();
    if (!e.kind || !e.target) throw new ConflictException("This line is not matched");
    await this.db.q("UPDATE bank_entries SET match_kind = NULL, match_id = NULL, matched_at = NULL, created_match = false WHERE id = $1", [id]);
    if (e.created && e.kind === "expense") await this.deleteExpense(ctx, e.target);
    if (e.created && e.kind === "payment") await this.cancel(ctx, e.target, "Bank match undone");
    return this.bankEntries(e.accountId, "open");
  }
}
