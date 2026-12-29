import { ConflictException, ForbiddenException, Inject, Injectable, NotFoundException } from "@nestjs/common";
import { can, MODULES, r2, type ArchivePage, type ArchiveRow, type Module, type RoleAccess } from "@dhagabook/shared";
import { AuditService } from "../audit/audit.service";
import { signImage } from "../catalog/images";
import { CONFIG, type AppConfig } from "../config";
import { Db } from "../db/db.service";
import { partyBalance } from "../parties/outstanding";

const paper = (table: string, type: string, module: Module, total: string | null, date: string, is?: string) => ({ table, type, module, is, paper: true, title: "x.number", join: "LEFT JOIN parties p ON p.id = x.party_id",
  detail: `concat_ws(', ', p.name, to_char(x.${date}, 'DD Mon YYYY')${total ? `, 'Rs ' || to_char(x.${total}, 'FM99,99,99,99,990.00')` : ""})` });

/** Records with an `archived` mark: the row stays, because bills and stock point at it. */
const MARKED: Record<string, { table: string; type: string; module: Module; title?: string; detail?: string; join?: string; where?: string;
  /** A saved paper: `is` picks its rows out of a shared table. It can only be archived, never deleted, because the books depend on it. */ paper?: boolean; is?: string }> = {
  product: { table: "products", type: "Product", module: "products", detail: "x.design_no" },
  variant: { table: "product_variants", type: "Colour or size", module: "products", title: "p.name || ', ' || concat_ws(' ', c.name, s.name)", detail: "x.sku", join: "JOIN products p ON p.id = x.product_id JOIN sizes s ON s.id = x.size_id LEFT JOIN colours c ON c.id = x.colour_id", where: "x.deleted AND NOT p.archived" },
  party: { table: "parties", type: "Customer or supplier", module: "parties", detail: "concat_ws(', ', nullif(x.phone, ''), nullif(x.city, ''))" },
  account: { table: "accounts", type: "Cash or bank account", module: "payments", where: "(x.book = 'gst' OR app_ch())" },
  pricelist: { table: "pricelists", type: "Price list", module: "products" },
  category: { table: "categories", type: "Category", module: "products" },
  size: { table: "sizes", type: "Size", module: "masters" }, colour: { table: "colours", type: "Colour", module: "masters" }, unit: { table: "units", type: "Unit", module: "masters" },
  godown: { table: "godowns", type: "Godown or shop", module: "masters" }, tax: { table: "tax_rates", type: "Tax rate", module: "masters" }, term: { table: "payment_terms", type: "Payment terms", module: "masters" },
  option: { table: "option_groups", type: "Extra detail", module: "products" }, section: { table: "work_centers", type: "Work section", module: "production" },
  invoice: paper("sales_docs", "Bill", "sales", "total", "doc_date", "x.kind = 'invoice'"), quotation: paper("sales_docs", "Estimate", "sales", "total", "doc_date", "x.kind = 'quotation'"),
  order: paper("sales_docs", "Sales order", "sales", "total", "doc_date", "x.kind = 'order'"), credit_note: paper("sales_docs", "Sale return", "sales", "total", "doc_date", "x.kind = 'credit_note'"),
  bill: paper("sales_docs", "Purchase bill", "purchase", "total", "doc_date", "x.kind = 'bill'"), debit_note: paper("sales_docs", "Purchase return", "purchase", "total", "doc_date", "x.kind = 'debit_note'"),
  po: paper("purchase_orders", "Purchase order", "purchase", "total", "po_date"), challan: paper("delivery_challans", "Delivery challan", "sales", null, "challan_date"),
  receipt: paper("payments", "Payment received", "payments", "amount", "pay_date", "x.kind = 'receipt'"), payout: paper("payments", "Payment made", "payments", "amount", "pay_date", "x.kind = 'payment'"),
  set: { table: "bundle_sets", type: "Set", module: "stock" }, bundle: { table: "bundles", type: "Bundle", module: "stock", where: "x.set_id IS NULL" },
};
const MARKED_OF_TABLE: Record<string, string> = Object.fromEntries(Object.entries(MARKED).map(([k, v]) => [v.table, k]));

/** Records nothing else points at: they are taken out of their table and kept whole. Their type in words. */
const KEPT = {
  sales_draft: "Draft bill", purchase_draft: "Draft purchase", purchase_order: "Draft purchase order", expense: "Expense", transfer: "Transfer", opening: "Old balance", lead: "Enquiry", followup: "Follow-up", employee: "Staff member",
  bom: "Recipe", job_work: "Job work", plan: "Production plan", rule: "Commission rule", place: "Address or contact", option_value: "Option", advance: "Salary advance", photo: "Product photo", file: "File", note: "Private note", gst_payment: "GST payment", itc_reversal: "Input GST reversal", eway: "E-way bill draft",
} as const;
export type KeptKind = keyof typeof KEPT;
/** Work that already gave its goods back when it was deleted comes back as cancelled, so stock is not counted twice. An advance is owed again. */
const ON_RESTORE: Partial<Record<KeptKind, string>> = { job_work: "UPDATE job_works SET cancelled_at = coalesce(cancelled_at, now()) WHERE id = $1", plan: "UPDATE production_plans SET status = 'cancelled' WHERE id = $1",
  advance: "UPDATE employees e SET advance = e.advance + a.amount FROM employee_advances a WHERE a.id = $1 AND e.id = a.employee_id" };

