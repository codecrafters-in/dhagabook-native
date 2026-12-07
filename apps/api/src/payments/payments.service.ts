import { BadRequestException, ConflictException, ForbiddenException, Injectable, NotFoundException } from "@nestjs/common";
import { z } from "zod";
import { r2, type AccountBalance, type DayBook, type DayBookRow, type ExpenseItem, type LedgerRow, type OpenBill, type PaymentInfo, type PaymentItem } from "@dhagabook/shared";
import { Db } from "../db/db.service";
import { CompanyService } from "../settings/company.service";
import { AuditService } from "../audit/audit.service";
import type { Ctx } from "../sales/sales.service";

type Book = "gst" | "ch";
const enc = (o: object) => Buffer.from(JSON.stringify(o)).toString("base64url");
interface PayIn { kind: "receipt" | "payment"; partyId: string; accountId: string; book: Book; amount: number; deduction: number; deductionKind?: string; date?: string; note: string }

@Injectable()
export class PaymentsService {
  constructor(private readonly db: Db, private readonly company: CompanyService, private readonly audit: AuditService) {}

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
    for (const x of a) await this.db.q(`INSERT INTO payment_allocations (team_id, book, payment_id, invoice_id, opening_id, amount) VALUES ($1,$2,$3,$4,$5,$6)`,
      [teamId, book, paymentId, x.target === "invoice" ? x.id : null, x.target === "opening" ? x.id : null, x.amount]);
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
    const bills = await this.openBills(b.partyId, b.book, b.kind);
    let left = settle; const allocs: { target: string; id: string; amount: number }[] = [];
    for (const bill of bills) { if (left <= 0) break; const a = Math.min(left, r2(bill.outstanding)); allocs.push({ target: bill.target, id: bill.id, amount: r2(a) }); left = r2(left - a); }
    const number = await this.company.next(b.kind, b.book);
    const p = await this.db.one<{ id: string }>(
      `INSERT INTO payments (team_id, kind, book, number, party_id, account_id, amount, deduction, deduction_kind, advance_left, pay_date, note, idem_key, created_by)
       VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,coalesce($11::date, current_date),$12,$13,$14) RETURNING id`,
      [ctx.teamId, b.kind, b.book, number, b.partyId, b.accountId, b.amount, b.deduction, b.deduction > 0 ? b.deductionKind : "", left, b.date ?? null, b.note, key ?? null, ctx.userId]);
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

  async cancel(ctx: Ctx, id: string, reason: string): Promise<PaymentInfo> {
    const p = await this.db.one<{ book: Book; status: string }>("SELECT book, status FROM payments WHERE id = $1 FOR UPDATE", [id]);
    if (!p) throw new NotFoundException();
    if (p.status === "cancelled") throw new ConflictException("Already cancelled");
    if (p.book === "ch" && !ctx.chManager) throw new ForbiddenException("Only a CH manager can cancel a CH payment");
    await this.db.q("UPDATE payments SET status = 'cancelled', cancel_reason = $2, advance_left = 0 WHERE id = $1", [id, reason]);
    await this.audit.log(ctx.teamId, ctx.userId, "cancel", "payment", id, reason, p.book);
    return this.get(id);
  }

  async get(id: string): Promise<PaymentInfo> {
    const p = await this.db.one<Omit<PaymentInfo, "allocations">>(
      `SELECT p.id, p.kind, p.book, p.number, p.party_id AS "partyId", pa.name AS "partyName", p.account_id AS "accountId", p.amount::float8 AS amount, p.deduction::float8 AS deduction,
              p.deduction_kind AS "deductionKind", p.advance_left::float8 AS "advanceLeft", to_char(p.pay_date, 'YYYY-MM-DD') AS date, p.note, p.status, p.cancel_reason AS "cancelReason"
       FROM payments p JOIN parties pa ON pa.id = p.party_id WHERE p.id = $1`, [id]);
    if (!p) throw new NotFoundException();
    const allocations = await this.db.q<PaymentInfo["allocations"][number]>(
      `SELECT CASE WHEN a.invoice_id IS NOT NULL THEN 'invoice' ELSE 'opening' END AS target, coalesce(a.invoice_id, a.opening_id) AS id, coalesce(d.number, nullif(o.ref, ''), 'Opening') AS ref, a.amount::float8 AS amount
       FROM payment_allocations a LEFT JOIN sales_docs d ON d.id = a.invoice_id LEFT JOIN opening_bills o ON o.id = a.opening_id WHERE a.payment_id = $1 ORDER BY d.doc_date NULLS FIRST, o.bill_date NULLS FIRST, a.id`, [id]);
    return { ...p, allocations };
  }

