import { BadRequestException, ConflictException, ForbiddenException, Injectable, NotFoundException } from "@nestjs/common";
import { PartyImportRowSchema, type PartyPlace, type PartyPlaceInput, stateOfGstin, type AccountInfo, type DeleteBlocker, type AgeingRow, type Book, type ImportResult, type OpeningBill, type PartyDetail, type PartyKind, type PartyListItem, type PartyPage, type PartyRow, type PartySummary, type ItemBought } from "@dhagabook/shared";
import { z } from "zod";
const rupee = (n: number) => `₹${n.toLocaleString("en-IN", { maximumFractionDigits: 2 })}`;
import { Db } from "../db/db.service";
import { istToday } from "../today";
import { outstanding, openAmountsCte, partyNetCte } from "./outstanding";

type Row = Record<string, unknown>;
interface Party { pan?: string; contactPerson?: string; deliveryAddress?: string; creditLimit?: number; bankAccountName?: string; bankAccountNo?: string; bankIfsc?: string; commissionRate?: number; commissionBasis?: string; extra?: { label: string; value: string }[]; opening?: { amount: number; type: "receivable" | "payable"; book: Book; billDate?: string }; name: string; kinds: PartyKind[]; phone: string; email: string; gstin: string; stateCode?: string | null; address: string; city: string; pincode: string; pricelistId?: string | null; agentId?: string | null; creditDays: number; notes: string; force?: boolean }
const like = (q: string) => `%${q.replace(/[\\%_]/g, (c) => `\\${c}`)}%`;
const KIND_COL: Record<PartyKind, string> = { customer: "is_customer", vendor: "is_vendor", agent: "is_agent", transporter: "is_transporter" };
const SELECT = `p.id, p.name, p.phone, p.city, p.gstin, p.archived,
  array_remove(ARRAY[CASE WHEN p.is_customer THEN 'customer' END, CASE WHEN p.is_vendor THEN 'vendor' END, CASE WHEN p.is_agent THEN 'agent' END, CASE WHEN p.is_transporter THEN 'transporter' END], NULL) AS kinds`;
/** What each party owes and is owed, from the one shared definition (netted against the party's own advances, so it matches the ledger's closing balance). */
const BAL = `${openAmountsCte("current_date", null)}, ${partyNetCte}, bal AS (
  SELECT party_id, coalesce(sum(amt) FILTER (WHERE type = 'receivable'), 0)::float8 AS owes, coalesce(sum(amt) FILTER (WHERE type = 'payable'), 0)::float8 AS owe,
         coalesce(sum(late_amt) FILTER (WHERE type = 'receivable'), 0)::float8 AS owes_late, coalesce(sum(week_amt) FILTER (WHERE type = 'payable'), 0)::float8 AS owe_week,
         coalesce(sum(week_n) FILTER (WHERE type = 'payable'), 0)::int AS owe_week_n,
         coalesce(sum(adv) FILTER (WHERE type = 'receivable'), 0)::float8 AS adv_in, coalesce(sum(adv) FILTER (WHERE type = 'payable'), 0)::float8 AS adv_out
  FROM net GROUP BY party_id)`;
const MONTH = `date_trunc('month', current_date)`;
/** What an agent's customers were billed this month. */
const AGENT_SALES = `CASE WHEN p.is_agent THEN coalesce((SELECT sum(d.total) FROM sales_docs d WHERE d.agent_id = p.id AND d.kind = 'invoice' AND d.status <> 'cancelled' AND d.doc_date >= ${MONTH}), 0) ELSE 0 END::float8`;
/** Commission earned this month: read from the commission ledger (the same entries the Agents screen and statements use), not estimated from a rate. */
const AGENT_COMMISSION = `CASE WHEN p.is_agent THEN coalesce((SELECT sum(ce.amount) FROM commission_entries ce WHERE ce.agent_id = p.id AND ce.entry_date >= ${MONTH}), 0) ELSE 0 END::float8`;
const phoneKey = (p: string) => p.replace(/\D/g, "").slice(-10);
const iso = (d: unknown) => (d instanceof Date ? d.toISOString().slice(0, 10) : String(d).slice(0, 10));

@Injectable()
export class PartiesService {
  constructor(private readonly db: Db) {}

  private fail(e: unknown): never {
    const err = e as { code?: string; constraint?: string };
    if (err.code === "23505" && err.constraint === "parties_gstin_uq") throw new ConflictException("Another party already has this GSTIN");
    if (err.code === "23503") throw new BadRequestException("Unknown price list or agent");
    throw e;
  }

  private async checkLinks(agentId?: string | null, selfId?: string) {
    if (agentId && selfId) {
      // Nobody is their own agent, and agents cannot be chained back to themselves (A -> B -> A).
      if (agentId === selfId) throw new BadRequestException("A party cannot be their own agent");
      const loop = await this.db.one("WITH RECURSIVE up(id, n) AS (SELECT agent_id, 1 FROM parties WHERE id = $1 UNION ALL SELECT p.agent_id, up.n + 1 FROM parties p JOIN up ON p.id = up.id WHERE up.n < 20) SELECT 1 FROM up WHERE id = $2", [agentId, selfId]);
      if (loop) throw new BadRequestException("That agent is already assigned to this party, which would make a loop");
    }
    if (agentId && !(await this.db.one("SELECT 1 FROM parties WHERE id = $1 AND is_agent", [agentId]))) throw new BadRequestException("The agent must be a party marked as an agent");
  }