interface Who { teamId: string; userId: string; may: string | RoleAccess | null }
type Rows = { t: string; r: Record<string, unknown> }[];
const isMarked = (kind: string) => Object.hasOwn(MARKED, kind);
const ident = (s: string) => `"${s.replace(/"/g, '""')}"`;
const code = (e: unknown) => (e as { code?: string }).code;

@Injectable()
export class ArchiveService {
  constructor(private readonly db: Db, private readonly audit: AuditService, @Inject(CONFIG) private readonly cfg: AppConfig) {}

  /** Put a marked record in the Archive. False when there is no such record. Archiving twice is harmless. */
  async mark(table: string, id: string): Promise<boolean> {
    if (!MARKED_OF_TABLE[table]) throw new Error(`${table} has no archive mark`);
    return !!(await this.db.one(`UPDATE ${table} SET archived = true WHERE id = $1 RETURNING id`, [id]));
  }

  /** The rows that go when this one is deleted: its own, then everything that is deleted with it (and `also`: tables the caller clears itself). */
  private async collect(table: string, ids: string[], also: readonly string[], out: Rows, depth = 0): Promise<void> {
    if (!ids.length || depth > 4) return;
    const rows = await this.db.q<{ r: Record<string, unknown> }>(`SELECT to_jsonb(x) AS r FROM ${ident(table)} x WHERE x.id = ANY($1::uuid[])`, [ids]);
    out.push(...rows.map(({ r }) => ({ t: table, r })));
    await this.children(table, ids, also, out, depth);
  }
  private async children(table: string, ids: string[], also: readonly string[], out: Rows, depth: number): Promise<void> {
    const refs = await this.db.q<{ tbl: string; col: string; key: boolean }>(
      `SELECT DISTINCT c.conrelid::regclass::text AS tbl, a.attname AS col, EXISTS (SELECT 1 FROM pg_attribute k WHERE k.attrelid = c.conrelid AND k.attname = 'id') AS key
       FROM pg_constraint c JOIN pg_attribute a ON a.attrelid = c.conrelid AND a.attnum = ANY (c.conkey)
       WHERE c.contype = 'f' AND c.confrelid = $1::regclass AND a.attname <> 'team_id' AND (c.confdeltype = 'c' OR c.conrelid::regclass::text = ANY($2::text[]))`, [table, also]);
    for (const x of refs) {
      const rows = await this.db.q<{ r: Record<string, unknown> }>(`SELECT to_jsonb(x) AS r FROM ${ident(x.tbl)} x WHERE x.${ident(x.col)} = ANY($1::uuid[])`, [ids]);
      out.push(...rows.map(({ r }) => ({ t: x.tbl, r })));
      if (x.key && rows.length) await this.children(x.tbl, rows.map(({ r }) => String(r.id)), also, out, depth + 1);
    }
  }

  /** Keep a copy of a record that is about to be deleted. Call it before anything of the record is removed. */
  async keep(kind: KeptKind, table: string, id: string, module: Module, title: string, detail = "", also: readonly string[] = [], book: "gst" | "ch" = "gst", first?: { table: string; id: string | null }): Promise<void> {
    const rows: Rows = [];
    if (first?.id) await this.collect(first.table, [first.id], [], rows, 4); // the record this one points at, which goes too
    await this.collect(table, [id], also, rows);
    if (!rows.length) return;
    await this.db.q(`INSERT INTO archive_items (team_id, kind, ref_id, module, book, title, detail, rows, archived_by) VALUES (app_tid(), $1, $2, $3, $4, $5, $6, $7::jsonb, nullif(current_setting('app.user_id', true), '')::uuid)`,
      [kind, id, module, book, title.slice(0, 200) || KEPT[kind], detail.slice(0, 200), JSON.stringify(rows)]);
  }