  async list(f: { partyId?: string; kind?: string; cursor?: string; limit: number }): Promise<{ items: PaymentItem[]; nextCursor: string | null }> {
    const where = ["TRUE"]; const args: unknown[] = [];
    const arg = (v: unknown) => { args.push(v); return `$${args.length}`; };
    if (f.partyId) where.push(`p.party_id = ${arg(f.partyId)}::uuid`);
    if (f.kind) where.push(`p.kind = ${arg(f.kind)}`);
    if (f.cursor) {
      let c: { t: string; id: string };
      try { c = z.object({ t: z.string(), id: z.string().uuid() }).parse(JSON.parse(Buffer.from(f.cursor, "base64url").toString())); } catch { throw new BadRequestException("Bad cursor"); }
      where.push(`(p.created_at, p.id) < (${arg(c.t)}::timestamptz, ${arg(c.id)}::uuid)`);
    }
    const rows = await this.db.q<PaymentItem & { ts: string }>(
      `SELECT p.id, p.kind, p.book, p.number, pa.name AS "partyName", p.amount::float8 AS amount, p.deduction::float8 AS deduction, to_char(p.pay_date, 'YYYY-MM-DD') AS date, p.status,
              to_char(p.created_at AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.US"Z"') AS ts
       FROM payments p JOIN parties pa ON pa.id = p.party_id WHERE ${where.join(" AND ")} ORDER BY p.created_at DESC, p.id DESC LIMIT ${f.limit + 1}`, args);
    const page = rows.slice(0, f.limit), last = page[page.length - 1];
    return { items: page.map(({ ts: _t, ...r }) => r), nextCursor: rows.length > f.limit && last ? enc({ t: last.ts, id: last.id }) : null };
  }

  /** Every line that changes what the party owes, with a running balance. Positive: the party owes us. */
  async ledger(partyId: string, book: Book, ctx: Ctx): Promise<{ rows: LedgerRow[]; closing: number }> {
    this.needBook(book, ctx);
    if (!(await this.db.one("SELECT 1 FROM parties WHERE id = $1", [partyId]))) throw new NotFoundException();
    const rows = await this.db.q<LedgerRow>(
      `WITH r AS (
         SELECT o.bill_date AS dt, o.created_at AS ts, 'opening' AS kind, coalesce(nullif(o.ref, ''), 'Opening') AS ref, CASE WHEN o.type = 'receivable' THEN o.amount ELSE 0 END AS dr, CASE WHEN o.type = 'payable' THEN o.amount ELSE 0 END AS cr
           FROM opening_bills o WHERE o.party_id = $1 AND o.book = $2
         UNION ALL SELECT d.doc_date, d.created_at, d.kind, d.number, CASE WHEN d.kind IN ('invoice', 'debit_note') THEN d.total ELSE 0 END, CASE WHEN d.kind IN ('credit_note', 'bill') THEN d.total ELSE 0 END
           FROM sales_docs d WHERE d.party_id = $1 AND d.book = $2 AND d.kind IN ('invoice', 'credit_note', 'bill', 'debit_note') AND d.status <> 'cancelled'
         UNION ALL SELECT p.pay_date, p.created_at, p.kind, p.number, CASE WHEN p.kind = 'payment' THEN p.amount ELSE 0 END, CASE WHEN p.kind = 'receipt' THEN p.amount ELSE 0 END
           FROM payments p WHERE p.party_id = $1 AND p.book = $2 AND p.status = 'confirmed' AND p.amount > 0
         UNION ALL SELECT p.pay_date, p.created_at + interval '1 microsecond', p.deduction_kind, p.number, CASE WHEN p.kind = 'payment' THEN p.deduction ELSE 0 END, CASE WHEN p.kind = 'receipt' THEN p.deduction ELSE 0 END
           FROM payments p WHERE p.party_id = $1 AND p.book = $2 AND p.status = 'confirmed' AND p.deduction > 0)
       SELECT to_char(dt, 'YYYY-MM-DD') AS date, kind, ref, dr::float8 AS debit, cr::float8 AS credit, sum(dr - cr) OVER (ORDER BY dt, ts)::float8 AS balance FROM r ORDER BY dt, ts`, [partyId, book]);
    const last = rows[rows.length - 1];
    return { rows: rows.map((r) => ({ ...r, balance: r2(r.balance) })), closing: last ? r2(last.balance) : 0 };
  }

  async balances(): Promise<AccountBalance[]> {
    return this.db.q<AccountBalance>(
      `SELECT a.id, a.name, a.kind, a.book, (a.opening_amount
          + coalesce((SELECT sum(CASE WHEN p.kind = 'receipt' THEN p.amount ELSE -p.amount END) FROM payments p WHERE p.account_id = a.id AND p.status = 'confirmed'), 0)
          - coalesce((SELECT sum(e.amount) FROM expenses e WHERE e.account_id = a.id), 0)
          - coalesce((SELECT sum(t.amount) FROM account_transfers t WHERE t.from_account_id = a.id), 0)
          + coalesce((SELECT sum(t.amount) FROM account_transfers t WHERE t.to_account_id = a.id), 0))::float8 AS balance
       FROM accounts a WHERE NOT a.archived ORDER BY a.kind, lower(a.name)`);
  }

