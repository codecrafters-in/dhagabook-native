import { BadRequestException, Injectable, NotFoundException } from "@nestjs/common";
import { z } from "zod";
import type { BundleInfo, StockDoc, StockDocItem, StockLevelPage, StockLevelRow, StockMoveRow, StockSummaryRow } from "@dhagabook/shared";
import { Db } from "../db/db.service";
import { AuditService } from "../audit/audit.service";

type Kind = StockDoc["kind"];
const like = (q: string) => `%${q.replace(/[\\%_]/g, (c) => `\\${c}`)}%`;
const enc = (o: object) => Buffer.from(JSON.stringify(o)).toString("base64url");
function dec<T extends z.ZodType>(s: string, schema: T): z.output<T> {
  try { return schema.parse(JSON.parse(Buffer.from(s, "base64url").toString())); } catch { throw new BadRequestException("Bad cursor"); }
}

@Injectable()
export class StockService {
  constructor(private readonly db: Db, private readonly audit: AuditService) {}

  async allowNegative(): Promise<boolean> { return (await this.db.one<{ v: boolean }>("SELECT allow_negative_stock AS v FROM team_company"))?.v ?? false; }
  async setAllowNegative(teamId: string, userId: string, v: boolean) {
    await this.audit.log(teamId, userId, "setting", "allow_negative_stock", "", String(v));
    await this.db.q(`INSERT INTO team_company (team_id, allow_negative_stock) VALUES ($1, $2) ON CONFLICT (team_id) DO UPDATE SET allow_negative_stock = $2, updated_at = now()`, [teamId, v]);
    return { allowNegative: v };
  }

  private async godown(id: string) {
    if (!(await this.db.one("SELECT 1 FROM godowns WHERE id = $1 AND NOT archived", [id]))) throw new BadRequestException("Unknown or archived godown");
  }

  private async newDoc(kind: Kind, userId: string, from: string | null, to: string | null, note: string): Promise<string> {
    const d = await this.db.one<{ id: string }>(
      "INSERT INTO stock_docs (team_id, kind, from_godown_id, to_godown_id, note, created_by) VALUES (app_tid(), $1, $2, $3, $4, $5) RETURNING id", [kind, from, to, note, userId]);
    return d!.id;
  }

  /**
   * The only place stock changes. The level row is upserted with qty = qty + delta, so concurrent requests lock the row and
   * cannot lose an update; the move is appended in the same transaction. Returns the level before the change.
   */
  private async move(doc: string, item: { variantId?: string; bundleId?: string }, godownId: string, delta: number, allowNeg: boolean, expected: number | null = null, label = ""): Promise<number> {
    const isVariant = !!item.variantId;
    const id = (isVariant ? item.variantId : item.bundleId)!;
    const [table, col] = isVariant ? ["stock_levels", "variant_id"] : ["bundle_levels", "bundle_id"];
    let r: { qty: number } | undefined;
    try {
      r = await this.db.one<{ qty: number }>(
        `INSERT INTO ${table} (team_id, ${col}, godown_id, qty) VALUES (app_tid(), $1, $2, $3)
         ON CONFLICT (team_id, ${col}, godown_id) DO UPDATE SET qty = ${table}.qty + EXCLUDED.qty RETURNING qty`, [id, godownId, delta]);
    } catch (e) { if ((e as { code?: string }).code === "23503") throw new BadRequestException("Unknown item or godown"); throw e; }
    const after = r!.qty;
    if (after < 0 && !allowNeg) throw new BadRequestException(`Not enough stock${label ? ` of ${label}` : ""}: ${after - delta} available, ${-delta} needed`);
    await this.db.q(`INSERT INTO stock_moves (team_id, doc_id, variant_id, bundle_id, godown_id, qty, expected) VALUES (app_tid(), $1, $2, $3, $4, $5, $6)`,
      [doc, item.variantId ?? null, item.bundleId ?? null, godownId, delta, expected]);
    return after - delta;
  }

  private async labels(ids: string[]): Promise<Map<string, string>> {
    const rows = await this.db.q<{ id: string; sku: string }>("SELECT id, sku FROM product_variants WHERE id = ANY($1::uuid[])", [ids]);
    return new Map(rows.map((r) => [r.id, r.sku]));
  }

  /** Same variant twice in a document is merged; lines are applied in id order so two documents cannot deadlock each other. */
  private merge<T extends { variantId: string }>(lines: T[], add: (a: T, b: T) => T): T[] {
    const m = new Map<string, T>();
    for (const l of lines) m.set(l.variantId, m.has(l.variantId) ? add(m.get(l.variantId)!, l) : l);
    return [...m.values()].sort((a, b) => a.variantId.localeCompare(b.variantId));
  }

