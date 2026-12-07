import { BadRequestException, ConflictException, Injectable, NotFoundException } from "@nestjs/common";
import { PartyImportRowSchema, stateOfGstin, type AccountInfo, type AgeingRow, type Book, type ImportResult, type OpeningBill, type PartyDetail, type PartyKind, type PartyListItem, type PartyPage } from "@dhagabook/shared";
import { z } from "zod";
import { Db } from "../db/db.service";

type Row = Record<string, unknown>;
interface Party { name: string; kinds: PartyKind[]; phone: string; email: string; gstin: string; stateCode?: string | null; address: string; city: string; pincode: string; pricelistId?: string | null; agentId?: string | null; creditDays: number; notes: string; force?: boolean }
const like = (q: string) => `%${q.replace(/[\\%_]/g, (c) => `\\${c}`)}%`;
const KIND_COL: Record<PartyKind, string> = { customer: "is_customer", vendor: "is_vendor", agent: "is_agent", transporter: "is_transporter" };
const SELECT = `p.id, p.name, p.phone, p.city, p.gstin, p.archived,
  array_remove(ARRAY[CASE WHEN p.is_customer THEN 'customer' END, CASE WHEN p.is_vendor THEN 'vendor' END, CASE WHEN p.is_agent THEN 'agent' END, CASE WHEN p.is_transporter THEN 'transporter' END], NULL) AS kinds`;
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

  private async checkLinks(agentId?: string | null) {
    if (agentId && !(await this.db.one("SELECT 1 FROM parties WHERE id = $1 AND is_agent", [agentId]))) throw new BadRequestException("The agent must be a party marked as an agent");
  }

  async list(f: { q?: string; kind?: PartyKind; archived?: string; cursor?: string; limit: number }): Promise<PartyPage> {
    const where: string[] = [f.archived === "1" ? "TRUE" : "NOT p.archived"];
    const args: unknown[] = [];
    const arg = (v: unknown) => { args.push(v); return `$${args.length}`; };
    if (f.q) { const n = arg(like(f.q)); where.push(`(p.name ILIKE ${n} OR p.phone ILIKE ${n} OR p.gstin ILIKE ${n})`); }
    if (f.kind) where.push(KIND_COL[f.kind]!.replace(/^/, "p."));
    if (f.cursor) {
      let c: { t: string; id: string };
      try { c = z.object({ t: z.string(), id: z.string().uuid() }).parse(JSON.parse(Buffer.from(f.cursor, "base64url").toString())); } catch { throw new BadRequestException("Bad cursor"); }
      where.push(`(p.created_at, p.id) < (${arg(c.t)}::timestamptz, ${arg(c.id)}::uuid)`);
    }
    const rows = await this.db.q<PartyListItem & { createdAt: string }>(
      `SELECT ${SELECT}, to_char(p.created_at AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.US"Z"') AS "createdAt" FROM parties p WHERE ${where.join(" AND ")} ORDER BY p.created_at DESC, p.id DESC LIMIT ${f.limit + 1}`, args);
    const page = rows.slice(0, f.limit), last = page[page.length - 1];
    return { items: page.map(({ createdAt: _c, ...r }) => r), nextCursor: rows.length > f.limit && last ? Buffer.from(JSON.stringify({ t: last.createdAt, id: last.id })).toString("base64url") : null };
  }

  /** The picker used by every document: the best 10 matches by name, phone or GSTIN. */
  search(q: string, kind?: PartyKind): Promise<PartyListItem[]> {
    if (!q) return Promise.resolve([]);
    return this.db.q<PartyListItem>(
      `SELECT ${SELECT} FROM parties p WHERE NOT p.archived AND (p.name ILIKE $1 OR p.phone ILIKE $1 OR p.gstin ILIKE $1) ${kind ? `AND p.${KIND_COL[kind]}` : ""}
       ORDER BY (p.name ILIKE $2) DESC, lower(p.name) LIMIT 10`, [like(q), `${q.replace(/[\\%_]/g, (c) => `\\${c}`)}%`]);
  }

  async get(id: string): Promise<PartyDetail> {
    const p = await this.db.one<Row>(
      `SELECT ${SELECT}, p.email, p.state_code AS "stateCode", p.address, p.pincode, p.pricelist_id AS "pricelistId", p.agent_id AS "agentId", p.credit_days AS "creditDays", p.notes FROM parties p WHERE p.id = $1`, [id]);
    if (!p) throw new NotFoundException("Party not found");
    const openings = await this.db.q<OpeningBill & { amount: string }>(
      `SELECT id, book, type, amount, bill_date AS "billDate", due_date AS "dueDate", ref FROM opening_bills WHERE party_id = $1 ORDER BY bill_date, created_at`, [id]);
    const bills = openings.map((o) => ({ ...o, amount: Number(o.amount), billDate: iso(o.billDate), dueDate: o.dueDate ? iso(o.dueDate) : null }));
    const sum = (t: string) => bills.filter((b) => b.type === t).reduce((s, b) => s + b.amount, 0);
    // CH bills are already hidden by the database policy for members without the CH right.
    return { ...(p as unknown as PartyDetail), openings: bills, receivable: Math.round(sum("receivable") * 100) / 100, payable: Math.round(sum("payable") * 100) / 100 };
  }

  private cols(b: Partial<Party>) {
    const m: Row = {};
    if (b.name !== undefined) m.name = b.name;
    if (b.kinds) for (const [k, c] of Object.entries(KIND_COL)) m[c] = b.kinds.includes(k as PartyKind);
    for (const [k, c] of [["phone", "phone"], ["email", "email"], ["gstin", "gstin"], ["address", "address"], ["city", "city"], ["pincode", "pincode"], ["pricelistId", "pricelist_id"], ["agentId", "agent_id"], ["creditDays", "credit_days"], ["notes", "notes"]] as const) if ((b as Row)[k] !== undefined) m[c] = (b as Row)[k];
    if (b.gstin !== undefined || b.stateCode !== undefined) m.state_code = (b.gstin ? stateOfGstin(b.gstin) : null) ?? b.stateCode ?? null;
    return m;
  }

  private async duplicatePhone(phone: string, exceptId?: string) {
    const key = phoneKey(phone);
    if (key.length < 6) return [];
    return this.db.q<{ id: string; name: string }>("SELECT id, name FROM parties WHERE phone_key = $1 AND ($2::uuid IS NULL OR id <> $2) LIMIT 5", [key, exceptId ?? null]);
  }

  async create(teamId: string, b: Party): Promise<PartyDetail> {
    await this.checkLinks(b.agentId);
    if (!b.force) {
      const dup = await this.duplicatePhone(b.phone);
      if (dup.length) throw new ConflictException({ message: `${dup[0]!.name} already has this phone number. Save anyway if it is a different party.`, code: "duplicate_phone", existing: dup });
    }
    const m = this.cols(b);
    try {
      const r = await this.db.one<{ id: string }>(`INSERT INTO parties (team_id, ${Object.keys(m).join(", ")}) VALUES ($1, ${Object.keys(m).map((_, i) => `$${i + 2}`).join(", ")}) RETURNING id`, [teamId, ...Object.values(m)]);
      return this.get(r!.id);
    } catch (e) { this.fail(e); }
  }

  async update(id: string, b: Partial<Party> & { archived?: boolean }): Promise<PartyDetail> {
    await this.checkLinks(b.agentId);
    if (b.phone && !b.force) {
      const dup = await this.duplicatePhone(b.phone, id);
      if (dup.length) throw new ConflictException({ message: `${dup[0]!.name} already has this phone number. Save anyway if it is a different party.`, code: "duplicate_phone", existing: dup });
    }
    const m = this.cols(b);
    if (b.archived !== undefined) m.archived = b.archived;
    const keys = Object.keys(m);
    if (!keys.length) throw new BadRequestException("Nothing to change");
    try {
      if (!(await this.db.one(`UPDATE parties SET ${keys.map((k, i) => `${k} = $${i + 2}`).join(", ")}, updated_at = now() WHERE id = $1 RETURNING id`, [id, ...Object.values(m)]))) throw new NotFoundException("Party not found");
    } catch (e) { if (e instanceof NotFoundException) throw e; this.fail(e); }
    return this.get(id);
  }

  async remove(id: string): Promise<void> {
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
    if (!(await this.db.one("DELETE FROM opening_bills WHERE id = $1 RETURNING id", [id]))) throw new NotFoundException("Opening bill not found");
  }

  /** Totals per book and direction; the sum of the bills, the same figure the old book should show. */
  async openingSummary() {
    return this.db.q<{ book: Book; type: string; total: number; bills: number }>(`SELECT book, type, sum(amount)::float AS total, count(*)::int AS bills FROM opening_bills GROUP BY book, type ORDER BY book, type`);
  }

  /** Who owes what and for how long, from the dated opening bills (later joined by invoices). Buckets run from the due date, or the bill date if there is none. */
  async ageing(type: "receivable" | "payable", book: Book, asOf: string, ch: boolean): Promise<AgeingRow[]> {
    this.requireBook(book, ch);
    const rows = await this.db.q<AgeingRow>(
      `WITH b AS (
         SELECT o.party_id, o.amount - coalesce((SELECT sum(a.amount) FROM payment_allocations a JOIN payments pm ON pm.id = a.payment_id WHERE a.opening_id = o.id AND pm.status = 'confirmed'), 0) AS amount, ($3::date - coalesce(o.due_date, o.bill_date)) AS late
           FROM opening_bills o WHERE o.type = $1 AND o.book = $2
         UNION ALL
         SELECT d.party_id, d.total - coalesce((SELECT sum(c.total) FROM sales_docs c WHERE c.parent_id = d.id AND c.kind IN ('credit_note','debit_note') AND c.status <> 'cancelled'), 0)
                  - coalesce((SELECT sum(a.amount) FROM payment_allocations a JOIN payments pm ON pm.id = a.payment_id WHERE a.invoice_id = d.id AND pm.status = 'confirmed'), 0), ($3::date - coalesce(d.due_date, d.doc_date))
           FROM sales_docs d WHERE d.kind = CASE WHEN $1 = 'receivable' THEN 'invoice' ELSE 'bill' END AND d.status <> 'cancelled' AND d.book = $2)
       SELECT p.id AS "partyId", p.name,
         coalesce(sum(b.amount) FILTER (WHERE b.late <= 0), 0)::float AS "notDue", coalesce(sum(b.amount) FILTER (WHERE b.late BETWEEN 1 AND 30), 0)::float AS "d1_30",
         coalesce(sum(b.amount) FILTER (WHERE b.late BETWEEN 31 AND 60), 0)::float AS "d31_60", coalesce(sum(b.amount) FILTER (WHERE b.late BETWEEN 61 AND 90), 0)::float AS "d61_90",
         coalesce(sum(b.amount) FILTER (WHERE b.late > 90), 0)::float AS d90, sum(b.amount)::float AS total
       FROM b JOIN parties p ON p.id = b.party_id WHERE b.amount > 0 GROUP BY p.id, p.name ORDER BY sum(b.amount) DESC, lower(p.name)`, [type, book, asOf]);
    return rows;
  }

  async accounts(includeArchived = false): Promise<AccountInfo[]> {
    const rows = await this.db.q<AccountInfo>(`SELECT id, name, kind, book, opening_amount::float AS "openingAmount", opening_date AS "openingDate", archived FROM accounts ${includeArchived ? "" : "WHERE NOT archived"} ORDER BY kind, lower(name)`);
    return rows.map((r) => ({ ...r, openingDate: iso(r.openingDate) }));
  }
  async createAccount(teamId: string, b: { name: string; kind: string; book: Book; openingAmount: number; openingDate?: string }, ch: boolean) {
    this.requireBook(b.book, ch);
    try { await this.db.q("INSERT INTO accounts (team_id, name, kind, book, opening_amount, opening_date) VALUES ($1,$2,$3,$4,$5,coalesce($6::date, current_date))", [teamId, b.name, b.kind, b.book, b.openingAmount, b.openingDate ?? null]); }
    catch (e) { if ((e as { code?: string }).code === "23505") throw new ConflictException("An account with that name exists"); throw e; }
    return this.accounts();
  }
  async updateAccount(id: string, b: { name?: string; openingAmount?: number; openingDate?: string; archived?: boolean }) {
    try {
      if (!(await this.db.one("UPDATE accounts SET name = coalesce($2, name), opening_amount = coalesce($3, opening_amount), opening_date = coalesce($4::date, opening_date), archived = coalesce($5, archived) WHERE id = $1 RETURNING id", [id, b.name ?? null, b.openingAmount ?? null, b.openingDate ?? null, b.archived ?? null]))) throw new NotFoundException("Account not found");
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
      const parts = (s || "customer").split(/[,;|/]/).map((x) => x.trim().toLowerCase()).filter(Boolean);
      return parts.every((x) => x in KIND_COL) ? (parts as PartyKind[]) : null;
    };
    raw.forEach((r, i) => {
      const row = offset + i + 1;
      const d = PartyImportRowSchema.safeParse(r);
      if (!d.success) return void errors.push({ row, message: d.error.issues.map((x) => `${x.path.join(".")}: ${x.message}`).join("; ") });
      const v = d.data;
      const kinds = kindOf(v.kind);
      if (!kinds) return void errors.push({ row, message: `Unknown type "${v.kind}" (use customer, vendor, agent or transporter)` });
      const gstin = (v.gstin ?? "").toUpperCase();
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