  async list(who: Who, f: { q?: string; kind?: string }): Promise<ArchivePage> {
    const see = (m: string) => can(who.may, m as Module, "view");
    const at = (c: string) => `to_char(${c} AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS"Z"')`;
    const parts = Object.entries(MARKED).filter(([, m]) => see(m.module)).map(([k, m]) => `(SELECT '${k}' AS kind, x.id, ${m.title ?? "x.name"} AS title, ${m.detail ?? "''"} AS detail, '${m.module}' AS module, x.archived_at AS at0, x.archived_by AS by0,
      ${k === "party" ? "array_remove(ARRAY[CASE WHEN x.is_customer THEN 'customer' END, CASE WHEN x.is_vendor THEN 'vendor' END, CASE WHEN x.is_agent THEN 'agent' END, CASE WHEN x.is_transporter THEN 'transporter' END], NULL)" : "NULL::text[]"} AS roles
      FROM ${m.table} x ${m.join ?? ""} WHERE x.archived AND x.purged_at IS NULL${[m.is, m.where].filter(Boolean).map((w) => ` AND ${w}`).join("")})`);
    const kept = "(SELECT kind, id, title, detail, module, archived_at, archived_by, NULL::text[] FROM archive_items WHERE module = ANY($2::text[]))";
    const all = [...parts, kept].join(" UNION ALL ");
    const like = f.q ? `%${f.q.replace(/[\\%_]/g, (c) => `\\${c}`)}%` : null, found = "($1::text IS NULL OR a.title ILIKE $1 OR a.detail ILIKE $1)";
    const mine = MODULES.filter(see);
    // "party:vendor" asks for the parties that are suppliers.
    const asked = f.kind ? f.kind.split(",") : null, kinds = asked?.filter((k) => !k.includes(":")) ?? null, roles = asked?.filter((k) => k.startsWith("party:")).map((k) => k.slice(6)) ?? [];
    const rows = await this.db.q<{ kind: string; id: string; title: string; detail: string; module: string; at: string | null; by: string | null; img: string | null }>(
      `SELECT a.kind, a.id, a.title, a.detail, a.module, ${at("a.at0")} AS at, (SELECT coalesce(nullif(u.name, ''), u.email) FROM users u WHERE u.id = a.by0) AS by,
              CASE WHEN a.kind = 'product' THEN (SELECT i.id FROM product_images i WHERE i.product_id = a.id ORDER BY (i.slot = 'front') DESC, i.position, i.created_at LIMIT 1) END AS img FROM (${all}) a
       WHERE ${found} AND ($3::text[] IS NULL OR a.kind = ANY($3::text[]) OR a.roles && $4::text[]) ORDER BY a.at0 DESC NULLS LAST, a.title LIMIT 300`, [like, mine, kinds, roles]);
    const count = await this.db.q<{ kind: string; n: number }>(`SELECT a.kind, count(*)::int AS n FROM (${all}) a WHERE ${found} GROUP BY a.kind`, [like, mine]);
    const type = (k: string) => MARKED[k]?.type ?? KEPT[k as KeptKind] ?? k;
    const items: ArchiveRow[] = rows.map(({ module, img, ...r }) => ({ ...r, type: type(r.kind), thumbUrl: img ? `/img/${img}/thumb?s=${signImage(this.cfg.jwtSecret, img)}` : null,
      canRestore: can(who.may, module as Module, "edit"), canRemove: !MARKED[r.kind]?.paper && can(who.may, module as Module, "delete") }));
    return { items, kinds: count.map(({ kind, n }) => ({ kind, type: type(kind), n })).sort((a, b) => a.type.localeCompare(b.type)) };
  }

  /** Take a saved paper out of its list. Everything else goes to the Archive through its own delete, which has its own checks. */
  async put(who: Who, kind: string, id: string): Promise<void> {
    const m = isMarked(kind) ? MARKED[kind]! : null;
    if (!m?.paper) throw new NotFoundException();
    this.need(who, m.module, "delete");
    const r = await this.db.one<{ title: string }>(`UPDATE ${m.table} x SET archived = true WHERE x.id = $1${m.is ? ` AND ${m.is}` : ""} RETURNING x.number AS title`, [id]);
    if (!r) throw new NotFoundException();
    await this.audit.log(who.teamId, who.userId, "archive", kind, id, r.title);
  }

  private need(who: Who, module: string, action: "edit" | "delete") { if (!can(who.may, module as Module, action)) throw new ForbiddenException("You do not have permission to do this"); }
  private async marked(kind: string, id: string) {
    const m = MARKED[kind]!, r = await this.db.one<{ title: string }>(`SELECT ${m.title ?? "x.name"} AS title FROM ${m.table} x ${m.join ?? ""} WHERE x.id = $1 AND x.archived AND x.purged_at IS NULL${m.is ? ` AND ${m.is}` : ""} FOR UPDATE OF x`, [id]);
    if (!r) throw new NotFoundException("This is no longer in the Archive");
    return { m, title: r.title };
  }
  private async kept(kind: string, id: string) {
    const r = await this.db.one<{ ref: string; title: string; module: string; book: "gst" | "ch"; rows: Rows }>("SELECT ref_id AS ref, title, module, book, rows FROM archive_items WHERE id = $1 AND kind = $2 FOR UPDATE", [id, kind]);
    if (!r) throw new NotFoundException("This is no longer in the Archive");
    return r;
  }

