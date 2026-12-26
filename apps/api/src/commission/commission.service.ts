import { BadRequestException, ConflictException, Injectable, NotFoundException } from "@nestjs/common";
import { r2, type CommissionAgentDetail, type CommissionAgentList, type CommissionAgentRow, type CommissionRuleRow, type CommissionScope, type CommissionStatement, type CommissionStatementRow } from "@dhagabook/shared";
import { ArchiveService } from "../archive/archive.service";
import { Db } from "../db/db.service";

interface Rule { scope: CommissionScope; customer_id: string | null; category_id: string | null; product_id: string | null; rate: number }

/** The agent of an invoice is the one stored on it when it was made (the customer's agent is copied then, or Direct is chosen): no fallback at payment time. */
const INV_AGENT = "d.agent_id";

@Injectable()
export class CommissionService {
  constructor(private readonly db: Db, private readonly archive: ArchiveService) {}

  // ---- earning (called inside the payment / credit note transaction) ----

  /** Blended rate of an invoice: each line takes the most specific rule (product, then category, then customer), else the agent's default; weighted by line value. */
  private async invoiceRate(agentId: string, invoiceId: string, customerId: string): Promise<number> {
    const agentDef = (await this.db.one<{ rate: number }>("SELECT commission_rate::float8 AS rate FROM parties WHERE id = $1", [agentId]))?.rate ?? 0;
    // The percentage frozen on the bill (what the form showed and the owner could edit) is the bill's base rate; only 0 (old bills) falls back to the agent's default.
    const stored = (await this.db.one<{ pct: number }>("SELECT agent_commission_pct::float8 AS pct FROM sales_docs WHERE id = $1", [invoiceId]))?.pct ?? 0;
    const def = stored > 0 ? stored : agentDef;
    const rules = await this.db.q<Rule>("SELECT scope, customer_id, category_id, product_id, rate::float8 AS rate FROM commission_rules WHERE agent_id = $1", [agentId]);
    if (!rules.length) return def;
    const lines = await this.db.q<{ lt: number; product_id: string; category_id: string | null }>(
      `SELECT l.taxable::float8 AS lt, p.id AS product_id, p.category_id FROM sales_lines l JOIN product_variants v ON v.id = l.variant_id JOIN products p ON p.id = v.product_id WHERE l.doc_id = $1`, [invoiceId]);
    const cust = stored > 0 ? stored : rules.find((r) => r.scope === "customer" && r.customer_id === customerId)?.rate;
    let sum = 0, weight = 0;
    for (const l of lines) {
      const rate = rules.find((r) => r.scope === "product" && r.product_id === l.product_id)?.rate
        ?? (l.category_id ? rules.find((r) => r.scope === "category" && r.category_id === l.category_id)?.rate : undefined) ?? cust ?? def;
      sum += l.lt * rate; weight += l.lt;
    }
    return weight > 0 ? sum / weight : cust ?? def;
  }

  private async invoice(invoiceId: string) {
    return this.db.one<{ agent: string | null; party: string; kind: string; total: number; share: number }>(
      `SELECT ${INV_AGENT} AS agent, d.party_id AS party, d.kind, d.total::float8 AS total, (CASE WHEN d.total > 0 THEN least(1, d.subtotal / d.total) ELSE 1 END)::float8 AS share FROM sales_docs d JOIN parties c ON c.id = d.party_id WHERE d.id = $1`, [invoiceId]);
  }

  /** A receipt was allocated to an invoice: the agent earns the rate on the cash actually applied (the deduction part of the settlement earns nothing). */
  async earnOnAllocation(teamId: string, paymentId: string, invoiceId: string, allocated: number, allocationDate: string | null): Promise<void> {
    const inv = await this.invoice(invoiceId);
    if (!inv?.agent || inv.kind !== "invoice") return;
    const p = await this.db.one<{ kind: string; amount: number; deduction: number; date: string }>("SELECT kind, amount::float8, deduction::float8, to_char(pay_date, 'YYYY-MM-DD') AS date FROM payments WHERE id = $1", [paymentId]);
    if (!p || p.kind !== "receipt") return;
    // Commission is paid on the value before GST: the tax part of every rupee received is not the agent's to earn on.
    const base = r2(allocated * p.amount / (p.amount + p.deduction) * inv.share);
    const rate = await this.invoiceRate(inv.agent, invoiceId, inv.party);
    const amount = r2(base * rate / 100);
    if (amount <= 0) return;
    await this.db.q(`INSERT INTO commission_entries (team_id, agent_id, kind, invoice_id, payment_id, base, rate, amount, entry_date) VALUES ($1,$2,'earned',$3,$4,$5,$6,$7,coalesce($8::date, $9::date))`,
      [teamId, inv.agent, invoiceId, paymentId, base, rate, amount, allocationDate, p.date]);
  }