  async adjust(userId: string, b: { godownId: string; note: string; lines: { variantId: string; qty: number }[] }) {
    await this.godown(b.godownId);
    const neg = await this.allowNegative();
    const lines = this.merge(b.lines, (x, y) => ({ ...x, qty: x.qty + y.qty })).filter((l) => l.qty !== 0);
    if (!lines.length) throw new BadRequestException("Nothing to adjust");
    const doc = await this.newDoc("adjust", userId, null, b.godownId, b.note);
    const lab = await this.labels(lines.map((l) => l.variantId));
    for (const l of lines) await this.move(doc, { variantId: l.variantId }, b.godownId, l.qty, neg, null, lab.get(l.variantId));
    return this.doc(doc);
  }

  async transfer(userId: string, b: { fromGodownId: string; toGodownId: string; note: string; lines: { variantId: string; qty: number }[] }) {
    await this.godown(b.fromGodownId); await this.godown(b.toGodownId);
    const neg = await this.allowNegative();
    const lines = this.merge(b.lines, (x, y) => ({ ...x, qty: x.qty + y.qty }));
    const doc = await this.newDoc("transfer", userId, b.fromGodownId, b.toGodownId, b.note);
    const lab = await this.labels(lines.map((l) => l.variantId));
    // Rows are locked in one global order (godown, then variant) so two opposite transfers cannot wait on each other.
    const ops = lines.flatMap((l) => [{ g: b.fromGodownId, v: l.variantId, d: -l.qty }, { g: b.toGodownId, v: l.variantId, d: l.qty }]).sort((x, y) => x.g.localeCompare(y.g) || x.v.localeCompare(y.v));
    for (const op of ops) await this.move(doc, { variantId: op.v }, op.g, op.d, op.d > 0 || neg, null, lab.get(op.v));
    return this.doc(doc);
  }

  /** A count posts the difference between what was counted and what the books said at that moment. */
  async count(userId: string, b: { godownId: string; note: string; lines: { variantId: string; counted: number }[] }) {
    await this.godown(b.godownId);
    const lines = this.merge(b.lines, (_x, y) => y);
    const doc = await this.newDoc("count", userId, null, b.godownId, b.note);
    for (const l of lines) {
      let r: { qty: number } | undefined;
      try { r = await this.db.one<{ qty: number }>(`INSERT INTO stock_levels (team_id, variant_id, godown_id, qty) VALUES (app_tid(), $1, $2, 0) ON CONFLICT (team_id, variant_id, godown_id) DO UPDATE SET qty = stock_levels.qty RETURNING qty`, [l.variantId, b.godownId]); }
      catch (e) { if ((e as { code?: string }).code === "23503") throw new BadRequestException("Unknown item"); throw e; }
      await this.move(doc, { variantId: l.variantId }, b.godownId, l.counted - r!.qty, true, r!.qty);
    }
    return this.doc(doc);
  }

  /** Used by sales and purchase: pieces out (sale, purchase_return) or in (return, purchase), as one stock document. Same locking order as everything else. */
  async postSale(kind: "sale" | "return" | "purchase" | "purchase_return", userId: string, godownId: string, lines: { variantId: string; qty: number }[], note: string): Promise<string> {
    await this.godown(godownId);
    const neg = await this.allowNegative();
    const out = kind === "sale" || kind === "purchase_return";
    const merged = this.merge(lines, (a, b) => ({ ...a, qty: a.qty + b.qty }));
    const doc = await this.newDoc(kind, userId, out ? godownId : null, out ? null : godownId, note);
    const lab = await this.labels(merged.map((l) => l.variantId));
    for (const l of merged) await this.move(doc, { variantId: l.variantId }, godownId, out ? -l.qty : l.qty, !out || neg, null, lab.get(l.variantId));
    return doc;
  }

  async doc(id: string): Promise<StockDoc> {
    const d = await this.db.one<Omit<StockDoc, "moves">>(
      `SELECT id, kind, from_godown_id AS "fromGodownId", to_godown_id AS "toGodownId", note, to_char(created_at AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS"Z"') AS "createdAt" FROM stock_docs WHERE id = $1`, [id]);
    if (!d) throw new NotFoundException();
    const moves = await this.db.q<StockMoveRow>(
      `SELECT m.id, m.doc_id AS "docId", $2::text AS kind, m.variant_id AS "variantId", m.bundle_id AS "bundleId", m.godown_id AS "godownId", m.qty, m.expected,
              to_char(m.created_at AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS"Z"') AS "createdAt", coalesce(v.sku, b.name) AS label
       FROM stock_moves m LEFT JOIN product_variants v ON v.id = m.variant_id LEFT JOIN bundles b ON b.id = m.bundle_id WHERE m.doc_id = $1 ORDER BY label, m.qty`, [id, d.kind]);
    return { ...d, moves };
  }