  async list(f: { q?: string; kind?: PartyKind; city?: string; agentId?: string; hasBalance?: string; archived?: string; cursor?: string; page?: number; sort?: string; limit: number }): Promise<PartyPage> {
    const where: string[] = [f.archived === "only" ? "p.archived" : f.archived === "1" ? "TRUE" : "NOT p.archived"];
    const args: unknown[] = [];
    const arg = (v: unknown) => { args.push(v); return `$${args.length}`; };
    if (f.q) { const n = arg(like(f.q)); where.push(`(p.name ILIKE ${n} OR p.phone ILIKE ${n} OR p.gstin ILIKE ${n})`); }
    if (f.kind) where.push(KIND_COL[f.kind]!.replace(/^/, "p."));
    if (f.cursor && !f.page) {
      let c: { t: string; id: string };
      try { c = z.object({ t: z.string(), id: z.string().uuid() }).parse(JSON.parse(Buffer.from(f.cursor, "base64url").toString())); } catch { throw new BadRequestException("Bad cursor"); }
      where.push(`(p.created_at, p.id) < (${arg(c.t)}::timestamptz, ${arg(c.id)}::uuid)`);
    }
    if (f.city) where.push(`lower(p.city) = ANY(${arg(f.city.split("|").map((x) => x.trim().toLowerCase()))}::text[])`);
    if (f.agentId) { const ids = f.agentId.split(","), real = ids.filter((x) => x !== "none"); where.push(ids.includes("none") ? (real.length ? `(p.agent_id IS NULL OR p.agent_id = ANY(${arg(real)}::uuid[]))` : "p.agent_id IS NULL") : `p.agent_id = ANY(${arg(real)}::uuid[])`); }
    if (f.hasBalance === "1") where.push("(coalesce(bal.owes, 0) + coalesce(bal.owe, 0)) > 0");
    // Sorting goes with page numbers; the cursor only knows newest first.
    const order = (f.page && { name: "lower(p.name), p.id", balance: "greatest(coalesce(bal.owes, 0), coalesce(bal.owe, 0)) DESC, lower(p.name), p.id" }[f.sort ?? ""]) || "p.created_at DESC, p.id DESC";
    const found = f.page ? (await this.db.one<{ n: number }>(`WITH ${BAL} SELECT count(*)::int AS n FROM parties p LEFT JOIN bal ON bal.party_id = p.id WHERE ${where.join(" AND ")}`, args))!.n : undefined;
    const rows = await this.db.q<PartyRow & { createdAt: string }>(
      `WITH ${BAL}
       SELECT ${SELECT}, coalesce(ag.name, '') AS "agentName", p.credit_days AS "creditDays", coalesce(bal.owes, 0) AS owes, coalesce(bal.owe, 0) AS owe, coalesce(bal.adv_in, 0) AS "advIn", coalesce(bal.adv_out, 0) AS "advOut",
         to_char((SELECT max(d.doc_date) FROM sales_docs d WHERE d.party_id = p.id AND d.kind IN ('invoice','bill') AND d.status <> 'cancelled'), 'YYYY-MM-DD') AS "lastBill",
         p.commission_rate::float8 AS "commissionRate", p.commission_basis AS "commissionBasis",
         CASE WHEN p.is_agent THEN (SELECT count(*) FROM parties c WHERE c.agent_id = p.id AND NOT c.archived) ELSE 0 END::int AS customers,
         ${AGENT_SALES} AS "salesMonth",
         ${AGENT_COMMISSION} AS "commissionDue",
         CASE WHEN p.is_transporter THEN (SELECT count(*) FROM eway_bills w WHERE w.transporter_id = p.id AND w.status <> 'cancelled' AND w.created_at >= ${MONTH}) ELSE 0 END::int AS "ewayMonth",
         CASE WHEN p.is_transporter THEN to_char((SELECT max(d.doc_date) FROM sales_docs d WHERE d.transporter_id = p.id AND d.status <> 'cancelled'), 'YYYY-MM-DD') END AS "lastUsed",
         CASE WHEN p.is_transporter THEN coalesce((SELECT string_agg(city, ', ') FROM (SELECT c.city FROM sales_docs d JOIN parties c ON c.id = d.party_id WHERE d.transporter_id = p.id AND d.status <> 'cancelled' AND c.city <> '' GROUP BY c.city ORDER BY max(d.doc_date) DESC LIMIT 3) x), '') ELSE '' END AS "destinations",
         to_char(p.created_at AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.US"Z"') AS "createdAt"
       FROM parties p LEFT JOIN bal ON bal.party_id = p.id LEFT JOIN parties ag ON ag.id = p.agent_id WHERE ${where.join(" AND ")} ORDER BY ${order} LIMIT ${f.limit + 1} OFFSET ${f.page ? (f.page - 1) * f.limit : 0}`, args);
    const page = rows.slice(0, f.limit), last = page[page.length - 1];
    return { items: page.map(({ createdAt: _c, ...r }) => r), nextCursor: rows.length > f.limit && last ? Buffer.from(JSON.stringify({ t: last.createdAt, id: last.id })).toString("base64url") : null, ...(found === undefined ? {} : { found }) };
  }

  /** The cards above a list: counts and money for one kind of party. Commission is worked out for the current month. */
  async summary(kind: PartyKind): Promise<PartySummary> {
    const col = `p.${KIND_COL[kind]}`;
    const r = await this.db.one<PartySummary>(
      `WITH ${BAL}
       SELECT count(*)::int AS count, count(*) FILTER (WHERE p.gstin <> '')::int AS business, count(*) FILTER (WHERE p.gstin = '')::int AS retail,
         coalesce(sum(CASE WHEN ${kind === "vendor" ? "TRUE" : "FALSE"} THEN bal.owe ELSE bal.owes END), 0)::float8 AS owed,
         count(*) FILTER (WHERE (CASE WHEN ${kind === "vendor" ? "TRUE" : "FALSE"} THEN bal.owe ELSE bal.owes END) > 0)::int AS "owedParties",
         coalesce(sum(bal.owes_late), 0)::float8 AS overdue, count(*) FILTER (WHERE bal.owes_late > 0)::int AS "overdueParties",
         coalesce(sum(bal.owe_week), 0)::float8 AS "dueWeek", coalesce(sum(bal.owe_week_n), 0)::int AS "dueWeekBills",
         coalesce(sum(${AGENT_COMMISSION}), 0)::float8 AS "commissionDue", count(*) FILTER (WHERE ${AGENT_COMMISSION} > 0)::int AS "commissionAgents",
         coalesce(array_agg(DISTINCT p.city) FILTER (WHERE p.city <> ''), '{}') AS cities
       FROM parties p LEFT JOIN bal ON bal.party_id = p.id WHERE NOT p.archived AND ${col}`);
    // The money on the cards comes from the one shared definition (archived parties that still owe included).
    if (kind === "customer" || kind === "vendor") {
      const o = await outstanding(this.db, kind === "vendor" ? "payable" : "receivable", istToday());
      return { ...r!, owed: o.total, owedParties: o.parties, overdue: kind === "customer" ? o.overdue : r!.overdue, overdueParties: kind === "customer" ? o.overdueParties : r!.overdueParties, archivedOwed: o.archivedTotal, archivedOwedParties: o.archivedParties, advances: o.advances };
    }
    return r!;
  }

  /** The picker used by every document: the best 10 matches by name, phone or GSTIN. With nothing typed, the first 20 parties of that kind by name, so a dropdown is never empty. */
  search(q: string, kind?: PartyKind): Promise<PartyListItem[]> {
    const kindSql = kind && KIND_COL[kind] ? `AND p.${KIND_COL[kind]}` : "";
    if (!q) return this.db.q<PartyListItem>(`SELECT ${SELECT} FROM parties p WHERE NOT p.archived ${kindSql} ORDER BY lower(p.name) LIMIT 20`);
    return this.db.q<PartyListItem>(
      `SELECT ${SELECT} FROM parties p WHERE NOT p.archived AND (p.name ILIKE $1 OR p.phone ILIKE $1 OR p.gstin ILIKE $1) ${kindSql}
       ORDER BY (p.name ILIKE $2) DESC, lower(p.name) LIMIT 10`, [like(q), `${q.replace(/[\\%_]/g, (c) => `\\${c}`)}%`]);
  }