  /** A receipt was cancelled (or its cheque bounced): everything it still holds earned is taken back. Only for some invoices when `invoiceIds` is given
   *  (the receipt stays, but stops paying one sale). What an earlier partial reversal already took back is not taken twice. */
  async reverseForPayment(teamId: string, paymentId: string, why: string, invoiceIds?: string[]): Promise<void> {
    await this.db.q(
      `INSERT INTO commission_entries (team_id, agent_id, kind, invoice_id, payment_id, base, rate, amount, entry_date, note)
       SELECT team_id, agent_id, 'reversed', invoice_id, payment_id, -sum(base), max(rate), -sum(amount), current_date, $3 FROM commission_entries
        WHERE team_id = $1 AND payment_id = $2 AND ($4::uuid[] IS NULL OR invoice_id = ANY($4::uuid[]))
        GROUP BY team_id, agent_id, invoice_id, payment_id HAVING sum(amount) > 0`, [teamId, paymentId, why, invoiceIds ?? null]);
  }

  /** A credit note reduces what the customer owes first; only the part that exceeds the unpaid balance is cash given back, and the commission on it is reversed (never below what was earned). */
  async reverseForCreditNote(teamId: string, noteId: string): Promise<void> {
    const n = await this.db.one<{ parent: string | null; total: number; kind: string }>("SELECT parent_id AS parent, total::float8, kind FROM sales_docs WHERE id = $1", [noteId]);
    if (!n?.parent || n.kind !== "credit_note") return;
    const inv = await this.invoice(n.parent);
    if (!inv?.agent || inv.kind !== "invoice") return;
    const o = await this.db.one<{ out: number; earned: number }>(
      `SELECT $2::float8 - coalesce((SELECT sum(c.total) FROM sales_docs c WHERE c.parent_id = $1 AND c.kind = 'credit_note' AND c.status <> 'cancelled' AND c.id <> $3), 0)::float8
                - coalesce((SELECT sum(a.amount) FROM payment_allocations a JOIN payments p ON p.id = a.payment_id WHERE a.invoice_id = $1 AND p.status = 'confirmed'), 0)::float8 AS out,
              coalesce((SELECT sum(amount) FROM commission_entries WHERE invoice_id = $1), 0)::float8 AS earned`, [n.parent, inv.total, noteId]);
    const base = r2(Math.max(0, n.total - Math.max(o!.out, 0)) * inv.share);
    if (base <= 0) return;
    const rate = await this.invoiceRate(inv.agent, n.parent, inv.party);
    const amount = Math.min(r2(base * rate / 100), r2(o!.earned));
    if (amount <= 0) return;
    await this.db.q(`INSERT INTO commission_entries (team_id, agent_id, kind, invoice_id, credit_note_id, base, rate, amount, note) VALUES ($1,$2,'reversed',$3,$4,$5,$6,$7,'Sale return')`,
      [teamId, inv.agent, n.parent, noteId, -base, rate, -amount]);
  }

  // ---- agents, rules ----

  private async agent(id: string) {
    const a = await this.db.one<{ id: string }>("SELECT id FROM parties WHERE id = $1 AND is_agent", [id]);
    if (!a) throw new NotFoundException();
  }

  private readonly AGENT_SQL = `
    SELECT p.id, p.name, p.city, p.phone, p.commission_rate::float8 AS "commissionRate", p.commission_basis AS "commissionBasis",
      (SELECT count(*) FROM parties c WHERE c.agent_id = p.id AND NOT c.archived)::int AS customers,
      coalesce((SELECT sum(d.subtotal) FROM sales_docs d JOIN parties c ON c.id = d.party_id WHERE ${INV_AGENT} = p.id AND d.kind = 'invoice' AND d.status <> 'cancelled' AND d.doc_date >= date_trunc('month', current_date)::date), 0)::float8 AS "salesMonth",
      coalesce((SELECT sum(e.amount) FILTER (WHERE e.kind = 'earned') FROM commission_entries e WHERE e.agent_id = p.id), 0)::float8 AS earned,
      coalesce(-(SELECT sum(e.amount) FILTER (WHERE e.kind = 'reversed') FROM commission_entries e WHERE e.agent_id = p.id), 0)::float8 AS reversed,
      coalesce((SELECT sum(x.amount) FROM commission_payouts x WHERE x.agent_id = p.id AND x.status = 'confirmed'), 0)::float8 AS paid,
      (SELECT count(*) FROM commission_rules r WHERE r.agent_id = p.id)::int AS rules
    FROM parties p WHERE p.is_agent AND NOT p.archived`;