  async addExpense(ctx: Ctx, b: { accountId: string; category: string; amount: number; date?: string; note: string }): Promise<ExpenseItem[]> {
    const acc = await this.db.one<{ book: Book }>("SELECT book FROM accounts WHERE id = $1 AND NOT archived", [b.accountId]);
    if (!acc) throw new BadRequestException("Unknown or archived account");
    this.needBook(acc.book, ctx);
    await this.db.q(`INSERT INTO expenses (team_id, book, account_id, category, amount, exp_date, note, created_by) VALUES ($1,$2,$3,$4,$5,coalesce($6::date, current_date),$7,$8)`, [ctx.teamId, acc.book, b.accountId, b.category, b.amount, b.date ?? null, b.note, ctx.userId]);
    return this.expenses();
  }
  expenses(): Promise<ExpenseItem[]> {
    return this.db.q<ExpenseItem>(`SELECT id, book, account_id AS "accountId", category, amount::float8 AS amount, to_char(exp_date, 'YYYY-MM-DD') AS date, note FROM expenses ORDER BY exp_date DESC, created_at DESC LIMIT 200`);
  }

  async transfer(ctx: Ctx, b: { fromAccountId: string; toAccountId: string; amount: number; date?: string; note: string }) {
    const accs = await this.db.q<{ id: string; book: Book }>("SELECT id, book FROM accounts WHERE id = ANY($1::uuid[]) AND NOT archived", [[b.fromAccountId, b.toAccountId]]);
    const from = accs.find((a) => a.id === b.fromAccountId), to = accs.find((a) => a.id === b.toAccountId);
    if (!from || !to) throw new BadRequestException("Unknown or archived account");
    if (from.book !== to.book) this.needBook("ch", ctx);
    this.needBook(from.book, ctx); this.needBook(to.book, ctx);
    await this.db.q(`INSERT INTO account_transfers (team_id, from_book, to_book, from_account_id, to_account_id, amount, tr_date, note, created_by) VALUES ($1,$2,$3,$4,$5,$6,coalesce($7::date, current_date),$8,$9)`,
      [ctx.teamId, from.book, to.book, b.fromAccountId, b.toAccountId, b.amount, b.date ?? null, b.note, ctx.userId]);
    return this.balances();
  }

  /** Cash and bank movements of a period, with totals. Sales on credit are not here: nothing moved. */
  async dayBook(from: string, to: string, book?: Book): Promise<DayBook> {
    const rows = await this.db.q<DayBookRow>(
      `SELECT * FROM (
         SELECT to_char(p.pay_date, 'YYYY-MM-DD') AS date, p.kind AS kind, p.number AS ref, pa.name AS party, ac.name AS account, ac.id AS "accountId", CASE WHEN p.kind = 'receipt' THEN p.amount ELSE 0 END::float8 AS "inAmt", CASE WHEN p.kind = 'payment' THEN p.amount ELSE 0 END::float8 AS "outAmt", p.book, p.created_at AS ts
           FROM payments p JOIN parties pa ON pa.id = p.party_id JOIN accounts ac ON ac.id = p.account_id WHERE p.status = 'confirmed' AND p.amount > 0 AND p.pay_date BETWEEN $1::date AND $2::date
         UNION ALL SELECT to_char(e.exp_date, 'YYYY-MM-DD'), 'expense', e.category, '', ac.name, ac.id, 0, e.amount::float8, e.book, e.created_at FROM expenses e JOIN accounts ac ON ac.id = e.account_id WHERE e.exp_date BETWEEN $1::date AND $2::date
         UNION ALL SELECT to_char(t.tr_date, 'YYYY-MM-DD'), 'transfer', t.note, '', ac.name, ac.id, 0, t.amount::float8, ac.book, t.created_at FROM account_transfers t JOIN accounts ac ON ac.id = t.from_account_id WHERE t.tr_date BETWEEN $1::date AND $2::date
         UNION ALL SELECT to_char(t.tr_date, 'YYYY-MM-DD'), 'transfer', t.note, '', ac.name, ac.id, t.amount::float8, 0, ac.book, t.created_at FROM account_transfers t JOIN accounts ac ON ac.id = t.to_account_id WHERE t.tr_date BETWEEN $1::date AND $2::date
       ) x WHERE ($3::text IS NULL OR x.book = $3) ORDER BY x.date, x.ts`, [from, to, book ?? null]);
    return { rows: rows.map(({ ...r }) => r), totalIn: r2(rows.reduce((a, r) => a + r.inAmt, 0)), totalOut: r2(rows.reduce((a, r) => a + r.outAmt, 0)) };
  }
}