  async get(id: string): Promise<PartyDetail> {
    const p = await this.db.one<Row>(
      `WITH ${BAL}
       SELECT ${SELECT}, p.email, p.state_code AS "stateCode", p.address, p.pincode, p.pricelist_id AS "pricelistId", p.agent_id AS "agentId", p.transporter_id AS "transporterId", p.godown_id AS "godownId", p.credit_days AS "creditDays", p.notes,
         p.pan, p.contact_person AS "contactPerson", p.delivery_address AS "deliveryAddress", p.credit_limit::float8 AS "creditLimit", p.bank_account_name AS "bankAccountName", p.bank_account_no AS "bankAccountNo", p.bank_ifsc AS "bankIfsc",
         p.commission_rate::float8 AS "commissionRate", p.commission_basis AS "commissionBasis", p.extra,
         coalesce((SELECT pl.name FROM pricelists pl WHERE pl.id = p.pricelist_id), '') AS "pricelistName", coalesce(ag.name, '') AS "agentName",
         coalesce(bal.owes, 0) AS owes, coalesce(bal.owe, 0) AS owe, coalesce(bal.adv_in, 0) AS "advIn", coalesce(bal.adv_out, 0) AS "advOut",
         to_char((SELECT max(d.doc_date) FROM sales_docs d WHERE d.party_id = p.id AND d.kind IN ('invoice','bill') AND d.status <> 'cancelled'), 'YYYY-MM-DD') AS "lastBill",
         (SELECT jsonb_build_object('amount', pm.amount::float8, 'date', to_char(pm.pay_date, 'YYYY-MM-DD')) FROM payments pm WHERE pm.party_id = p.id AND pm.status = 'confirmed' AND pm.amount > 0 AND pm.kind = CASE WHEN p.is_customer OR NOT p.is_vendor THEN 'receipt' ELSE 'payment' END ORDER BY pm.pay_date DESC, pm.created_at DESC LIMIT 1) AS "lastPayment"
       FROM parties p LEFT JOIN bal ON bal.party_id = p.id LEFT JOIN parties ag ON ag.id = p.agent_id WHERE p.id = $1`, [id]);
    if (!p) throw new NotFoundException("Party not found");
    const openings = await this.db.q<OpeningBill & { amount: string }>(
      `SELECT o.id, o.book, o.type, o.amount, to_char(o.bill_date, 'YYYY-MM-DD') AS "billDate", to_char(o.due_date, 'YYYY-MM-DD') AS "dueDate", o.ref,
              coalesce((SELECT sum(a.amount) FROM payment_allocations a JOIN payments pm ON pm.id = a.payment_id WHERE a.opening_id = o.id AND pm.status = 'confirmed'), 0)::float8 AS settled
         FROM opening_bills o WHERE o.party_id = $1 ORDER BY o.bill_date, o.created_at`, [id]);
    const bills = openings.map((o) => ({ ...o, amount: Number(o.amount), billDate: iso(o.billDate), dueDate: o.dueDate ? iso(o.dueDate) : null }));
    const sum = (t: string) => bills.filter((b) => b.type === t).reduce((s, b) => s + b.amount, 0);
    // CH bills are already hidden by the database policy for members without the CH right.
    return { ...(p as unknown as PartyDetail), openings: bills, receivable: Math.round(sum("receivable") * 100) / 100, payable: Math.round(sum("payable") * 100) / 100 };
  }

  /** What this party bought (or, for a vendor, what we bought from them), by design and colour. */
  itemsBought(id: string): Promise<ItemBought[]> {
    return this.db.q<ItemBought>(
      `SELECT p.design_no || ' · ' || p.name || coalesce(' · ' || c.name, '') AS label, sum(CASE WHEN d.kind IN ('invoice','bill') THEN l.qty ELSE -l.qty END)::float8 AS qty,
              sum(CASE WHEN d.kind IN ('invoice','bill') THEN l.taxable ELSE -l.taxable END)::float8 AS amount, to_char(max(d.doc_date), 'YYYY-MM-DD') AS last
       FROM sales_lines l JOIN sales_docs d ON d.id = l.doc_id JOIN product_variants v ON v.id = l.variant_id JOIN products p ON p.id = v.product_id LEFT JOIN colours c ON c.id = v.colour_id
       WHERE d.party_id = $1 AND d.kind IN ('invoice','bill','credit_note','debit_note') AND d.status <> 'cancelled' GROUP BY p.id, p.design_no, p.name, c.name ORDER BY max(d.doc_date) DESC, 1 LIMIT 200`, [id]);
  }

  private cols(b: Partial<Party>) {
    const m: Row = {};
    if (b.name !== undefined) m.name = b.name;
    if (b.kinds) for (const [k, c] of Object.entries(KIND_COL)) m[c] = b.kinds.includes(k as PartyKind);
    for (const [k, c] of [["phone", "phone"], ["email", "email"], ["gstin", "gstin"], ["address", "address"], ["city", "city"], ["pincode", "pincode"], ["pricelistId", "pricelist_id"], ["agentId", "agent_id"], ["transporterId", "transporter_id"], ["godownId", "godown_id"], ["creditDays", "credit_days"], ["notes", "notes"], ["pan", "pan"], ["contactPerson", "contact_person"], ["deliveryAddress", "delivery_address"], ["creditLimit", "credit_limit"], ["bankAccountName", "bank_account_name"], ["bankAccountNo", "bank_account_no"], ["bankIfsc", "bank_ifsc"], ["commissionRate", "commission_rate"], ["commissionBasis", "commission_basis"]] as const) if ((b as Row)[k] !== undefined) m[c] = (b as Row)[k];
    if (b.extra !== undefined) m.extra = JSON.stringify(b.extra);
    if (b.gstin !== undefined || b.stateCode !== undefined) m.state_code = (b.gstin ? stateOfGstin(b.gstin) : null) ?? b.stateCode ?? null;
    return m;
  }

  private async duplicatePhone(phone: string, exceptId?: string) {
    const key = phoneKey(phone);
    if (key.length < 6) return [];
    return this.db.q<{ id: string; name: string }>("SELECT id, name FROM parties WHERE phone_key = $1 AND ($2::uuid IS NULL OR id <> $2) LIMIT 5", [key, exceptId ?? null]);
  }