  async docs(cursor?: string, limit = 30): Promise<{ items: StockDocItem[]; nextCursor: string | null }> {
    const args: unknown[] = [];
    let where = "TRUE";
    if (cursor) { const c = dec(cursor, z.object({ t: z.string(), id: z.string().uuid() })); args.push(c.t, c.id); where = "(d.created_at, d.id) < ($1::timestamptz, $2::uuid)"; }
    const rows = await this.db.q<StockDocItem & { ts: string }>(
      `SELECT d.id, d.kind, d.from_godown_id AS "fromGodownId", d.to_godown_id AS "toGodownId", d.note, to_char(d.created_at AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS"Z"') AS "createdAt",
              to_char(d.created_at AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.US"Z"') AS ts, (SELECT count(*)::int FROM stock_moves m WHERE m.doc_id = d.id AND (d.kind <> 'transfer' OR m.qty > 0)) AS lines
       FROM stock_docs d WHERE ${where} ORDER BY d.created_at DESC, d.id DESC LIMIT ${limit + 1}`, args);
    const page = rows.slice(0, limit), last = page[page.length - 1];
    return { items: page.map(({ ts: _t, ...r }) => r), nextCursor: rows.length > limit && last ? enc({ t: last.ts, id: last.id }) : null };
  }

  async levels(f: { godownId?: string; q?: string; cursor?: string; limit: number }): Promise<StockLevelPage> {
    const where = ["TRUE"]; const args: unknown[] = [];
    const arg = (v: unknown) => { args.push(v); return `$${args.length}`; };
    if (f.godownId) where.push(`l.godown_id = ${arg(f.godownId)}`);
    if (f.q) { const n = arg(like(f.q)); where.push(`(v.sku ILIKE ${n} OR p.name ILIKE ${n} OR p.design_no ILIKE ${n})`); }
    if (f.cursor) { const c = dec(f.cursor, z.object({ s: z.string(), v: z.string().uuid(), g: z.string().uuid() })); where.push(`(v.sku, l.variant_id, l.godown_id) > (${arg(c.s)}, ${arg(c.v)}::uuid, ${arg(c.g)}::uuid)`); }
    const rows = await this.db.q<StockLevelRow>(
      `SELECT l.variant_id AS "variantId", l.godown_id AS "godownId", l.qty, v.sku, p.design_no AS "designNo", p.name, s.name AS size, c.name AS colour
       FROM stock_levels l JOIN product_variants v ON v.id = l.variant_id JOIN products p ON p.id = v.product_id JOIN sizes s ON s.id = v.size_id LEFT JOIN colours c ON c.id = v.colour_id
       WHERE ${where.join(" AND ")} ORDER BY v.sku, l.variant_id, l.godown_id LIMIT ${f.limit + 1}`, args);
    const page = rows.slice(0, f.limit), last = page[page.length - 1];
    return { items: page, nextCursor: rows.length > f.limit && last ? enc({ s: last.sku, v: last.variantId, g: last.godownId }) : null };
  }

  summary(): Promise<StockSummaryRow[]> {
    return this.db.q<StockSummaryRow>(
      `SELECT g.id AS "godownId", g.name AS godown, coalesce(sum(l.qty), 0)::int AS pieces, count(l.variant_id) FILTER (WHERE l.qty <> 0)::int AS variants,
              coalesce((SELECT sum(bl.qty) FROM bundle_levels bl WHERE bl.godown_id = g.id), 0)::int AS bundles
       FROM godowns g LEFT JOIN stock_levels l ON l.godown_id = g.id WHERE NOT g.archived GROUP BY g.id, g.name, g.sort ORDER BY g.sort, g.name`);
  }

  async ledger(variantId: string): Promise<StockMoveRow[]> {
    return this.db.q<StockMoveRow>(
      `SELECT m.id, m.doc_id AS "docId", d.kind, m.variant_id AS "variantId", NULL::uuid AS "bundleId", m.godown_id AS "godownId", m.qty, m.expected,
              to_char(m.created_at AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS"Z"') AS "createdAt", v.sku AS label
       FROM stock_moves m JOIN stock_docs d ON d.id = m.doc_id JOIN product_variants v ON v.id = m.variant_id WHERE m.variant_id = $1 ORDER BY m.created_at DESC, m.id DESC LIMIT 200`, [variantId]);
  }