  private withDue = (r: Omit<CommissionAgentRow, "due">): CommissionAgentRow => ({ ...r, due: r2(r.earned - r.reversed - r.paid) });

  async agents(): Promise<CommissionAgentList> {
    const rows = (await this.db.q<Omit<CommissionAgentRow, "due">>(`${this.AGENT_SQL} ORDER BY p.name LIMIT 1000`)).map(this.withDue);
    const sum = (k: "salesMonth" | "earned" | "paid" | "due" | "customers") => r2(rows.reduce((s, r) => s + r[k], 0));
    return { rows, agents: rows.length, customers: sum("customers"), salesMonth: sum("salesMonth"), earned: r2(sum("earned") - rows.reduce((s, r) => s + r.reversed, 0)), paid: sum("paid"), due: sum("due") };
  }

  async detail(id: string): Promise<CommissionAgentDetail> {
    const a = await this.db.one<Omit<CommissionAgentRow, "due">>(`${this.AGENT_SQL} AND p.id = $1`, [id]);
    if (!a) throw new NotFoundException();
    const rules = await this.db.q<CommissionRuleRow>(
      `SELECT r.id, r.scope, coalesce(r.customer_id, r.category_id, r.product_id) AS "targetId", r.rate::float8 AS rate,
              coalesce(c.name, k.name, p.name, '') AS "targetName"
         FROM commission_rules r LEFT JOIN parties c ON c.id = r.customer_id LEFT JOIN categories k ON k.id = r.category_id LEFT JOIN products p ON p.id = r.product_id
        WHERE r.agent_id = $1 ORDER BY r.scope, 5`, [id]);
    return { agent: this.withDue(a), rules };
  }

  async setRule(teamId: string, userId: string, agentId: string, b: { scope: CommissionScope; targetId: string; rate: number }): Promise<string> {
    await this.agent(agentId);
    const table = { customer: "parties", category: "categories", product: "products" }[b.scope];
    if (!(await this.db.one(`SELECT 1 FROM ${table} WHERE id = $1`, [b.targetId]))) throw new BadRequestException(`Unknown ${b.scope}`);
    const col = { customer: "customer_id", category: "category_id", product: "product_id" }[b.scope];
    const r = await this.db.one<{ id: string }>(
      `INSERT INTO commission_rules (team_id, agent_id, scope, ${col}, rate, created_by) VALUES ($1,$2,$3,$4,$5,$6)
       ON CONFLICT (team_id, agent_id, scope, coalesce(customer_id, category_id, product_id)) DO UPDATE SET rate = EXCLUDED.rate RETURNING id`, [teamId, agentId, b.scope, b.targetId, b.rate, userId]);
    return r!.id;
  }

  async deleteRule(id: string): Promise<void> {
    const x = await this.db.one<{ agent: string; rate: number; target: string }>(`SELECT a.name AS agent, r.rate::float8 AS rate, coalesce(c.name, g.name, p.name, '') AS target FROM commission_rules r JOIN parties a ON a.id = r.agent_id LEFT JOIN parties c ON c.id = r.customer_id LEFT JOIN categories g ON g.id = r.category_id LEFT JOIN products p ON p.id = r.product_id WHERE r.id = $1`, [id]);
    if (x) await this.archive.keep("rule", "commission_rules", id, "parties", `${x.rate}% on ${x.target}`, x.agent);
    await this.db.q("DELETE FROM commission_rules WHERE id = $1", [id]); }

  // ---- statement, payouts ----