  /** The old dues typed on the party form live in one bill called "Opening balance", dated at the start of the financial year. Amount 0 removes it. */
  private async setOpening(teamId: string, partyId: string, o: NonNullable<Party["opening"]>, ch: boolean) {
    this.requireBook(o.book, ch);
    const ex = await this.db.one<{ id: string; type: string; amount: number; billDate: unknown; settled: number }>(
      `SELECT o.id, o.type, o.amount::float8 AS amount, to_char(o.bill_date, 'YYYY-MM-DD') AS "billDate",
              coalesce((SELECT sum(a.amount) FROM payment_allocations a JOIN payments pm ON pm.id = a.payment_id WHERE a.opening_id = o.id AND pm.status = 'confirmed'), 0)::float8 AS settled
         FROM opening_bills o WHERE o.party_id = $1 AND o.ref = 'Opening balance' AND o.book = $2 LIMIT 1 FOR UPDATE`, [partyId, o.book]);
    // Money already received (or paid) against the old dues cannot be taken away by retyping the figure.
    if (ex && ex.settled > 0 && (o.amount < ex.settled || o.type !== ex.type)) throw new ConflictException(`${rupee(ex.settled)} has already been ${ex.type === "receivable" ? "received" : "paid"} against this opening balance, so it cannot be ${o.amount <= 0 ? "removed" : o.type !== ex.type ? "changed to the other side" : `lowered below ${rupee(ex.settled)}`}. Cancel that ${ex.type === "receivable" ? "receipt" : "payment"} first.`);
    if (o.amount <= 0) { if (ex) await this.db.q("DELETE FROM opening_bills WHERE id = $1", [ex.id]); return; }
    const now = new Date(), fy = now.getUTCMonth() >= 3 ? now.getUTCFullYear() : now.getUTCFullYear() - 1;
    // Saving the party again without a new date keeps the date the opening balance already has.
    const date = o.billDate ?? (ex ? iso(ex.billDate) : `${fy}-04-01`);
    if (ex) { if (ex.amount !== o.amount || ex.type !== o.type || iso(ex.billDate) !== date) await this.db.q("UPDATE opening_bills SET type = $2, amount = $3, bill_date = $4 WHERE id = $1", [ex.id, o.type, o.amount, date]); }
    else await this.db.q("INSERT INTO opening_bills (team_id, party_id, book, type, amount, bill_date, ref) VALUES ($1,$2,$3,$4,$5,$6,'Opening balance')", [teamId, partyId, o.book, o.type, o.amount, date]);
  }

  async create(teamId: string, b: Party, ch = false): Promise<PartyDetail> {
    await this.checkLinks(b.agentId);
    if (!b.force) {
      const dup = await this.duplicatePhone(b.phone);
      if (dup.length) throw new ConflictException({ message: `${dup[0]!.name} already has this phone number. Save anyway if it is a different party.`, code: "duplicate_phone", existing: dup });
      const same = await this.db.q<{ id: string; name: string }>("SELECT id, name FROM parties WHERE lower(btrim(name)) = lower(btrim($1)) AND NOT archived LIMIT 5", [b.name]);
      if (same.length) throw new ConflictException({ message: `A party named ${same[0]!.name} already exists. Save anyway if it is a different party.`, code: "duplicate_name", existing: same });
    }
    const m = this.cols(b);
    try {
      const r = await this.db.one<{ id: string }>(`INSERT INTO parties (team_id, ${Object.keys(m).join(", ")}) VALUES ($1, ${Object.keys(m).map((_, i) => `$${i + 2}`).join(", ")}) RETURNING id`, [teamId, ...Object.values(m)]);
      if (b.opening) await this.setOpening(teamId, r!.id, b.opening, ch);
      return this.get(r!.id);
    } catch (e) { this.fail(e); }
  }

  async update(id: string, b: Partial<Party> & { archived?: boolean }, teamId = "", ch = false): Promise<PartyDetail> {
    await this.checkLinks(b.agentId, id);
    if (b.archived === true || b.kinds) {
      const me = await this.db.one<{ name: string; is_agent: boolean; archived: boolean }>("SELECT name, is_agent, archived FROM parties WHERE id = $1", [id]);
      if (me?.is_agent && (b.archived === true ? !me.archived : !b.kinds!.includes("agent"))) {
        const n = (await this.db.one<{ n: number }>("SELECT count(*)::int AS n FROM parties WHERE agent_id = $1 AND NOT archived", [id]))?.n ?? 0;
        if (n > 0) throw new ConflictException(`${me.name} is still the agent of ${n} customer${n > 1 ? "s" : ""}. Move them to another agent (or to Direct) first, then ${b.archived === true ? "archive" : "remove the agent role"}.`);
      }
    }
    if (b.phone && !b.force) {
      const dup = await this.duplicatePhone(b.phone, id);
      if (dup.length) throw new ConflictException({ message: `${dup[0]!.name} already has this phone number. Save anyway if it is a different party.`, code: "duplicate_phone", existing: dup });
    }
    const m = this.cols(b);
    if (b.archived !== undefined) m.archived = b.archived;
    const keys = Object.keys(m);
    if (!keys.length && !b.opening) throw new BadRequestException("Nothing to change");
    try {
      if (!keys.length) { if (!(await this.db.one("SELECT 1 FROM parties WHERE id = $1", [id]))) throw new NotFoundException("Party not found"); }
      else if (!(await this.db.one(`UPDATE parties SET ${keys.map((k, i) => `${k} = $${i + 2}`).join(", ")}, updated_at = now() WHERE id = $1 RETURNING id`, [id, ...Object.values(m)]))) throw new NotFoundException("Party not found");
      if (b.opening) await this.setOpening(teamId, id, b.opening, ch);
    } catch (e) { if (e instanceof NotFoundException || e instanceof ForbiddenException) throw e; this.fail(e); }
    return this.get(id);
  }