  // ---- bundles ----
  async bundles(): Promise<BundleInfo[]> {
    const rows = await this.db.q<BundleInfo & { designNo: string }>(
      `SELECT b.id, b.product_id AS "productId", p.design_no AS "designNo", b.colour_id AS "colourId", b.name, b.archived,
         coalesce((SELECT json_agg(json_build_object('sizeId', i.size_id, 'size', s.name, 'qty', i.qty) ORDER BY s.sort) FROM bundle_items i JOIN sizes s ON s.id = i.size_id WHERE i.bundle_id = b.id), '[]') AS items,
         coalesce((SELECT json_agg(json_build_object('godownId', bl.godown_id, 'qty', bl.qty)) FROM bundle_levels bl WHERE bl.bundle_id = b.id AND bl.qty <> 0), '[]') AS "onHand"
       FROM bundles b JOIN products p ON p.id = b.product_id ORDER BY b.name`);
    return rows;
  }

  async createBundle(b: { productId: string; colourId?: string | null; name: string; items: { sizeId: string; qty: number }[] }): Promise<BundleInfo[]> {
    const sizes = new Set(b.items.map((i) => i.sizeId));
    if (sizes.size !== b.items.length) throw new BadRequestException("A size is listed twice");
    try {
      const r = await this.db.one<{ id: string }>("INSERT INTO bundles (team_id, product_id, colour_id, name) VALUES (app_tid(), $1, $2, $3) RETURNING id", [b.productId, b.colourId ?? null, b.name]);
      for (const i of b.items) await this.db.q("INSERT INTO bundle_items (team_id, bundle_id, size_id, qty) VALUES (app_tid(), $1, $2, $3)", [r!.id, i.sizeId, i.qty]);
    } catch (e) {
      const err = e as { code?: string; constraint?: string };
      if (err.code === "23505") throw new BadRequestException("A bundle with this name already exists");
      if (err.code === "23503") throw new BadRequestException("Unknown design, colour or size");
      throw e;
    }
    // Every size in the bundle must exist as a variant of the design (and colour), or the bundle could never be made.
    const missing = await this.db.q<{ n: string }>(
      `SELECT s.name AS n FROM bundle_items i JOIN bundles bu ON bu.id = i.bundle_id JOIN sizes s ON s.id = i.size_id
       WHERE bu.name = $1 AND NOT EXISTS (SELECT 1 FROM product_variants v WHERE v.product_id = bu.product_id AND v.size_id = i.size_id AND v.colour_id IS NOT DISTINCT FROM bu.colour_id AND NOT v.archived)`, [b.name]);
    if (missing.length) throw new BadRequestException(`The design has no variant for size ${missing.map((m) => m.n).join(", ")}`);
    return this.bundles();
  }

  async archiveBundle(id: string, archived: boolean): Promise<BundleInfo[]> {
    const r = await this.db.q("UPDATE bundles SET archived = $2 WHERE id = $1 RETURNING id", [id, archived]);
    if (!r.length) throw new NotFoundException();
    return this.bundles();
  }

  /** Make: pieces go down, bundles go up. Open: the reverse. Both are one document so the books always balance. */
  async makeOrOpen(kind: "make" | "open", userId: string, bundleId: string, b: { godownId: string; count: number; note: string }) {
    await this.godown(b.godownId);
    const bundle = await this.db.one<{ id: string; archived: boolean }>("SELECT id, archived FROM bundles WHERE id = $1", [bundleId]);
    if (!bundle) throw new NotFoundException();
    if (bundle.archived && kind === "make") throw new BadRequestException("This bundle is archived");
    const neg = await this.allowNegative();
    const parts = await this.db.q<{ variantId: string; qty: number; sku: string }>(
      `SELECT v.id AS "variantId", i.qty, v.sku FROM bundle_items i JOIN bundles bu ON bu.id = i.bundle_id
       JOIN product_variants v ON v.product_id = bu.product_id AND v.size_id = i.size_id AND v.colour_id IS NOT DISTINCT FROM bu.colour_id WHERE i.bundle_id = $1 ORDER BY v.id`, [bundleId]);
    if (!parts.length) throw new BadRequestException("This bundle has no pieces defined");
    const doc = await this.newDoc(kind, userId, kind === "make" ? b.godownId : null, kind === "make" ? null : b.godownId, b.note);
    const sign = kind === "make" ? -1 : 1;
    for (const p of parts) await this.move(doc, { variantId: p.variantId }, b.godownId, sign * p.qty * b.count, neg, null, p.sku);
    await this.move(doc, { bundleId }, b.godownId, -sign * b.count, kind === "make", null, "bundles");
    return this.doc(doc);
  }
}