  async statement(agentId: string, from: string, to: string): Promise<CommissionStatement> {
    await this.agent(agentId);
    const rows = await this.db.q<CommissionStatementRow>(
      `SELECT to_char(e.entry_date, 'YYYY-MM-DD') AS date, e.kind, coalesce(pm.number, cn.number, d.number) AS ref, c.name AS party, e.base::float8 AS base, e.rate::float8 AS rate, e.amount::float8 AS amount, e.id::text AS id, d.id::text AS "invoiceId", e.created_at AS ts
         FROM commission_entries e JOIN sales_docs d ON d.id = e.invoice_id JOIN parties c ON c.id = d.party_id LEFT JOIN payments pm ON pm.id = e.payment_id LEFT JOIN sales_docs cn ON cn.id = e.credit_note_id
        WHERE e.agent_id = $1 AND e.entry_date BETWEEN $2::date AND $3::date
       UNION ALL
       SELECT to_char(x.pay_date, 'YYYY-MM-DD'), 'paid', initcap(x.mode) || CASE WHEN x.reference <> '' THEN ' ' || x.reference ELSE '' END, '', 0, 0, -x.amount::float8, x.id::text, NULL::text, x.created_at
         FROM commission_payouts x WHERE x.agent_id = $1 AND x.status = 'confirmed' AND x.pay_date BETWEEN $2::date AND $3::date
       ORDER BY 1, ts LIMIT 2000`, [agentId, from, to]);
    const o = await this.db.one<{ opening: number }>(
      `SELECT (coalesce((SELECT sum(amount) FROM commission_entries WHERE agent_id = $1 AND entry_date < $2::date), 0)
             - coalesce((SELECT sum(amount) FROM commission_payouts WHERE agent_id = $1 AND status = 'confirmed' AND pay_date < $2::date), 0))::float8 AS opening`, [agentId, from]);
    const sum = (k: string) => r2(rows.filter((r) => r.kind === k).reduce((s, r) => s + Math.abs(r.amount), 0));
    const earned = sum("earned"), reversed = sum("reversed"), paid = sum("paid");
    return { from, to, opening: r2(o!.opening), earned, reversed, paid, due: r2(o!.opening + earned - reversed - paid), rows: rows.map(({ ...r }) => { delete (r as { ts?: unknown }).ts; return r; }) };
  }

  async payout(teamId: string, userId: string, agentId: string, b: { amount: number; date?: string; mode: string; reference: string; note: string; accountId?: string }): Promise<string> {
    await this.agent(agentId);
    await this.db.q("SELECT pg_advisory_xact_lock(hashtext($1))", [`${teamId}:commission:${agentId}`]);
    const d = await this.db.one<{ due: number }>(
      `SELECT (coalesce((SELECT sum(amount) FROM commission_entries WHERE agent_id = $1), 0) - coalesce((SELECT sum(amount) FROM commission_payouts WHERE agent_id = $1 AND status = 'confirmed'), 0))::float8 AS due`, [agentId]);
    if (b.amount > r2(d!.due)) throw new BadRequestException(`Only ₹${r2(d!.due)} commission is due to this agent`);
    // Paid from an account: the money leaves it as an expense, so balances, the day book and profit all see the commission.
    let expenseId: string | null = null;
    if (b.accountId) {
      const acc = await this.db.one<{ book: string }>("SELECT book FROM accounts WHERE id = $1 AND NOT archived", [b.accountId]);
      if (!acc) throw new BadRequestException("Unknown or archived account");
      const name = (await this.db.one<{ name: string }>("SELECT name FROM parties WHERE id = $1", [agentId]))?.name ?? "";
      expenseId = (await this.db.one<{ id: string }>(
        `INSERT INTO expenses (team_id, book, account_id, category, amount, exp_date, note, created_by, mode, paid_to) VALUES ($1,$2,$3,'Agent commission',$4,coalesce($5::date, current_date),$6,$7,$8,$9) RETURNING id`,
        [teamId, acc.book, b.accountId, b.amount, b.date ?? null, b.note, userId, b.mode, name]))!.id;
    }
    const r = await this.db.one<{ id: string }>(
      `INSERT INTO commission_payouts (team_id, agent_id, amount, pay_date, mode, reference, note, created_by, account_id, expense_id) VALUES ($1,$2,$3,coalesce($4::date, current_date),$5,$6,$7,$8,$9,$10) RETURNING id`,
      [teamId, agentId, b.amount, b.date ?? null, b.mode, b.reference, b.note, userId, b.accountId ?? null, expenseId]);
    return r!.id;
  }

  async cancelPayout(id: string): Promise<void> {
    const p = await this.db.one<{ status: string; expense_id: string | null }>("SELECT status, expense_id FROM commission_payouts WHERE id = $1 FOR UPDATE", [id]);
    if (!p) throw new NotFoundException();
    if (p.status === "cancelled") throw new ConflictException("Already cancelled");
    await this.db.q("UPDATE commission_payouts SET status = 'cancelled' WHERE id = $1", [id]);
    if (p.expense_id) await this.db.q("DELETE FROM expenses WHERE id = $1", [p.expense_id]); // the money goes back to the account
  }
}