  /**
   * Everything that has to be cleared before this party can be deleted, in the order to do it:
   * receipts and payments, then invoices and bills, then deliveries, orders and quotations, then old opening balances.
   */
  async deleteCheck(id: string): Promise<{ blockers: DeleteBlocker[] }> {
    if (!(await this.db.one("SELECT 1 FROM parties WHERE id = $1", [id]))) throw new NotFoundException("Party not found");
    const out: DeleteBlocker[] = [];
    const pays = await this.db.q<{ id: string; kind: string; number: string; amount: number }>("SELECT id, kind, number, amount::float8 AS amount FROM payments WHERE party_id = $1 AND status = 'confirmed' ORDER BY pay_date, created_at LIMIT 30", [id]);
    for (const p of pays) out.push({ step: 1, text: `${p.kind === "receipt" ? "Receipt" : "Payment"} ${p.number} (${rupee(p.amount)}) is recorded. Cancel it first.`, href: `/app/payments/${p.id}` });
    const docs = await this.db.q<{ id: string; kind: string; number: string; status: string; fulfil: string }>("SELECT id, kind, number, status, fulfil_status AS fulfil FROM sales_docs WHERE party_id = $1 AND status <> 'cancelled' ORDER BY created_at LIMIT 60", [id]);
    const where: Record<string, [string, string]> = { quotation: ["Quotation", "/app/quotations"], order: ["Order", "/app/sales-orders"], invoice: ["Invoice", "/app/invoices"], bill: ["Vendor bill", "/app/vendor-bills"], credit_note: ["Credit note", "/app/credit-notes"], debit_note: ["Debit note", "/app/debit-notes"] };
    for (const d of docs) {
      const [w, h] = where[d.kind] ?? ["Document", "/app/invoices"];
      if (d.kind === "credit_note" || d.kind === "debit_note") out.push({ step: 5, text: `${w} ${d.number} was made for this party. It cannot be cancelled, so archive the party instead.`, href: `${h}/${d.id}` });
      else if (d.kind === "invoice" || d.kind === "bill") out.push({ step: 2, text: `${w} ${d.number} is open. Cancel it first.`, href: `${h}/${d.id}` });
      else {
        if (d.kind === "order" && d.status === "confirmed" && d.fulfil === "delivered") out.push({ step: 3, text: `Order ${d.number} is marked Delivered. Cancel the delivery (set it back to To pack) first.`, href: `${h}/${d.id}` });
        out.push({ step: d.kind === "order" ? 3 : 4, text: `${w} ${d.number} is open. Delete it${d.kind === "order" ? " after its delivery is cancelled" : ""}.`, href: `${h}/${d.id}` });
      }
    }
    const pos = await this.db.q<{ id: string; number: string; status: string }>("SELECT id, number, status FROM purchase_orders WHERE party_id = $1 AND status <> 'cancelled' ORDER BY created_at LIMIT 30", [id]);
    for (const o of pos) out.push({ step: 3, text: o.status === "part_received" || o.status === "received" ? `Purchase order ${o.number} has goods received. Reverse the stock, then it can be closed.` : `Purchase order ${o.number} is open. Cancel it first.`, href: `/app/purchase-orders/${o.id}` });
    const opens = await this.db.q<{ amount: number; ref: string }>("SELECT amount::float8 AS amount, ref FROM opening_bills WHERE party_id = $1 ORDER BY bill_date LIMIT 20", [id]);
    for (const o of opens) out.push({ step: 6, text: `Old balance ${rupee(o.amount)}${o.ref ? ` (${o.ref})` : ""} is on the party. Delete it from the party page first.`, href: `/app/parties/${id}` });
    // The roles this party plays for others: an agent with customers, rules or commission, a transporter on documents.
    const custs = await this.db.q<{ id: string; name: string }>("SELECT id, name FROM parties WHERE agent_id = $1 ORDER BY name LIMIT 10", [id]);
    for (const c of custs) out.push({ step: 7, text: `${c.name} has this party as the agent. Move the customer to another agent (or Direct) first.`, href: `/app/parties/${c.id}/edit` });
    const rules = (await this.db.one<{ n: number }>("SELECT count(*)::int AS n FROM commission_rules WHERE agent_id = $1 OR customer_id = $1", [id]))?.n ?? 0;
    if (rules > 0) out.push({ step: 7, text: `${rules} commission rule${rules > 1 ? "s" : ""} use this party. Delete the rule${rules > 1 ? "s" : ""} on the agent page first.`, href: `/app/agents/${id}` });
    const comm = (await this.db.one<{ n: number }>("SELECT (SELECT count(*) FROM commission_entries WHERE agent_id = $1) + (SELECT count(*) FROM commission_payouts WHERE agent_id = $1) AS n", [id]))?.n ?? 0;
    if (comm > 0) out.push({ step: 8, text: `Commission is recorded for this agent (${comm} entr${comm > 1 ? "ies" : "y"}). Archive the party instead of deleting it.`, href: `/app/agents/${id}` });
    const trips = (await this.db.one<{ n: number }>("SELECT count(*)::int AS n FROM sales_docs WHERE transporter_id = $1", [id]))?.n ?? 0;
    if (trips > 0) out.push({ step: 8, text: `This transporter is on ${trips} document${trips > 1 ? "s" : ""}. Archive the party instead of deleting it.`, href: "/app/invoices" });
    return { blockers: out.sort((a, b) => (a.step ?? 9) - (b.step ?? 9)) };
  }

  places(partyId: string) {
    return this.db.q<PartyPlace>(`SELECT id, kind, label, contact_name AS "contactName", phone, address, city, pincode FROM party_places WHERE party_id = $1 ORDER BY kind, created_at`, [partyId]);
  }
  async addPlace(teamId: string, partyId: string, b: PartyPlaceInput) {
    if (!(await this.db.one("SELECT 1 FROM parties WHERE id = $1", [partyId]))) throw new NotFoundException("Party not found");
    if (b.kind === "address" ? !b.address && !b.city : !b.contactName && !b.phone) throw new BadRequestException(b.kind === "address" ? "Write the address" : "Write a name or phone number");
    await this.db.q("INSERT INTO party_places (team_id, party_id, kind, label, contact_name, phone, address, city, pincode) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9)", [teamId, partyId, b.kind, b.label, b.contactName, b.phone, b.address, b.city, b.pincode]);
    return this.places(partyId);
  }
  async removePlace(partyId: string, id: string) { await this.db.q("DELETE FROM party_places WHERE id = $1 AND party_id = $2", [id, partyId]); return this.places(partyId); }