  async restore(who: Who, kind: string, id: string): Promise<void> {
    if (isMarked(kind)) {
      const { m, title } = await this.marked(kind, id);
      this.need(who, m.module, "edit");
      try {
        await this.db.q(`UPDATE ${m.table} SET archived = false${kind === "variant" ? ", deleted = false" : ""} WHERE id = $1`, [id]);
        if (kind === "set") await this.db.q("UPDATE bundles SET archived = false WHERE set_id = $1 AND purged_at IS NULL", [id]);
      } catch (e) { if (code(e) === "23505") throw new ConflictException(`You already have another "${title}" in use. Rename that one first, then restore this.`); throw e; }
      await this.audit.log(who.teamId, who.userId, "restore", kind, id, title);
      return;
    }
    const k = await this.kept(kind, id);
    this.need(who, k.module, "edit");
    try {
      for (const { t, r } of k.rows) {
        // Columns the database fills in itself cannot be written back.
        const cols = (await this.db.q<{ c: string }>("SELECT attname AS c FROM pg_attribute WHERE attrelid = $1::regclass AND attnum > 0 AND NOT attisdropped AND attgenerated = ''", [ident(t)])).map((x) => x.c).filter((c) => c in r).map(ident).join(", ");
        await this.db.q(`INSERT INTO ${ident(t)} (${cols}) SELECT ${cols} FROM jsonb_populate_record(NULL::${ident(t)}, $1::jsonb)`, [JSON.stringify(r)]);
      }
      const after = ON_RESTORE[kind as KeptKind];
      if (after) await this.db.q(after, [k.ref]);
    } catch (e) {
      if (code(e) === "23505") throw new ConflictException(`"${k.title}" cannot come back: another one with the same number or name was made since.`);
      if (code(e) === "23503") throw new ConflictException(`"${k.title}" cannot come back: what it belongs to was removed for good.`);
      throw e;
    }
    await this.db.q("DELETE FROM archive_items WHERE id = $1", [id]);
    await this.audit.log(who.teamId, who.userId, "restore", kind, k.ref, k.title, k.book);
  }

  /** Removes it for good. When old bills still use it, those bills keep showing its name and it is gone from everywhere else. */
  async remove(who: Who, kind: string, id: string): Promise<void> {
    if (!isMarked(kind)) {
      const k = await this.kept(kind, id);
      this.need(who, k.module, "delete");
      await this.db.q("DELETE FROM archive_items WHERE id = $1", [id]);
      for (const t of ["attachments", "record_notes"]) await this.db.q(`DELETE FROM ${t} WHERE entity_id = $1`, [k.ref]);
      await this.audit.log(who.teamId, who.userId, "delete", kind, k.ref, `Removed for good: ${k.title}`, k.book);
      return;
    }
    const { m, title } = await this.marked(kind, id);
    this.need(who, m.module, "delete");
    if (m.paper) throw new ConflictException(`${title} is part of your books, so it cannot be deleted. It stays in the Archive.`);
    if (kind === "party") {
      const bal = r2(await partyBalance(this.db, id));
      if (Math.abs(bal) >= 0.01) throw new ConflictException(`${title} still has a balance of Rs ${Math.abs(bal).toLocaleString("en-IN")}. Settle it first, or your totals would no longer add up.`);
    }
    await this.db.q("SAVEPOINT purge");
    try {
      if (kind === "set") await this.db.q("UPDATE bundles SET purged_at = now() WHERE set_id = $1", [id]);
      if (kind === "option" || kind === "set") throw Object.assign(new Error(), { code: "23503" }); // the starting groups are made again when a shop has none, so the row stays; a set stays for its bundles
      await this.db.q(`DELETE FROM ${m.table} WHERE id = $1`, [id]); await this.db.q("RELEASE SAVEPOINT purge");
    } catch (e) {
      if (code(e) !== "23503") throw e;
      await this.db.q("ROLLBACK TO SAVEPOINT purge");
      await this.db.q(`UPDATE ${m.table} SET purged_at = now() WHERE id = $1`, [id]);
      // What is not needed to show an old bill goes: photos and prices of a product.
      if (kind === "product") { await this.db.q("DELETE FROM product_images WHERE product_id = $1", [id]); await this.db.q("DELETE FROM pricelist_items WHERE product_id = $1", [id]); await this.db.q("DELETE FROM stock_levels WHERE variant_id IN (SELECT id FROM product_variants WHERE product_id = $1)", [id]); }
    }
    await this.audit.log(who.teamId, who.userId, "delete", kind, id, `Removed for good: ${title}`);
  }
}