  /** Moves everything of the duplicate party (invoices, payments, openings, orders, rules, links) onto the one kept, keeps both phone numbers and archives the duplicate. */
  async merge(fromId: string, intoId: string): Promise<{ moved: number }> {
    if (fromId === intoId) throw new BadRequestException("Choose a different party to merge into");
    const rows = await this.db.q<{ id: string; archived: boolean; phone: string; notes: string; gstin: string; name: string; is_customer: boolean; is_vendor: boolean; is_agent: boolean; is_transporter: boolean }>("SELECT id, archived, phone, notes, gstin, name, is_customer, is_vendor, is_agent, is_transporter FROM parties WHERE id = ANY($1) FOR UPDATE", [[fromId, intoId]]);
    const from = rows.find((r) => r.id === fromId), into = rows.find((r) => r.id === intoId);
    if (!from || !into) throw new NotFoundException("Party not found");
    if (into.archived) throw new ConflictException("The party you are merging into is archived");
    const refs = await this.db.q<{ tbl: string; col: string }>(`SELECT c.conrelid::regclass::text AS tbl, a.attname AS col FROM pg_constraint c JOIN pg_attribute a ON a.attrelid = c.conrelid AND a.attnum = c.conkey[2]
      WHERE c.contype = 'f' AND c.confrelid = 'parties'::regclass AND array_length(c.conkey, 1) = 2 AND (SELECT attname FROM pg_attribute WHERE attrelid = c.conrelid AND attnum = c.conkey[1]) = 'team_id'`);
    let moved = 0;
    for (const r of refs) {
      await this.db.q("SAVEPOINT party_merge");
      try {
        const q = r.tbl === "parties" ? `UPDATE parties SET ${r.col} = $2 WHERE ${r.col} = $1 AND id <> $1 AND id <> $2` : `UPDATE ${r.tbl} SET ${r.col} = $2 WHERE ${r.col} = $1`;
        moved += (await this.db.q<{ n: number }>(`WITH u AS (${q} RETURNING 1) SELECT count(*)::int AS n FROM u`, [fromId, intoId]))[0]?.n ?? 0;
        await this.db.q("RELEASE SAVEPOINT party_merge");
      } catch (e) {
        if ((e as { code?: string }).code !== "23505") throw e;
        // both parties had the same setting (for example a commission rule for the same agent): the duplicate's copy is dropped
        await this.db.q("ROLLBACK TO SAVEPOINT party_merge");
        await this.db.q(`DELETE FROM ${r.tbl} WHERE ${r.col} = $1`, [fromId]);
        await this.db.q("RELEASE SAVEPOINT party_merge");
      }
    }
    const note = [into.notes, from.phone && from.phone !== into.phone ? `Also: ${from.phone}` : "", from.gstin && from.gstin !== into.gstin ? `Other GSTIN: ${from.gstin}` : ""].filter(Boolean).join("\n").slice(0, 500);
    await this.db.q("UPDATE parties SET archived = true, gstin = '', notes = left(notes || E'\\nMerged into ' || $2, 500) WHERE id = $1", [fromId, into.name]);
    await this.db.q("UPDATE parties SET notes = $2, is_customer = is_customer OR $3, is_vendor = is_vendor OR $4, is_agent = is_agent OR $5, is_transporter = is_transporter OR $6, updated_at = now() WHERE id = $1", [intoId, note, from.is_customer, from.is_vendor, from.is_agent, from.is_transporter]);
    return { moved };
  }

  async remove(id: string): Promise<void> {
    const { blockers } = await this.deleteCheck(id);
    if (blockers.length) throw new ConflictException(`${blockers[0]!.text}${blockers.length > 1 ? ` (and ${blockers.length - 1} more)` : ""}`);
    try { if (!(await this.db.one("DELETE FROM parties WHERE id = $1 RETURNING id", [id]))) throw new NotFoundException("Party not found"); }
    catch (e) { if ((e as { code?: string }).code === "23503") throw new ConflictException("This party has balances or documents. Archive it instead."); throw e; }
  }

  private requireBook(book: Book, ch: boolean) { if (book === "ch" && !ch) throw new NotFoundException(); }

  async addOpening(teamId: string, partyId: string, b: { book: Book; type: string; amount: number; billDate: string; dueDate?: string | null; ref: string }, ch: boolean): Promise<PartyDetail> {
    this.requireBook(b.book, ch);
    if (!(await this.db.one("SELECT 1 FROM parties WHERE id = $1", [partyId]))) throw new NotFoundException("Party not found");
    await this.db.q("INSERT INTO opening_bills (team_id, party_id, book, type, amount, bill_date, due_date, ref) VALUES ($1,$2,$3,$4,$5,$6,$7,$8)", [teamId, partyId, b.book, b.type, b.amount, b.billDate, b.dueDate ?? null, b.ref]);
    return this.get(partyId);
  }

  async removeOpening(id: string): Promise<void> {
    const used = await this.db.one<{ n: number; type: string }>("SELECT coalesce(sum(a.amount), 0)::float8 AS n, o.type FROM opening_bills o LEFT JOIN payment_allocations a ON a.opening_id = o.id AND EXISTS (SELECT 1 FROM payments pm WHERE pm.id = a.payment_id AND pm.status = 'confirmed') WHERE o.id = $1 GROUP BY o.type", [id]);
    if (used && used.n > 0) throw new ConflictException(`${rupee(used.n)} has already been ${used.type === "receivable" ? "received" : "paid"} against this. Cancel that ${used.type === "receivable" ? "receipt" : "payment"} first.`);
    if (!(await this.db.one("DELETE FROM opening_bills WHERE id = $1 RETURNING id", [id]))) throw new NotFoundException("Opening bill not found");
  }

  /** Totals per book and direction; the sum of the bills, the same figure the old book should show. */
  async openingSummary() {
    return this.db.q<{ book: Book; type: string; total: number; bills: number }>(`SELECT book, type, sum(amount)::float AS total, count(*)::int AS bills FROM opening_bills GROUP BY book, type ORDER BY book, type`);
  }

  /** Who owes what and for how long, as it stood on the `asOf` date (later documents, notes and payments are left out), from the dated opening bills (later joined by invoices). Buckets run from the due date, or the bill date if there is none. */
  async ageing(type: "receivable" | "payable", book: Book, asOf: string, ch: boolean, f: { partyId?: string; agentId?: string } = {}): Promise<AgeingRow[]> {
    this.requireBook(book, ch);
    const rows = await this.db.q<AgeingRow>(
      `WITH b AS (
         SELECT o.party_id, o.amount - coalesce((SELECT sum(a.amount) FROM payment_allocations a JOIN payments pm ON pm.id = a.payment_id WHERE a.opening_id = o.id AND pm.status = 'confirmed' AND pm.pay_date <= $3::date), 0) AS amount, ($3::date - coalesce(o.due_date, o.bill_date)) AS late
           FROM opening_bills o WHERE o.type = $1 AND o.book = $2 AND o.bill_date <= $3::date
         UNION ALL
         SELECT d.party_id, d.total - coalesce((SELECT sum(c.total) FROM sales_docs c WHERE c.parent_id = d.id AND c.kind IN ('credit_note','debit_note') AND c.status <> 'cancelled' AND c.doc_date <= $3::date), 0)
                  - coalesce((SELECT sum(a.amount) FROM payment_allocations a JOIN payments pm ON pm.id = a.payment_id WHERE a.invoice_id = d.id AND pm.status = 'confirmed' AND pm.pay_date <= $3::date), 0), ($3::date - coalesce(d.due_date, d.doc_date))
           FROM sales_docs d WHERE d.kind = CASE WHEN $1 = 'receivable' THEN 'invoice' ELSE 'bill' END AND d.status <> 'cancelled' AND d.book = $2 AND d.doc_date <= $3::date)
       SELECT p.id AS "partyId", p.name, p.archived,
         coalesce(sum(b.amount) FILTER (WHERE b.amount > 0 AND b.late <= 0), 0)::float AS "notDue", coalesce(sum(b.amount) FILTER (WHERE b.amount > 0 AND b.late BETWEEN 1 AND 30), 0)::float AS "d1_30",
         coalesce(sum(b.amount) FILTER (WHERE b.amount > 0 AND b.late BETWEEN 31 AND 60), 0)::float AS "d31_60", coalesce(sum(b.amount) FILTER (WHERE b.amount > 0 AND b.late BETWEEN 61 AND 90), 0)::float AS "d61_90",
         coalesce(sum(b.amount) FILTER (WHERE b.amount > 0 AND b.late > 90), 0)::float AS d90, coalesce(sum(b.amount) FILTER (WHERE b.amount > 0), 0)::float AS total,
         (coalesce(-sum(b.amount) FILTER (WHERE b.amount < 0), 0)
          + coalesce((SELECT sum(greatest(pm.amount + pm.deduction - coalesce((SELECT sum(a.amount) FROM payment_allocations a WHERE a.payment_id = pm.id), 0), 0)) FROM payments pm
                       WHERE pm.party_id = p.id AND pm.status = 'confirmed' AND NOT pm.refund AND pm.book = $2 AND pm.kind = CASE WHEN $1 = 'receivable' THEN 'receipt' ELSE 'payment' END AND pm.pay_date <= $3::date), 0))::float AS adv
       FROM b JOIN parties p ON p.id = b.party_id WHERE ($4::uuid IS NULL OR p.id = $4) AND ($5::uuid IS NULL OR p.agent_id = $5) GROUP BY p.id, p.name, p.archived`, [type, book, asOf, f.partyId ?? null, f.agentId ?? null]);
    // Same rule as everywhere else: a party's own advances (and bills settled for more than they were worth) come off what it owes, oldest buckets first.
    const out: AgeingRow[] = [];
    for (const r of rows as (AgeingRow & { adv: number })[]) {
      const { adv, ...row } = r;
      const keys = ["d90", "d61_90", "d31_60", "d1_30", "notDue"] as const;
      let left = adv;
      for (const k of keys) { const take = Math.min(Math.max(row[k], 0), left); row[k] = Math.round((row[k] - take) * 100) / 100; left -= take; }
      row.total = Math.round(keys.reduce((a, k) => a + row[k], 0) * 100) / 100;
      if (row.total > 0) out.push(row);
    }
    return out.sort((a, b) => b.total - a.total || a.name.toLowerCase().localeCompare(b.name.toLowerCase()));
  }

  async accounts(includeArchived = false): Promise<AccountInfo[]> {
    const rows = await this.db.q<AccountInfo>(`SELECT id, name, kind, book, opening_amount::float AS "openingAmount", opening_date AS "openingDate", archived, bank_name AS "bankName", account_no AS "accountNo", ifsc, upi_id AS "upiId", is_default_bank AS "isDefaultBank" FROM accounts ${includeArchived ? "" : "WHERE NOT archived"} ORDER BY kind, lower(name)`);
    return rows.map((r) => ({ ...r, openingDate: iso(r.openingDate) }));
  }
  async createAccount(teamId: string, b: { name: string; kind: string; book: Book; openingAmount: number; openingDate?: string; last4?: string; note?: string }, ch: boolean) {
    this.requireBook(b.book, ch);
    try {
      const a = await this.db.one<{ id: string }>("INSERT INTO accounts (team_id, name, kind, book, opening_amount, opening_date) VALUES ($1,$2,$3,$4,$5,coalesce($6::date, current_date)) RETURNING id", [teamId, b.name, b.kind, b.book, b.openingAmount, b.openingDate ?? null]);
      // Last four digits and the note are saved in the same call, so they cannot go missing on their own.
      if (b.last4 || b.note) await this.db.q("INSERT INTO account_meta (team_id, account_id, book, last4, note) VALUES ($1,$2,$3,$4,$5)", [teamId, a!.id, b.book, b.last4 ?? "", b.note ?? ""]);
    }
    catch (e) { if ((e as { code?: string }).code === "23505") throw new ConflictException("An account with that name exists"); throw e; }
    return this.accounts();
  }
  async updateAccount(id: string, b: { name?: string; openingAmount?: number; openingDate?: string; archived?: boolean; bankName?: string; accountNo?: string; ifsc?: string; upiId?: string; isDefaultBank?: boolean }) {
    try {
      if (b.isDefaultBank) {
        const k = await this.db.one<{ kind: string; archived: boolean }>("SELECT kind, archived FROM accounts WHERE id = $1", [id]);
        if (k && (k.kind !== "bank" || k.archived)) throw new BadRequestException("Only a live bank account can be the default for invoices");
        await this.db.q("UPDATE accounts SET is_default_bank = false WHERE is_default_bank AND id <> $1", [id]);
      }
      if (!(await this.db.one("UPDATE accounts SET name = coalesce($2, name), opening_amount = coalesce($3, opening_amount), opening_date = coalesce($4::date, opening_date), archived = coalesce($5, archived), bank_name = coalesce($6, bank_name), account_no = coalesce($7, account_no), ifsc = coalesce($8, ifsc), upi_id = coalesce($9, upi_id), is_default_bank = coalesce($10, is_default_bank AND coalesce($5, archived) IS NOT TRUE) WHERE id = $1 RETURNING id", [id, b.name ?? null, b.openingAmount ?? null, b.openingDate ?? null, b.archived ?? null, b.bankName ?? null, b.accountNo ?? null, b.ifsc ?? null, b.upiId ?? null, b.isDefaultBank ?? null]))) throw new NotFoundException("Account not found");
    } catch (e) { if ((e as { code?: string }).code === "23505") throw new ConflictException("An account with that name exists"); throw e; }
    return this.accounts(true);
  }
  async removeAccount(id: string) {
    try { if (!(await this.db.one("DELETE FROM accounts WHERE id = $1 RETURNING id", [id]))) throw new NotFoundException("Account not found"); }
    catch (e) { if ((e as { code?: string }).code === "23503") throw new ConflictException("This account has entries. Archive it instead."); throw e; }
  }

  /**
   * Import customers/vendors with their old dues, up to 500 rows per call. A row with an opening amount also creates one
   * dated opening bill. Existing GSTIN or the same name+phone is updated, not duplicated. Bad rows are listed with row numbers.
   */
  async importRows(teamId: string, raw: unknown[], offset: number, ch: boolean): Promise<ImportResult> {
    const errors: ImportResult["errors"] = [];
    const seen = new Set<string>();
    const good: { row: number; p: Party; open?: { type: string; amount: number; date: string; book: Book } }[] = [];
    const kindOf = (s?: string): PartyKind[] | null => {
      const parts = (s || "customer").split(/[,;|/\s]+/).map((x) => x.trim().toLowerCase()).filter(Boolean);
      return parts.every((x) => x in KIND_COL) ? (parts as PartyKind[]) : null;
    };
    raw.forEach((r, i) => {
      const row = offset + i + 1;
      const d = PartyImportRowSchema.safeParse(r);
      if (!d.success) return void errors.push({ row, message: d.error.issues.map((x) => { const f = String(x.path[0] ?? "row"); const nice: Record<string, string> = { name: "name", openingAmount: "opening amount", creditDays: "credit days", pincode: "pincode", phone: "phone" }; const w = nice[f] ?? f; return x.code === "invalid_type" ? `${w} is missing or not valid` : /too_small|>=/.test(x.code + x.message) && f === "openingAmount" ? "opening amount cannot be negative" : `${w} is not valid`; }).join("; ") });
      const v = d.data;
      const kinds = kindOf(v.kind);
      if (!kinds) return void errors.push({ row, message: `Unknown type "${v.kind}" (use customer, vendor, agent or transporter; separate several with a comma or space)` });
      const gstin = (v.gstin ?? "").toUpperCase();
      const phoneDigits = (v.phone ?? "").replace(/\D/g, "");
      if (phoneDigits && (phoneDigits.length < 10 || phoneDigits.length > 13)) return void errors.push({ row, message: `Phone ${v.phone} should have 10 digits` });
      if (gstin && !stateOfGstin(gstin)) return void errors.push({ row, message: `GSTIN ${gstin} is not valid` });
      const key = `${gstin || v.name.toLowerCase()}|${phoneKey(v.phone ?? "")}`;
      if (seen.has(key)) return void errors.push({ row, message: "Appears twice in this upload" });
      seen.add(key);
      let open: { type: string; amount: number; date: string; book: Book } | undefined;
      if (v.openingAmount) {
        const book = (v.book || "gst").toLowerCase();
        if (book !== "gst" && book !== "ch") return void errors.push({ row, message: `Unknown book "${v.book}" (gst or ch)` });
        if (book === "ch" && !ch) return void errors.push({ row, message: "You do not have the CH right" });
        const type = (v.openingType || (kinds.includes("vendor") && !kinds.includes("customer") ? "payable" : "receivable")).toLowerCase();
        if (type !== "receivable" && type !== "payable") return void errors.push({ row, message: `Unknown opening type "${v.openingType}"` });
        const date = v.openingDate || "";
        if (!/^\d{4}-\d{2}-\d{2}$/.test(date) || Number.isNaN(Date.parse(date))) return void errors.push({ row, message: "Opening date must be YYYY-MM-DD" });
        open = { type, amount: v.openingAmount, date, book };
      }
      good.push({ row, p: { name: v.name, kinds, phone: v.phone ?? "", email: v.email ?? "", gstin, address: v.address ?? "", city: v.city ?? "", pincode: v.pincode ?? "", creditDays: v.creditDays ?? 0, notes: "" }, open });
    });
    if (!good.length) return { created: 0, updated: 0, variants: 0, errors };

    // Find parties that already exist (same GSTIN, or same name and phone) so a repeated file does not duplicate them.
    const found = await this.db.q<{ id: string; gstin: string; name: string; phone_key: string }>(
      "SELECT id, gstin, name, phone_key FROM parties WHERE (gstin <> '' AND gstin = ANY($1::text[])) OR lower(name) = ANY($2::text[])", [good.map((g) => g.p.gstin).filter(Boolean), good.map((g) => g.p.name.toLowerCase())]);
    const existing = (p: Party) => found.find((f) => (p.gstin && f.gstin === p.gstin) || (f.name.toLowerCase() === p.name.toLowerCase() && f.phone_key === phoneKey(p.phone)));
    const fresh = good.filter((g) => !existing(g.p)), known = good.filter((g) => existing(g.p));
    const ids = new Map<number, string>();
    if (fresh.length) {
      const ins = await this.db.q<{ id: string; name: string }>(
        `INSERT INTO parties (team_id, name, is_customer, is_vendor, is_agent, is_transporter, phone, email, gstin, state_code, address, city, pincode, credit_days)
         SELECT $1, * FROM unnest($2::text[], $3::bool[], $4::bool[], $5::bool[], $6::bool[], $7::text[], $8::text[], $9::text[], $10::text[], $11::text[], $12::text[], $13::text[], $14::int[]) RETURNING id, name`,
        [teamId, fresh.map((g) => g.p.name), fresh.map((g) => g.p.kinds.includes("customer")), fresh.map((g) => g.p.kinds.includes("vendor")), fresh.map((g) => g.p.kinds.includes("agent")), fresh.map((g) => g.p.kinds.includes("transporter")),
          fresh.map((g) => g.p.phone), fresh.map((g) => g.p.email), fresh.map((g) => g.p.gstin), fresh.map((g) => stateOfGstin(g.p.gstin)), fresh.map((g) => g.p.address), fresh.map((g) => g.p.city), fresh.map((g) => g.p.pincode), fresh.map((g) => g.p.creditDays)]
      );
      // RETURNING order matches input order for a single INSERT ... SELECT unnest; map by position.
      ins.forEach((r, i) => ids.set(fresh[i]!.row, r.id));
    }
    for (const g of known) ids.set(g.row, existing(g.p)!.id);
    // Opening bills only for newly created parties, so importing the same file twice never doubles anyone's dues.
    const opens = fresh.filter((g) => g.open);
    if (opens.length) {
      await this.db.q(
        `INSERT INTO opening_bills (team_id, party_id, book, type, amount, bill_date, ref) SELECT $1, * FROM unnest($2::uuid[], $3::text[], $4::text[], $5::numeric[], $6::date[], $7::text[])`,
        [teamId, opens.map((g) => ids.get(g.row)), opens.map((g) => g.open!.book), opens.map((g) => g.open!.type), opens.map((g) => g.open!.amount), opens.map((g) => g.open!.date), opens.map(() => "Opening balance")]);
    }
    return { created: fresh.length, updated: known.length, variants: opens.length, errors };
  }
}
