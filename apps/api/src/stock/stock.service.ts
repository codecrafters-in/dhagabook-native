import { BadRequestException, Inject, Injectable, NotFoundException } from "@nestjs/common";
import { z } from "zod";
import { roundQty, fmtQty } from "@dhagabook/shared";
import type { SetInfo, BundleInfo, CountDetail, CountLine, CountSummary, RollRow, StockDoc, StockDocItem, StockLevelPage, StockLevelRow, StockMoveRow, ProductMoveRow, StockOverview, StockOverviewRow, StockSummaryRow, StockVariantHit, TransferDetail, TransferRow } from "@dhagabook/shared";
import { Db } from "../db/db.service";
import { UNIT_SQL } from "../common/unit-sql";
import { AuditService } from "../audit/audit.service";
import { CONFIG, type AppConfig } from "../config";
import { processImage, signImage } from "../catalog/images";

type Kind = StockDoc["kind"];
const like = (q: string) => `%${q.replace(/[\\%_]/g, (c) => `\\${c}`)}%`;
const enc = (o: object) => Buffer.from(JSON.stringify(o)).toString("base64url");
function dec<T extends z.ZodType>(s: string, schema: T): z.output<T> {
  try { return schema.parse(JSON.parse(Buffer.from(s, "base64url").toString())); } catch { throw new BadRequestException("Bad cursor"); }
}

/** Products whose stock is shown and valued: in use (not in the Archive) and counted. */
export const COUNTED = "NOT p.archived AND p.track_stock";

@Injectable()
export class StockService {
  constructor(private readonly db: Db, private readonly audit: AuditService, @Inject(CONFIG) private readonly cfg: AppConfig) {}
  private url = (id: string, size: "large" | "thumb") => `/img/${id}/${size}?s=${signImage(this.cfg.jwtSecret, id)}`;

  async allowNegative(): Promise<boolean> { return (await this.db.one<{ v: boolean }>("SELECT allow_negative_stock AS v FROM team_company"))?.v ?? false; }
  async setAllowNegative(teamId: string, userId: string, v: boolean) {
    await this.audit.log(teamId, userId, "setting", "allow_negative_stock", "", String(v));
    await this.db.q(`INSERT INTO team_company (team_id, allow_negative_stock) VALUES ($1, $2) ON CONFLICT (team_id) DO UPDATE SET allow_negative_stock = $2, updated_at = now()`, [teamId, v]);
    return { allowNegative: v };
  }

  private async godown(id: string) {
    if (!(await this.db.one("SELECT 1 FROM godowns WHERE id = $1 AND NOT archived", [id]))) throw new BadRequestException("Unknown or archived godown");
  }

  private async newDoc(kind: Kind, userId: string, from: string | null, to: string | null, note: string, reason = ""): Promise<string> {
    const d = await this.db.one<{ id: string }>(
      "INSERT INTO stock_docs (team_id, kind, from_godown_id, to_godown_id, note, created_by, reason) VALUES (app_tid(), $1, $2, $3, $4, $5, $6) RETURNING id", [kind, from, to, note, userId, reason]);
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
         ON CONFLICT (team_id, ${col}, godown_id) DO UPDATE SET qty = ${table}.qty + EXCLUDED.qty RETURNING qty::float8 AS qty`, [id, godownId, delta]);
    } catch (e) { if ((e as { code?: string }).code === "23503") throw new BadRequestException("Unknown item or godown"); throw e; }
    delta = roundQty(delta);
    const after = roundQty(r!.qty);
    if (after < 0 && !allowNeg) throw new BadRequestException(`Not enough stock${label ? ` of ${label}` : ""}: ${fmtQty(after - delta)} available, ${fmtQty(-delta)} needed. Add the stock first, or allow selling below zero in Settings, Units.`);
    await this.db.q(`INSERT INTO stock_moves (team_id, doc_id, variant_id, bundle_id, godown_id, qty, expected) VALUES (app_tid(), $1, $2, $3, $4, $5, $6)`,
      [doc, item.variantId ?? null, item.bundleId ?? null, godownId, delta, expected]);
    return roundQty(after - delta);
  }

  private async labels(ids: string[]): Promise<Map<string, string>> {
    // People read "Denim, Black 40", not a SKU code.
    const rows = await this.db.q<{ id: string; label: string }>(
      `SELECT v.id, p.name || ', ' || concat_ws(' ', c.name, s.name) AS label FROM product_variants v JOIN products p ON p.id = v.product_id LEFT JOIN colours c ON c.id = v.colour_id LEFT JOIN sizes s ON s.id = v.size_id WHERE v.id = ANY($1::uuid[])`, [ids]);
    return new Map(rows.map((r) => [r.id, r.label]));
  }

  /** Products sold without counting stock: nothing of theirs is counted, moved or ever short. */
  private async uncounted(ids: string[]): Promise<Set<string>> {
    return new Set((await this.db.q<{ id: string }>("SELECT v.id FROM product_variants v JOIN products p ON p.id = v.product_id WHERE v.id = ANY($1::uuid[]) AND NOT p.track_stock", [ids])).map((r) => r.id));
  }
  private async mustCount(ids: string[]) {
    const [id] = await this.uncounted(ids);
    if (id) throw new BadRequestException(`Stock is not counted for ${(await this.labels([id])).get(id)}. Turn on "Track stock" in the product first.`);
  }

  /** Same variant twice in a document is merged; lines are applied in id order so two documents cannot deadlock each other. */
  private merge<T extends { variantId: string }>(lines: T[], add: (a: T, b: T) => T): T[] {
    const m = new Map<string, T>();
    for (const l of lines) m.set(l.variantId, m.has(l.variantId) ? add(m.get(l.variantId)!, l) : l);
    return [...m.values()].sort((a, b) => a.variantId.localeCompare(b.variantId));
  }

  async adjust(userId: string, b: { godownId: string; note: string; reason?: string; lines: { variantId: string; qty: number }[] }) {
    await this.godown(b.godownId);
    const neg = await this.allowNegative();
    const lines = this.merge(b.lines, (x, y) => ({ ...x, qty: roundQty(x.qty + y.qty) })).filter((l) => l.qty !== 0);
    if (!lines.length) throw new BadRequestException("Nothing to adjust");
    await this.mustCount(lines.map((l) => l.variantId));
    const doc = await this.newDoc("adjust", userId, null, b.godownId, b.note, b.reason ?? "");
    const lab = await this.labels(lines.map((l) => l.variantId));
    for (const l of lines) await this.move(doc, { variantId: l.variantId }, b.godownId, l.qty, neg, null, lab.get(l.variantId));
    return this.doc(doc);
  }

  async transfer(userId: string, b: { fromGodownId: string; toGodownId: string; note: string; inTransit?: boolean; lines: { variantId: string; qty: number }[] }) {
    await this.godown(b.fromGodownId); await this.godown(b.toGodownId);
    const neg = await this.allowNegative();
    const lines = this.merge(b.lines, (x, y) => ({ ...x, qty: roundQty(x.qty + y.qty) }));
    await this.mustCount(lines.map((l) => l.variantId));
    const doc = await this.newDoc("transfer", userId, b.fromGodownId, b.toGodownId, b.note);
    const lab = await this.labels(lines.map((l) => l.variantId));
    // Rows are locked in one global order (godown, then variant) so two opposite transfers cannot wait on each other.
    const ops = lines.flatMap((l) => [{ g: b.fromGodownId, v: l.variantId, d: -l.qty }, ...(b.inTransit ? [] : [{ g: b.toGodownId, v: l.variantId, d: l.qty }])]).sort((x, y) => x.g.localeCompare(y.g) || x.v.localeCompare(y.v));
    for (const op of ops) await this.move(doc, { variantId: op.v }, op.g, op.d, op.d > 0 || neg, null, lab.get(op.v));
    const number = await this.nextNumber("stock_transfers", "TR", "trn");
    await this.db.q("INSERT INTO stock_transfers (team_id, number, doc_id, status) VALUES (app_tid(), $1, $2, $3)", [number, doc, b.inTransit ? "transit" : "received"]);
    return this.doc(doc);
  }

  /** A count posts the difference between what was counted and what the books said at that moment. */
  async count(userId: string, b: { godownId: string; note: string; lines: { variantId: string; counted: number }[] }) {
    await this.godown(b.godownId);
    const lines = this.merge(b.lines, (_x, y) => y);
    const doc = await this.newDoc("count", userId, null, b.godownId, b.note);
    for (const l of lines) {
      let r: { qty: number } | undefined;
      try { r = await this.db.one<{ qty: number }>(`INSERT INTO stock_levels (team_id, variant_id, godown_id, qty) VALUES (app_tid(), $1, $2, 0) ON CONFLICT (team_id, variant_id, godown_id) DO UPDATE SET qty = stock_levels.qty RETURNING qty::float8 AS qty`, [l.variantId, b.godownId]); }
      catch (e) { if ((e as { code?: string }).code === "23503") throw new BadRequestException("Unknown item"); throw e; }
      await this.move(doc, { variantId: l.variantId }, b.godownId, roundQty(l.counted - r!.qty), true, r!.qty);
    }
    return this.doc(doc);
  }

  /** Used by sales and purchase: pieces out (sale, purchase_return) or in (return, purchase), as one stock document. Same locking order as everything else.
   *  `undo`: these goods were moved by an earlier document and go back, also when the product is no longer counted. */
  async postSale(kind: "sale" | "return" | "purchase" | "purchase_return", userId: string, godownId: string, lines: { variantId: string; qty: number }[], note: string, undo = false): Promise<string | null> {
    await this.godown(godownId);
    const neg = await this.allowNegative();
    const out = kind === "sale" || kind === "purchase_return";
    // Service and charge items (freight, packing) have no stock: they are billed but never moved.
    const services = new Set((await this.db.q<{ id: string }>("SELECT v.id FROM product_variants v JOIN products p ON p.id = v.product_id WHERE v.id = ANY($1::uuid[]) AND p.is_service", [lines.map((l) => l.variantId)])).map((r) => r.id));
    const free = await this.uncounted(lines.map((l) => l.variantId));
    const merged = this.merge(lines.filter((l) => !services.has(l.variantId) && (undo || !free.has(l.variantId))), (a, b) => ({ ...a, qty: roundQty(a.qty + b.qty) }));
    if (!merged.length) return null; // a bill of services only has no stock document
    const doc = await this.newDoc(kind, userId, out ? godownId : null, out ? null : godownId, note);
    const lab = await this.labels(merged.map((l) => l.variantId));
    for (const l of merged) await this.move(doc, { variantId: l.variantId }, godownId, out ? -l.qty : l.qty, !out || neg || free.has(l.variantId), null, lab.get(l.variantId));
    return doc;
  }

  /** Production and job work: signed lines (minus = out of the godown) as one document. Short stock is refused unless the team allows negative stock. */
  async postMoves(kind: "production" | "job_work", userId: string, godownId: string, lines: { variantId: string; qty: number }[], note: string): Promise<string> {
    await this.godown(godownId);
    const neg = await this.allowNegative();
    const merged = this.merge(lines, (a, b) => ({ ...a, qty: roundQty(a.qty + b.qty) })).filter((l) => l.qty !== 0);
    if (!merged.length) throw new BadRequestException("No stock to move");
    const doc = await this.newDoc(kind, userId, null, godownId, note), free = await this.uncounted(merged.map((l) => l.variantId));
    const lab = await this.labels(merged.map((l) => l.variantId));
    for (const l of merged) await this.move(doc, { variantId: l.variantId }, godownId, l.qty, l.qty > 0 || neg || free.has(l.variantId), null, lab.get(l.variantId));
    return doc;
  }
  /** Undo a document with a new one of the opposite moves (the ledger itself is never edited). Refused when the goods are no longer there. */
  async reverseDoc(docId: string, userId: string, note: string): Promise<string> {
    const d = await this.db.one<{ kind: Kind }>("SELECT kind FROM stock_docs WHERE id = $1", [docId]);
    if (!d) throw new NotFoundException();
    const moves = await this.db.q<{ variant_id: string; godown_id: string; qty: number }>("SELECT variant_id, godown_id, qty::float8 AS qty FROM stock_moves WHERE doc_id = $1 AND variant_id IS NOT NULL", [docId]);
    const neg = await this.allowNegative();
    const doc = await this.newDoc(d.kind, userId, null, moves[0]?.godown_id ?? null, note);
    const lab = await this.labels(moves.map((m) => m.variant_id)), free = await this.uncounted(moves.map((m) => m.variant_id));
    for (const m of [...moves].sort((a, b) => a.godown_id.localeCompare(b.godown_id) || a.variant_id.localeCompare(b.variant_id))) await this.move(doc, { variantId: m.variant_id }, m.godown_id, -m.qty, -m.qty > 0 || neg || free.has(m.variant_id), null, lab.get(m.variant_id));
    return doc;
  }

  async doc(id: string): Promise<StockDoc> {
    const d = await this.db.one<Omit<StockDoc, "moves">>(
      `SELECT id, kind, from_godown_id AS "fromGodownId", to_godown_id AS "toGodownId", note, to_char(created_at AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS"Z"') AS "createdAt" FROM stock_docs WHERE id = $1`, [id]);
    if (!d) throw new NotFoundException();
    const moves = await this.db.q<StockMoveRow>(
      `SELECT m.id, m.doc_id AS "docId", $2::text AS kind, m.variant_id AS "variantId", m.bundle_id AS "bundleId", m.godown_id AS "godownId", m.qty::float8 AS qty, m.expected::float8 AS expected,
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
    const where = [COUNTED]; const args: unknown[] = [];
    const arg = (v: unknown) => { args.push(v); return `$${args.length}`; };
    if (f.godownId) where.push(`l.godown_id = ${arg(f.godownId)}`);
    if (f.q) { const n = arg(like(f.q)); where.push(`(v.sku ILIKE ${n} OR p.name ILIKE ${n} OR p.design_no ILIKE ${n})`); }
    if (f.cursor) { const c = dec(f.cursor, z.object({ s: z.string(), v: z.string().uuid(), g: z.string().uuid() })); where.push(`(v.sku, l.variant_id, l.godown_id) > (${arg(c.s)}, ${arg(c.v)}::uuid, ${arg(c.g)}::uuid)`); }
    const rows = await this.db.q<StockLevelRow>(
      `SELECT l.variant_id AS "variantId", l.godown_id AS "godownId", l.qty::float8 AS qty, v.sku, p.design_no AS "designNo", p.name, s.name AS size, c.name AS colour
       FROM stock_levels l JOIN product_variants v ON v.id = l.variant_id JOIN products p ON p.id = v.product_id JOIN sizes s ON s.id = v.size_id LEFT JOIN colours c ON c.id = v.colour_id
       WHERE ${where.join(" AND ")} ORDER BY v.sku, l.variant_id, l.godown_id LIMIT ${f.limit + 1}`, args);
    const page = rows.slice(0, f.limit), last = page[page.length - 1];
    return { items: page, nextCursor: rows.length > f.limit && last ? enc({ s: last.sku, v: last.variantId, g: last.godownId }) : null };
  }

  summary(): Promise<StockSummaryRow[]> {
    return this.db.q<StockSummaryRow>(
      `SELECT g.id AS "godownId", g.name AS godown, coalesce(sum(l.qty), 0)::float8 AS pieces, count(l.variant_id) FILTER (WHERE l.qty <> 0)::int AS variants,
              coalesce((SELECT sum(bl.qty) FROM bundle_levels bl WHERE bl.godown_id = g.id), 0)::float8 AS bundles
       FROM godowns g LEFT JOIN (SELECT l.* FROM stock_levels l JOIN product_variants v ON v.id = l.variant_id JOIN products p ON p.id = v.product_id WHERE ${COUNTED}) l ON l.godown_id = g.id WHERE NOT g.archived GROUP BY g.id, g.name, g.sort ORDER BY g.sort, g.name`);
  }

  async ledger(variantId: string): Promise<StockMoveRow[]> {
    return this.db.q<StockMoveRow>(
      `SELECT m.id, m.doc_id AS "docId", d.kind, m.variant_id AS "variantId", NULL::uuid AS "bundleId", m.godown_id AS "godownId", m.qty::float8 AS qty, m.expected::float8 AS expected,
              to_char(m.created_at AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS"Z"') AS "createdAt", v.sku AS label, d.note,
              (SELECT sd.number FROM sales_docs sd WHERE sd.stock_doc_id = d.id ORDER BY sd.created_at LIMIT 1) AS "docNo", (SELECT sd.id FROM sales_docs sd WHERE sd.stock_doc_id = d.id ORDER BY sd.created_at LIMIT 1) AS "docId2", (SELECT sd.kind FROM sales_docs sd WHERE sd.stock_doc_id = d.id ORDER BY sd.created_at LIMIT 1) AS "docKind"
       FROM stock_moves m JOIN stock_docs d ON d.id = m.doc_id JOIN product_variants v ON v.id = m.variant_id WHERE m.variant_id = $1 ORDER BY m.created_at DESC, m.id DESC LIMIT 200`, [variantId])
      .then(async (rows) => {
        // Running balance across all godowns: what was left in total right after each movement.
        const total = (await this.db.one<{ n: number }>("SELECT coalesce(sum(qty), 0)::float8 AS n FROM stock_moves WHERE variant_id = $1", [variantId]))?.n ?? 0;
        let bal = total;
        return rows.map((r) => { const out = { ...r, balance: Math.round(bal * 1000) / 1000 }; bal -= r.qty; return out; });
      });
  }

  /** Every movement of a product, all its colours and sizes together, newest first: running balance per item (in the chosen godown, or all godowns), the document number with its page, and who did it. */
  async productMoves(productId: string, godownId?: string): Promise<ProductMoveRow[]> {
    const rows = await this.db.q<{ id: string; at: string; item: string; godown: string; kind: string; qty: number; balance: number; docNo: string | null; sdId: string | null; sdKind: string | null; trId: string | null; trNo: string | null; by: string | null; note: string }>(
      `WITH m AS (
         SELECT m.id, m.doc_id, m.variant_id, m.godown_id, m.qty, m.created_at,
                sum(m.qty) OVER (PARTITION BY m.variant_id, CASE WHEN $2::uuid IS NULL THEN NULL ELSE m.godown_id END ORDER BY m.created_at, m.id) AS bal
           FROM stock_moves m JOIN product_variants v ON v.id = m.variant_id WHERE v.product_id = $1)
       SELECT m.id, to_char(m.created_at AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS"Z"') AS at, concat_ws(' ', nullif(c.name, ''), s.name) AS item, g.name AS godown, d.kind, m.qty::float8 AS qty, m.bal::float8 AS balance,
              coalesce(sd.number, t.number) AS "docNo", sd.id AS "sdId", sd.kind AS "sdKind", t.id AS "trId", t.number AS "trNo", u.name AS by, d.note
         FROM m JOIN stock_docs d ON d.id = m.doc_id JOIN product_variants v ON v.id = m.variant_id JOIN sizes s ON s.id = v.size_id LEFT JOIN colours c ON c.id = v.colour_id JOIN godowns g ON g.id = m.godown_id
         LEFT JOIN LATERAL (SELECT x.id, x.number, x.kind FROM sales_docs x WHERE x.stock_doc_id = d.id ORDER BY x.created_at LIMIT 1) sd ON true
         LEFT JOIN stock_transfers t ON t.doc_id = d.id LEFT JOIN users u ON u.id = d.created_by
        WHERE ($2::uuid IS NULL OR m.godown_id = $2) ORDER BY m.created_at DESC, m.id DESC LIMIT 500`, [productId, godownId ?? null]);
    const route = (k: string) => (k === "bill" ? "vendor-bills" : k === "credit_note" ? "credit-notes" : k === "debit_note" ? "debit-notes" : "invoices");
    return rows.map((r) => ({ id: r.id, at: r.at, item: r.item, godown: r.godown, kind: r.kind, qty: r.qty, balance: Math.round(r.balance * 1000) / 1000, docNo: r.docNo, docHref: r.sdId ? `/app/${route(r.sdKind ?? "invoice")}/${r.sdId}` : r.trId ? "/app/transfers" : null, by: r.by ?? "", note: r.note }));
  }

  /** TR-0044 style running number per team. Serialised by an advisory lock so two requests cannot take the same one. */
  private async nextNumber(table: "stock_transfers" | "stock_counts", prefix: string, lock: string): Promise<string> {
    await this.db.q("SELECT pg_advisory_xact_lock(hashtext(app_tid()::text || $1))", [`:${lock}`]);
    const r = await this.db.one<{ n: number }>(`SELECT coalesce(max(substring(number from '[0-9]+$')::int), 0) + 1 AS n FROM ${table}`);
    return `${prefix}-${String(r!.n).padStart(4, "0")}`;
  }

  // ---- stock screen ----
  private overviewSql = `
    SELECT v.id AS "variantId", p.id AS "productId", p.design_no AS "designNo", p.name, p.category_id AS "categoryId", s.name AS size, c.name AS colour, c.hex AS "colourHex",
           coalesce(q.qty, 0)::float8 AS "onHand", coalesce(pr.promised, 0)::float8 AS promised, coalesce(nullif(a.below, 0), p.alert_below, 0)::float8 AS "alertBelow", p.cost::float8 AS cost, coalesce(${UNIT_SQL}, '') AS unit,
           (coalesce(q.qty, 0) > 0 AND fm.first_move < now() - interval '90 days' AND NOT EXISTS (SELECT 1 FROM stock_moves m JOIN stock_docs d ON d.id = m.doc_id WHERE m.variant_id = v.id AND d.kind = 'sale' AND m.created_at > now() - interval '90 days')) AS slow
    FROM product_variants v JOIN products p ON p.id = v.product_id LEFT JOIN units u ON u.id = p.unit_id JOIN sizes s ON s.id = v.size_id LEFT JOIN colours c ON c.id = v.colour_id
    LEFT JOIN stock_alerts a ON a.variant_id = v.id
    LEFT JOIN LATERAL (SELECT sum(l.qty) AS qty FROM stock_levels l WHERE l.variant_id = v.id AND ($1::uuid IS NULL OR l.godown_id = $1)) q ON true
    LEFT JOIN LATERAL (SELECT sum(sl.qty) AS promised FROM sales_lines sl JOIN sales_docs d ON d.id = sl.doc_id WHERE sl.variant_id = v.id AND d.kind = 'order' AND d.status = 'confirmed' AND ($1::uuid IS NULL OR d.godown_id IS NULL OR d.godown_id = $1)) pr ON true
    LEFT JOIN LATERAL (SELECT min(m.created_at) AS first_move FROM stock_moves m WHERE m.variant_id = v.id) fm ON true
    WHERE NOT v.archived AND ${COUNTED} AND (q.qty IS NOT NULL OR a.below IS NOT NULL OR p.alert_below > 0)`;

  async overview(f: { godownId?: string; q?: string; categoryId?: string; below?: boolean; slow?: boolean; offset: number; limit: number }): Promise<StockOverview> {
    const g = f.godownId ?? null;
    const all = await this.db.q<StockOverviewRow & { cost: number; slow: boolean }>(`${this.overviewSql} ORDER BY p.name, c.name NULLS LAST, s.sort`, [g]);
    // Metres promised on confirmed sales orders and not invoiced yet count as promised too, so two orders cannot both be promised the last roll.
    const orders = await this.db.q<{ v: string; q: number }>(`SELECT l.variant_id AS v, sum(l.qty - coalesce((SELECT sum(il.qty) FROM sales_lines il JOIN sales_docs i ON i.id = il.doc_id WHERE i.parent_id = o.id AND i.kind = 'invoice' AND i.status <> 'cancelled' AND il.variant_id = l.variant_id), 0))::float8 AS q
      FROM sales_lines l JOIN sales_docs o ON o.id = l.doc_id WHERE o.kind = 'order' AND o.status = 'confirmed' GROUP BY l.variant_id`);
    const onOrders = new Map(orders.map((o) => [o.v, Math.max(0, o.q)]));
    for (const r of all) r.promised = Math.round((r.promised + (onOrders.get(r.variantId) ?? 0)) * 1000) / 1000;
    const q = f.q?.trim().toLowerCase();
    const rows = all.filter((r) => (!q || `${r.designNo} ${r.name} ${r.colour ?? ""} ${r.size}`.toLowerCase().includes(q)) && (!f.categoryId || r.categoryId === f.categoryId));
    const low = (r: { onHand: number; alertBelow: number }) => r.alertBelow > 0 && r.onHand < r.alertBelow;
    const kpiRows = all;
    const designs = (xs: typeof all) => new Set(xs.map((r) => r.productId)).size;
    // Goods still on the truck have left the source godown but are not at the destination yet: shown separately so the stock does not just seem to vanish.
    const inTransit = await this.db.q<{ unit: string; qty: number }>(`SELECT coalesce(${UNIT_SQL}, '') AS unit, sum(-m.qty)::float8 AS qty FROM stock_transfers t JOIN stock_moves m ON m.doc_id = t.doc_id AND m.qty < 0 JOIN product_variants v ON v.id = m.variant_id JOIN products p ON p.id = v.product_id LEFT JOIN units u ON u.id = p.unit_id WHERE t.status = 'transit' GROUP BY 1 HAVING sum(-m.qty) <> 0`);
    const kpis = {
      inTransit,
      stockValue: Math.round(kpiRows.reduce((a, r) => a + Math.max(0, r.onHand) * r.cost, 0) * 100) / 100,
      totalOnHand: kpiRows.reduce((a, r) => a + r.onHand, 0), totals: [...kpiRows.reduce((m, r) => m.set(r.unit, (m.get(r.unit) ?? 0) + r.onHand), new Map<string, number>())].map(([unit, qty]) => ({ unit, qty })).filter((t) => t.qty !== 0), designs: designs(kpiRows.filter((r) => r.onHand > 0)),
      belowAlert: designs(kpiRows.filter(low)), slowMoving: designs(kpiRows.filter((r) => r.slow)),
    };
    const shown = rows.filter((r) => (!f.below || low(r)) && (!f.slow || r.slow));
    const page = shown.slice(f.offset, f.offset + f.limit);
    // With "All godowns" the phone card shows where the stock sits: one small query for the rows on this page.
    const split = new Map<string, { godown: string; qty: number }[]>();
    if (!g && page.length) {
      const lv = await this.db.q<{ v: string; godown: string; qty: number }>(`SELECT l.variant_id AS v, g.name AS godown, l.qty::float8 AS qty FROM stock_levels l JOIN godowns g ON g.id = l.godown_id WHERE l.variant_id = ANY($1::uuid[]) AND l.qty <> 0 ORDER BY g.sort, g.name`, [page.map((r) => r.variantId)]);
      for (const x of lv) split.set(x.v, [...(split.get(x.v) ?? []), { godown: x.godown, qty: x.qty }]);
    }
    return { kpis, items: page.map(({ cost: _c, slow: _s, ...r }) => ({ ...r, free: r.onHand - r.promised, low: low(r), ...(split.has(r.variantId) ? { byGodown: split.get(r.variantId) } : {}) })), nextOffset: f.offset + f.limit < shown.length ? f.offset + f.limit : null, found: shown.length };
  }

  async setAlert(variantId: string, below: number) {
    try { await this.db.q(`INSERT INTO stock_alerts (team_id, variant_id, below) VALUES (app_tid(), $1, $2) ON CONFLICT (team_id, variant_id) DO UPDATE SET below = $2`, [variantId, below]); }
    catch (e) { if ((e as { code?: string }).code === "23503") throw new NotFoundException(); throw e; }
    return { variantId, below };
  }

  /** Variants to pick from in a form, with the quantity in one godown (or all of them). */
  variants(q: string, godownId?: string, variantId?: string): Promise<StockVariantHit[]> {
    return this.db.q<StockVariantHit>(
      `SELECT v.id AS "variantId", v.sku, p.name || coalesce(', ' || c.name, '') || ' ' || s.name AS label,
              coalesce((SELECT sum(l.qty) FROM stock_levels l WHERE l.variant_id = v.id AND ($2::uuid IS NULL OR l.godown_id = $2)), 0)::float8 AS qty, coalesce(${UNIT_SQL}, '') AS unit
       FROM product_variants v JOIN products p ON p.id = v.product_id LEFT JOIN units u ON u.id = p.unit_id JOIN sizes s ON s.id = v.size_id LEFT JOIN colours c ON c.id = v.colour_id
       WHERE NOT v.archived AND ${COUNTED} AND ($4::uuid IS NULL OR v.id = $4) AND ($1 = '' OR v.sku ILIKE $3 OR p.name ILIKE $3 OR p.design_no ILIKE $3 OR v.ean13 = $1) ORDER BY p.name, c.name NULLS LAST, s.sort LIMIT 100`, [q.trim(), godownId ?? null, like(q.trim()), variantId ?? null]);
  }

  // ---- transfers ----
  async transfers(f: { status?: string; from?: string; to?: string; fromDate?: string; toDate?: string; q?: string; docId?: string }): Promise<TransferRow[]> {
    const where = ["d.kind = 'transfer'", "d.from_godown_id IS NOT NULL"]; const args: unknown[] = [];
    const arg = (v: unknown) => { args.push(v); return `$${args.length}`; };
    if (f.docId) where.push(`d.id = ${arg(f.docId)}::uuid`);
    if (f.status) where.push(`coalesce(t.status, 'received') = ${arg(f.status)}`);
    if (f.from) where.push(`d.from_godown_id = ${arg(f.from)}::uuid`);
    if (f.to) where.push(`d.to_godown_id = ${arg(f.to)}::uuid`);
    if (f.fromDate) where.push(`(d.created_at AT TIME ZONE 'Asia/Kolkata')::date >= ${arg(f.fromDate)}::date`);
    if (f.toDate) where.push(`(d.created_at AT TIME ZONE 'Asia/Kolkata')::date <= ${arg(f.toDate)}::date`);
    if (f.q) where.push(`coalesce(t.number, '') ILIKE ${arg(like(f.q))}`);
    return this.db.q<TransferRow>(
      `SELECT d.id AS id, d.id AS "docId", coalesce(t.number, 'T-' || upper(left(d.id::text, 6))) AS number, to_char(d.created_at AT TIME ZONE 'Asia/Kolkata', 'YYYY-MM-DD') AS date,
              d.from_godown_id AS "fromGodownId", fg.name AS "from", d.to_godown_id AS "toGodownId", tg.name AS "to",
              (SELECT count(DISTINCT m.variant_id) FROM stock_moves m WHERE m.doc_id = d.id AND m.qty < 0)::int AS items,
              (SELECT coalesce(sum(-m.qty), 0) FROM stock_moves m WHERE m.doc_id = d.id AND m.qty < 0)::float8 AS qty, coalesce(t.status, 'received') AS status
       FROM stock_docs d LEFT JOIN stock_transfers t ON t.doc_id = d.id JOIN godowns fg ON fg.id = d.from_godown_id JOIN godowns tg ON tg.id = d.to_godown_id
       WHERE ${where.join(" AND ")} ORDER BY d.created_at DESC, d.id DESC LIMIT 300`, args);
  }

  /** Per line of a transfer: sent, received so far and still to come. Lines are the ones that left the source. */
  private async transferLines(docId: string): Promise<{ variantId: string; label: string; sent: number; received: number; due: number }[]> {
    const sent = await this.db.q<{ variantId: string; sent: number }>('SELECT variant_id AS "variantId", (-qty)::float8 AS sent FROM stock_moves WHERE doc_id = $1 AND qty < 0 ORDER BY variant_id', [docId]);
    const got = await this.db.q<{ variantId: string; qty: number }>('SELECT variant_id AS "variantId", coalesce(sum(qty), 0)::float8 AS qty FROM stock_transfer_receipts WHERE transfer_doc_id = $1 GROUP BY variant_id', [docId]);
    const lab = await this.labels(sent.map((l) => l.variantId));
    return sent.map((l) => {
      const received = roundQty(got.find((g) => g.variantId === l.variantId)?.qty ?? 0);
      return { variantId: l.variantId, label: lab.get(l.variantId) ?? "", sent: l.sent, received, due: roundQty(Math.max(0, l.sent - received)) };
    });
  }

  /** One transfer with its lines (for the detail page). */
  async transferDetail(docId: string): Promise<TransferDetail> {
    const row = (await this.transfers({ docId }))[0];
    if (!row) throw new NotFoundException();
    return { ...row, lines: await this.transferLines(docId) };
  }

  /**
   * Stock arrives at the destination. With no `lines` everything still due arrives; with `lines` only those counts do, so a
   * transfer can come in parts. Each part is its own document and a receipt row per line; the transfer is received when nothing is due.
   */
  async receiveTransfer(userId: string, docId: string, lines?: { variantId: string; qty: number }[]) {
    const t = await this.db.one<{ id: string; status: string; to: string }>(
      'SELECT t.id, t.status, d.to_godown_id AS "to" FROM stock_transfers t JOIN stock_docs d ON d.id = t.doc_id WHERE t.doc_id = $1 FOR UPDATE OF t', [docId]);
    if (!t) throw new NotFoundException();
    if (t.status === "cancelled") throw new BadRequestException("This transfer was cancelled");
    if (t.status !== "transit") throw new BadRequestException("This transfer was already received");
    const due = await this.transferLines(docId);
    const pick = lines === undefined
      ? due.filter((l) => l.due > 0).map((l) => ({ variantId: l.variantId, qty: l.due }))
      : this.merge(lines, (x, y) => ({ ...x, qty: roundQty(x.qty + y.qty) })).filter((l) => l.qty > 0).map((l) => {
          const row = due.find((d) => d.variantId === l.variantId);
          if (!row) throw new BadRequestException("That product is not on this transfer");
          if (l.qty > row.due) throw new BadRequestException(`Only ${row.due} of ${row.label} is still to come`);
          return l;
        });
    if (pick.length === 0) throw new BadRequestException("Enter the quantity received");
    const doc = await this.newDoc("transfer", userId, null, t.to, "Received");
    for (const l of pick) {
      await this.move(doc, { variantId: l.variantId }, t.to, l.qty, true);
      await this.db.q("INSERT INTO stock_transfer_receipts (team_id, transfer_doc_id, receive_doc_id, variant_id, qty, created_by) VALUES (app_tid(), $1, $2, $3, $4, $5)", [docId, doc, l.variantId, l.qty, userId]);
    }
    const left = (await this.transferLines(docId)).reduce((a, l) => a + l.due, 0);
    if (left <= 0) await this.db.q("UPDATE stock_transfers SET status = 'received', receive_doc_id = $2, received_at = now() WHERE id = $1", [t.id, doc]);
    return this.transferDetail(docId);
  }

  /** A transfer still on the way is called off: what has not arrived yet goes back to the sending godown. What already arrived stays. */
  async cancelTransfer(userId: string, docId: string) {
    const t = await this.db.one<{ id: string; status: string; from: string }>(
      'SELECT t.id, t.status, d.from_godown_id AS "from" FROM stock_transfers t JOIN stock_docs d ON d.id = t.doc_id WHERE t.doc_id = $1 FOR UPDATE OF t', [docId]);
    if (!t) throw new NotFoundException();
    if (t.status === "cancelled") throw new BadRequestException("This transfer is already cancelled");
    if (t.status !== "transit") throw new BadRequestException("This stock has already arrived. Use Reverse to send it back.");
    const back = (await this.transferLines(docId)).filter((l) => l.due > 0);
    const doc = await this.newDoc("transfer", userId, null, t.from, "Transfer cancelled");
    for (const l of back) await this.move(doc, { variantId: l.variantId }, t.from, l.due, true);
    await this.db.q("UPDATE stock_transfers SET status = 'cancelled', receive_doc_id = $2 WHERE id = $1", [t.id, doc]);
    return this.transferDetail(docId);
  }

  /** A transfer that already arrived is sent back: a new transfer in the opposite direction with the same items. */
  async reverseTransfer(userId: string, docId: string) {
    const t = await this.db.one<{ status: string; from: string; to: string; number: string | null }>(
      "SELECT t.status, d.from_godown_id AS \"from\", d.to_godown_id AS \"to\", t.number FROM stock_transfers t JOIN stock_docs d ON d.id = t.doc_id WHERE t.doc_id = $1 FOR UPDATE OF t", [docId]);
    if (!t) throw new NotFoundException();
    if (t.status !== "received") throw new BadRequestException("Only a transfer that has arrived can be reversed");
    const lines = await this.db.q<{ variantId: string; qty: number }>("SELECT variant_id AS \"variantId\", -qty::float8 AS qty FROM stock_moves WHERE doc_id = $1 AND qty < 0 ORDER BY variant_id", [docId]);
    const doc = await this.transfer(userId, { fromGodownId: t.to, toGodownId: t.from, note: `Reversal of ${t.number ?? "transfer"}`, lines });
    return doc;
  }

  // ---- rolls ----
  rolls(f: { kind?: string; godownId?: string; productId?: string; free?: boolean; q?: string }): Promise<RollRow[]> {
    const where = ["TRUE"]; const args: unknown[] = [];
    const arg = (v: unknown) => { args.push(v); return `$${args.length}`; };
    if (f.kind) where.push(`r.kind = ${arg(f.kind)}`);
    if (f.godownId) where.push(`r.godown_id = ${arg(f.godownId)}::uuid`);
    if (f.productId) where.push(`v.product_id = ${arg(f.productId)}::uuid`);
    if (f.free) where.push(`r.status = 'free'`);
    if (f.q) { const n = arg(like(f.q)); where.push(`(r.number ILIKE ${n} OR p.name ILIKE ${n} OR p.design_no ILIKE ${n})`); }
    return this.db.q<RollRow>(
      `SELECT r.id, r.number, r.kind, r.variant_id AS "variantId", p.id AS "productId", p.design_no AS "designNo", p.name, c.name AS colour, s.name AS size, r.length::float8 AS length,
              r.godown_id AS "godownId", g.name AS godown, r.status, r.promised_to AS "promisedTo"
       FROM rolls r JOIN product_variants v ON v.id = r.variant_id JOIN products p ON p.id = v.product_id JOIN sizes s ON s.id = v.size_id LEFT JOIN colours c ON c.id = v.colour_id JOIN godowns g ON g.id = r.godown_id
       WHERE ${where.join(" AND ")} ORDER BY r.created_at DESC, r.number LIMIT 500`, args);
  }

  async addRoll(userId: string, b: { variantId: string; godownId: string; length: number; kind: "roll" | "cut"; number?: string; addToStock: boolean }): Promise<RollRow> {
    await this.godown(b.godownId);
    const number = b.number ?? await this.nextRollNumber(b.kind);
    let id: string;
    try {
      id = (await this.db.one<{ id: string }>("INSERT INTO rolls (team_id, number, kind, variant_id, godown_id, length, created_by) VALUES (app_tid(), $1, $2, $3, $4, $5, $6) RETURNING id", [number, b.kind, b.variantId, b.godownId, roundQty(b.length), userId]))!.id;
    } catch (e) {
      const c = (e as { code?: string }).code;
      if (c === "23505") throw new BadRequestException("A roll with this number already exists");
      if (c === "23503") throw new BadRequestException("Unknown item or godown");
      throw e;
    }
    if (b.addToStock) await this.adjust(userId, { godownId: b.godownId, note: `${b.kind === "roll" ? "Roll" : "Cut piece"} ${number}`, reason: "Opening stock", lines: [{ variantId: b.variantId, qty: roundQty(b.length) }] });
    return (await this.rolls({})).find((r) => r.id === id)!;
  }
  private async nextRollNumber(kind: string): Promise<string> {
    const prefix = kind === "cut" ? "C" : "R";
    await this.db.q("SELECT pg_advisory_xact_lock(hashtext(app_tid()::text || ':roll'))");
    const r = await this.db.one<{ n: number }>(`SELECT coalesce(max(substring(number from '^${prefix}-([0-9]+)$')::int), 10000) + 1 AS n FROM rolls`);
    return `${prefix}-${r!.n}`;
  }
  async setRollStatus(id: string, status: string, promisedTo: string): Promise<RollRow> {
    const r = await this.db.q("UPDATE rolls SET status = $2, promised_to = $3 WHERE id = $1 RETURNING id", [id, status, status === "promised" ? promisedTo : ""]);
    if (!r.length) throw new NotFoundException();
    return (await this.rolls({})).find((x) => x.id === id)!;
  }

  // ---- count sessions ----
  private countSql = `SELECT c.id, c.number, c.godown_id AS "godownId", g.name AS godown, c.status, c.note, to_char(c.created_at AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS"Z"') AS "createdAt",
      (SELECT count(*) FROM stock_count_lines l WHERE l.count_id = c.id AND l.counted_qty IS NOT NULL)::int AS counted, (SELECT count(*) FROM stock_count_lines l WHERE l.count_id = c.id)::int AS total
    FROM stock_counts c JOIN godowns g ON g.id = c.godown_id`;
  counts(): Promise<CountSummary[]> { return this.db.q<CountSummary>(`${this.countSql} ORDER BY c.created_at DESC LIMIT 50`); }

  async startCount(userId: string, b: { godownId: string; note: string }): Promise<CountDetail> {
    await this.godown(b.godownId);
    if (await this.db.one("SELECT 1 FROM stock_counts WHERE godown_id = $1 AND status = 'open'", [b.godownId])) throw new BadRequestException("A count is already open for this godown");
    const number = await this.nextNumber("stock_counts", "SC", "cnt");
    const c = await this.db.one<{ id: string }>("INSERT INTO stock_counts (team_id, number, godown_id, note, created_by) VALUES (app_tid(), $1, $2, $3, $4) RETURNING id", [number, b.godownId, b.note, userId]);
    await this.db.q("INSERT INTO stock_count_lines (team_id, count_id, variant_id, system_qty) SELECT app_tid(), $1, l.variant_id, l.qty FROM stock_levels l WHERE l.godown_id = $2 AND l.qty <> 0", [c!.id, b.godownId]);
    return this.count_(c!.id);
  }

  async count_(id: string): Promise<CountDetail> {
    const c = await this.db.one<CountSummary>(`${this.countSql} WHERE c.id = $1`, [id]);
    if (!c) throw new NotFoundException();
    const lines = await this.db.q<CountLine>(
      `SELECT l.variant_id AS "variantId", v.sku, p.name, col.name AS colour, s.name AS size, coalesce(cat.name, 'No category') AS category,
              coalesce((SELECT array_agg(r.number ORDER BY r.number) FROM rolls r WHERE r.variant_id = l.variant_id AND r.godown_id = $2 AND r.status <> 'sold'), '{}') AS rolls, l.scanned_rolls AS scanned,
              CASE WHEN $3::text = 'open' THEN coalesce(lv.qty, 0) ELSE l.system_qty END::float8 AS system, l.counted_qty::float8 AS counted, coalesce(${UNIT_SQL}, '') AS unit
       FROM stock_count_lines l JOIN product_variants v ON v.id = l.variant_id JOIN products p ON p.id = v.product_id JOIN sizes s ON s.id = v.size_id
       LEFT JOIN stock_levels lv ON lv.variant_id = l.variant_id AND lv.godown_id = $2 LEFT JOIN units u ON u.id = p.unit_id
       LEFT JOIN colours col ON col.id = v.colour_id LEFT JOIN categories cat ON cat.id = p.category_id WHERE l.count_id = $1 ORDER BY cat.name NULLS LAST, p.name, col.name NULLS LAST, s.sort`, [id, c.godownId, c.status]);
    return { ...c, lines };
  }

  async countLine(id: string, variantId: string, counted: number | null): Promise<CountDetail> {
    const c = await this.db.one<{ status: string; godownId: string }>("SELECT status, godown_id AS \"godownId\" FROM stock_counts WHERE id = $1 FOR UPDATE", [id]);
    if (!c) throw new NotFoundException();
    if (c.status !== "open") throw new BadRequestException("This count is already posted");
    try {
      await this.db.q(`INSERT INTO stock_count_lines (team_id, count_id, variant_id, system_qty, counted_qty)
        VALUES (app_tid(), $1, $2, coalesce((SELECT qty FROM stock_levels WHERE variant_id = $2 AND godown_id = $3), 0), $4)
        ON CONFLICT (count_id, variant_id) DO UPDATE SET counted_qty = $4`, [id, variantId, c.godownId, counted]);
    } catch (e) { if ((e as { code?: string }).code === "23503") throw new BadRequestException("Unknown item"); throw e; }
    return this.count_(id);
  }

  /** Scan or type one code into an open count. A roll number counts that roll's whole length once; an item code counts one piece (items kept in rolls must be scanned roll by roll). */
  async scanCount(id: string, code: string): Promise<{ detail: CountDetail; message: string }> {
    const c = await this.db.one<{ status: string; godownId: string }>("SELECT status, godown_id AS \"godownId\" FROM stock_counts WHERE id = $1 FOR UPDATE", [id]);
    if (!c) throw new NotFoundException();
    if (c.status !== "open") throw new BadRequestException("This count is not open any more");
    const q = code.trim();
    if (!q) throw new BadRequestException("Scan or type a code");
    const roll = await this.db.one<{ id: string; number: string; variantId: string; length: number; godownId: string; status: string }>("SELECT id, number, variant_id AS \"variantId\", length::float8 AS length, godown_id AS \"godownId\", status FROM rolls WHERE lower(number) = lower($1)", [q]);
    if (roll) {
      if (roll.godownId !== c.godownId) throw new BadRequestException(`Roll ${roll.number} is recorded in another godown`);
      if (roll.status === "sold") throw new BadRequestException(`Roll ${roll.number} is already sold`);
      const line = await this.db.one<{ scanned: string[] }>("SELECT scanned_rolls AS scanned FROM stock_count_lines WHERE count_id = $1 AND variant_id = $2", [id, roll.variantId]);
      if (line?.scanned.some((n) => n.toLowerCase() === roll.number.toLowerCase())) throw new BadRequestException(`Roll ${roll.number} is already counted`);
      await this.db.q(`INSERT INTO stock_count_lines (team_id, count_id, variant_id, system_qty, counted_qty, scanned_rolls)
        VALUES (app_tid(), $1, $2, coalesce((SELECT qty FROM stock_levels WHERE variant_id = $2 AND godown_id = $3), 0), $4, ARRAY[$5]::text[])
        ON CONFLICT (count_id, variant_id) DO UPDATE SET counted_qty = coalesce(stock_count_lines.counted_qty, 0) + $4, scanned_rolls = stock_count_lines.scanned_rolls || ARRAY[$5]::text[]`, [id, roll.variantId, c.godownId, roll.length, roll.number]);
      return { detail: await this.count_(id), message: `Roll ${roll.number}: ${roll.length} counted` };
    }
    const v = await this.db.one<{ id: string; label: string }>(
      `SELECT v.id, p.name || coalesce(', ' || col.name, '') || ' ' || s.name AS label FROM product_variants v JOIN products p ON p.id = v.product_id JOIN sizes s ON s.id = v.size_id LEFT JOIN colours col ON col.id = v.colour_id
       WHERE NOT v.archived AND (lower(v.sku) = lower($1) OR v.ean13 = $1) LIMIT 1`, [q]);
    if (!v) throw new BadRequestException(`${q} is not a roll or item code`);
    if (await this.db.one("SELECT 1 FROM rolls WHERE variant_id = $1 AND godown_id = $2 AND status <> 'sold' LIMIT 1", [v.id, c.godownId])) throw new BadRequestException(`${v.label} is kept in rolls here. Scan each roll's number, or type the total metres in the Counted box.`);
    await this.db.q(`INSERT INTO stock_count_lines (team_id, count_id, variant_id, system_qty, counted_qty)
      VALUES (app_tid(), $1, $2, coalesce((SELECT qty FROM stock_levels WHERE variant_id = $2 AND godown_id = $3), 0), 1)
      ON CONFLICT (count_id, variant_id) DO UPDATE SET counted_qty = coalesce(stock_count_lines.counted_qty, 0) + 1`, [id, v.id, c.godownId]);
    return { detail: await this.count_(id), message: `${v.label}: 1 counted` };
  }

  /** Give up an open count without touching the stock. */
  async discardCount(id: string): Promise<CountDetail> {
    const c = await this.db.one<{ status: string }>("SELECT status FROM stock_counts WHERE id = $1 FOR UPDATE", [id]);
    if (!c) throw new NotFoundException();
    if (c.status !== "open") throw new BadRequestException("Only an open count can be discarded");
    await this.db.q("UPDATE stock_counts SET status = 'cancelled' WHERE id = $1", [id]);
    return this.count_(id);
  }

  /** Bring in items that gained stock since the count was started (new colours, receipts); lines already counted stay as they are. */
  async refreshCount(id: string): Promise<CountDetail> {
    const c = await this.db.one<{ status: string; godownId: string }>("SELECT status, godown_id AS \"godownId\" FROM stock_counts WHERE id = $1 FOR UPDATE", [id]);
    if (!c) throw new NotFoundException();
    if (c.status !== "open") throw new BadRequestException("This count is not open any more");
    await this.db.q("INSERT INTO stock_count_lines (team_id, count_id, variant_id, system_qty) SELECT app_tid(), $1, l.variant_id, l.qty FROM stock_levels l WHERE l.godown_id = $2 AND l.qty <> 0 ON CONFLICT (count_id, variant_id) DO NOTHING", [id, c.godownId]);
    return this.count_(id);
  }

  /** Posts only the lines whose count differs from the stock the books hold right now (sales since the count opened are already in it); an equal count posts nothing. */
  async postCount(userId: string, id: string): Promise<CountDetail> {
    const c = await this.db.one<{ status: string; godownId: string; note: string }>("SELECT status, godown_id AS \"godownId\", note FROM stock_counts WHERE id = $1 FOR UPDATE", [id]);
    if (!c) throw new NotFoundException();
    if (c.status !== "open") throw new BadRequestException("This count is already posted");
    await this.db.q("UPDATE stock_count_lines l SET system_qty = coalesce((SELECT qty FROM stock_levels s WHERE s.variant_id = l.variant_id AND s.godown_id = $2), 0) WHERE l.count_id = $1", [id, c.godownId]); // keep what the books said at posting
    const diff = await this.db.q<{ variantId: string; counted: number }>("SELECT variant_id AS \"variantId\", counted_qty::float8 AS counted FROM stock_count_lines WHERE count_id = $1 AND counted_qty IS NOT NULL AND counted_qty <> system_qty", [id]);
    let docId: string | null = null;
    if (diff.length) docId = (await this.count(userId, { godownId: c.godownId, note: c.note || "Stock count", lines: diff })).id;
    await this.db.q("UPDATE stock_counts SET status = 'posted', posted_at = now(), doc_id = $2 WHERE id = $1", [id, docId]);
    return this.count_(id);
  }

  // ---- bundles ----
  async bundles(): Promise<BundleInfo[]> {
    const rows = await this.db.q<Omit<BundleInfo, "imageUrl" | "thumbUrl" | "lqip"> & { imageId: string | null; lqip: string | null }>(
      `SELECT b.id, b.product_id AS "productId", p.design_no AS "designNo", b.colour_id AS "colourId", b.name, b.archived, b.set_id AS "setId", b.price::float AS price, b.extra,
         coalesce((SELECT json_agg(json_build_object('productId', coalesce(i.product_id, b.product_id), 'piece', pp.name, 'price', pp.mrp::float, 'sizeId', i.size_id, 'size', s.name, 'colourId', coalesce(i.colour_id, b.colour_id), 'colour', coalesce(ic.name, ''), 'qty', i.qty) ORDER BY s.sort, ic.name) FROM bundle_items i JOIN sizes s ON s.id = i.size_id JOIN products pp ON pp.id = coalesce(i.product_id, b.product_id) LEFT JOIN colours ic ON ic.id = coalesce(i.colour_id, b.colour_id) WHERE i.bundle_id = b.id), '[]') AS items,
         coalesce((SELECT json_agg(json_build_object('godownId', bl.godown_id, 'qty', bl.qty)) FROM bundle_levels bl WHERE bl.bundle_id = b.id AND bl.qty <> 0), '[]') AS "onHand",
         bi.id AS "imageId", bi.lqip
       FROM bundles b JOIN products p ON p.id = b.product_id LEFT JOIN bundle_images bi ON bi.team_id = b.team_id AND bi.bundle_id = b.id WHERE b.purged_at IS NULL ORDER BY b.name`);
    return rows.map(({ imageId, ...r }) => ({ ...r, imageUrl: imageId ? this.url(imageId, "large") : null, thumbUrl: imageId ? this.url(imageId, "thumb") : null }));
  }

  /** One photo per bundle: a new upload replaces the old one. */
  async setBundleImage(bundleId: string, raw: Buffer): Promise<{ imageUrl: string; thumbUrl: string; lqip: string }> {
    if (!Buffer.isBuffer(raw) || raw.length === 0) throw new BadRequestException("Send the image as the request body");
    if (!(await this.db.one("SELECT 1 FROM bundles WHERE id = $1", [bundleId]))) throw new NotFoundException("Bundle not found");
    const p = await processImage(raw);
    await this.db.q("DELETE FROM bundle_images WHERE bundle_id = $1", [bundleId]);
    const r = await this.db.one<{ id: string }>("INSERT INTO bundle_images (team_id, bundle_id, width, height, large, thumb, lqip) VALUES (app_tid(), $1, $2, $3, $4, $5, $6) RETURNING id", [bundleId, p.width, p.height, p.large, p.thumb, p.lqip]);
    return { imageUrl: this.url(r!.id, "large"), thumbUrl: this.url(r!.id, "thumb"), lqip: p.lqip };
  }

  async sets(): Promise<SetInfo[]> {
    return this.db.q<SetInfo>(
      `SELECT s.id, s.name, s.rule, s.qty_each AS "qtyEach", s.archived,
         (SELECT count(*)::int FROM bundles b WHERE b.set_id = s.id AND b.archived = s.archived) AS bundles,
         coalesce((SELECT sum(bl.qty)::int FROM bundle_levels bl JOIN bundles b ON b.id = bl.bundle_id WHERE b.set_id = s.id), 0) AS made,
         coalesce((SELECT json_agg(json_build_object('id', c.id, 'name', c.name, 'hex', c.hex) ORDER BY c.name) FROM colours c WHERE c.id = ANY(s.colour_ids)), '[]') AS colours,
         coalesce((SELECT json_agg(json_build_object('id', z.id, 'name', z.name) ORDER BY z.sort) FROM sizes z WHERE z.id = ANY(s.size_ids)), '[]') AS sizes,
         coalesce((SELECT json_agg(json_build_object('id', o.id, 'colourId', o.colour_id, 'colour', coalesce(oc.name, ''), 'sizeId', o.size_id, 'size', oz.name, 'pieceProductId', o.piece_product_id, 'piece', op.name, 'useProductId', o.use_product_id, 'use', ou.name) ORDER BY oz.sort, oc.name) FROM bundle_set_overrides o JOIN sizes oz ON oz.id = o.size_id LEFT JOIN colours oc ON oc.id = o.colour_id JOIN products op ON op.id = o.piece_product_id JOIN products ou ON ou.id = o.use_product_id WHERE o.set_id = s.id), '[]') AS overrides,
         coalesce((SELECT json_agg(json_build_object('productId', sp.product_id, 'custom', sp.product_id IS NULL, 'designNo', coalesce(p.design_no, ''), 'name', coalesce(p.name, sp.name), 'qty', sp.qty, 'price', sp.price::float) ORDER BY sp.sort) FROM bundle_set_pieces sp LEFT JOIN products p ON p.id = sp.product_id WHERE sp.set_id = s.id), '[]') AS pieces
       FROM bundle_sets s WHERE s.purged_at IS NULL ORDER BY s.name`);
  }

  /** A new set makes its bundles by itself: one per colour (all sizes) or one per size (all colours). Every bundle holds "qtyEach" sets, so each piece x its quantity per set x qtyEach. */
  async createSet(b: { colourIds?: string[]; sizeIds?: string[]; name: string; rule: "per_colour" | "per_size" | "none"; qtyEach: number; pieces: { productId?: string; customName?: string; qty: number; price?: number }[] }): Promise<SetInfo[]> {
    const realPieces = b.pieces.filter((p) => p.productId) as { productId: string; qty: number; price?: number }[], customPieces = b.pieces.filter((p) => p.customName);
    if (!realPieces.length) throw new BadRequestException("Add at least one design as a piece. A custom piece alone has no stock");
    const ids = realPieces.map((p) => p.productId);
    if (new Set(ids).size !== ids.length) throw new BadRequestException("A piece is listed twice");
    const vs = await this.db.q<{ productId: string; sizeId: string; size: string; colourId: string | null; colour: string | null }>(
      `SELECT v.product_id AS "productId", v.size_id AS "sizeId", s.name AS size, v.colour_id AS "colourId", c.name AS colour FROM product_variants v JOIN sizes s ON s.id = v.size_id LEFT JOIN colours c ON c.id = v.colour_id
       WHERE v.product_id = ANY($1::uuid[]) AND NOT v.archived ORDER BY s.sort, c.name`, [ids]);
    const names = new Map((await this.db.q<{ id: string; design_no: string; name: string }>("SELECT id, design_no, name FROM products WHERE id = ANY($1::uuid[])", [ids])).map((r) => [r.id, `${r.design_no} ${r.name}`]));
    if (names.size !== ids.length) throw new BadRequestException("Unknown design");
    // Each colour and size of the first piece must exist for every other piece too (a piece with no colours fits every colour).
    const wantC = new Set(b.colourIds ?? []), wantS = new Set(b.sizeIds ?? []);
    const combos = vs.filter((v) => v.productId === ids[0] && (!wantC.size || (v.colourId !== null && wantC.has(v.colourId))) && (!wantS.size || wantS.has(v.sizeId)));
    if (!combos.length) throw new BadRequestException(`${names.get(ids[0]!)} has no colors or sizes yet. Add them to the product first`);
    const pick = (pid: string, c: (typeof combos)[number]) => { const mine = vs.filter((v) => v.productId === pid); return mine.find((v) => v.sizeId === c.sizeId && v.colourId === c.colourId) ?? (mine.every((v) => !v.colourId) ? mine.find((v) => v.sizeId === c.sizeId) : undefined); };
    const rows = combos.map((c) => ({ c, parts: realPieces.map((p) => ({ p, v: pick(p.productId, c) })) }));
    if (b.rule !== "none") {
      const bad = rows.flatMap((r) => r.parts.filter((x) => !x.v).map((x) => `${names.get(x.p.productId)} (${r.c.colour ?? "no colour"} ${r.c.size})`));
      if (bad.length) throw new BadRequestException(`No variant for ${[...new Set(bad)].slice(0, 4).join(", ")}${bad.length > 4 ? " and more" : ""}. Add it to the product first`);
    }
    if (await this.db.one("SELECT 1 FROM bundle_sets WHERE lower(name) = lower($1)", [b.name])) throw new BadRequestException("A set with this name already exists (look in Drafts too)");
    let set: { id: string } | null | undefined;
    try { set = await this.db.one<{ id: string }>("INSERT INTO bundle_sets (team_id, product_id, name, rule, qty_each, colour_ids, size_ids) VALUES (app_tid(), $1, $2, $3, $4, $5::uuid[], $6::uuid[]) RETURNING id", [ids[0], b.name, b.rule, b.qtyEach, b.colourIds ?? [], b.sizeIds ?? []]); }
    catch (e) { if ((e as { code?: string }).code === "23505") throw new BadRequestException("A set with this name already exists"); throw e; }
    for (const [n, p] of b.pieces.entries()) await this.db.q("INSERT INTO bundle_set_pieces (team_id, set_id, product_id, name, qty, price, sort) VALUES (app_tid(), $1, $2, $3, $4, $5, $6)", [set!.id, p.productId ?? null, p.customName ?? "", p.qty, p.price ?? 0, n]);
    const itemsOf = (rs: typeof rows) => rs.flatMap((r) => r.parts.filter((x) => x.v).map((x) => ({ productId: x.p.productId, sizeId: x.v!.sizeId, colourId: x.v!.colourId, qty: x.p.qty * b.qtyEach })));
    const groups = new Map<string, typeof rows>();
    if (b.rule !== "none") for (const r of rows) { const k = b.rule === "per_colour" ? r.c.colourId ?? "" : r.c.sizeId; groups.set(k, [...(groups.get(k) ?? []), r]); }
    for (const [, rs] of [...groups].slice(0, 60)) {
      const f = rs[0]!.c;
      const name = b.rule === "per_colour" ? `${b.name} - ${f.colour ?? "all"}, all sizes` : `${b.name} - Size ${f.size}, ${rs.some((r) => r.c.colourId) ? "all colours" : "all"}`;
      const nSets = rs.length * b.qtyEach; // sets packed in this bundle: custom pieces ride along with every set
      await this.createBundle({ productId: ids[0]!, colourId: null, name, items: itemsOf(rs).slice(0, 120), extra: customPieces.map((c) => ({ name: c.customName!, qty: c.qty * nSets, price: c.price ?? 0 })) }, set!.id);
    }
    return this.sets();
  }

  /** One bundle packed by hand from a set: for each colour and size chosen, so many sets (every piece of the set, with any swapped piece). */
  async customBundle(setId: string, b: { name: string; cells: { colourId: string | null; sizeId: string; sets: number }[] }): Promise<BundleInfo[]> {
    const set = await this.db.one<{ id: string; product_id: string }>("SELECT id, product_id FROM bundle_sets WHERE id = $1 AND NOT archived", [setId]);
    if (!set) throw new NotFoundException("Set not found");
    const all = await this.db.q<{ productId: string | null; name: string; qty: number; price: number }>("SELECT product_id AS \"productId\", name, qty, price::float AS price FROM bundle_set_pieces WHERE set_id = $1 ORDER BY sort", [setId]);
    const pieces = all.filter((p) => p.productId) as { productId: string; qty: number }[];
    const over = await this.db.q<{ colourId: string | null; sizeId: string; pieceId: string; useId: string }>("SELECT colour_id AS \"colourId\", size_id AS \"sizeId\", piece_product_id AS \"pieceId\", use_product_id AS \"useId\" FROM bundle_set_overrides WHERE set_id = $1", [setId]);
    const vs = await this.db.q<{ productId: string; sizeId: string; colourId: string | null }>("SELECT product_id AS \"productId\", size_id AS \"sizeId\", colour_id AS \"colourId\" FROM product_variants WHERE product_id = ANY($1::uuid[]) AND NOT archived", [[...pieces.map((p) => p.productId), ...over.map((o) => o.useId)]]);
    const items = new Map<string, { productId: string; sizeId: string; colourId: string | null; qty: number }>();
    for (const c of b.cells) for (const p of pieces) {
      const use = over.find((o) => o.pieceId === p.productId && o.sizeId === c.sizeId && o.colourId === c.colourId)?.useId ?? p.productId;
      const v = vs.find((x) => x.productId === use && x.sizeId === c.sizeId && x.colourId === c.colourId) ?? vs.find((x) => x.productId === use && x.sizeId === c.sizeId && !x.colourId && use === p.productId);
      if (!v) throw new BadRequestException("A piece of the set has no variant in one of the colours and sizes chosen");
      const k = `${use}|${v.sizeId}|${v.colourId ?? ""}`;
      items.set(k, { productId: use, sizeId: v.sizeId, colourId: v.colourId, qty: (items.get(k)?.qty ?? 0) + p.qty * c.sets });
    }
    const nSets = b.cells.reduce((a, c) => a + c.sets, 0);
    return this.createBundle({ productId: set.product_id, colourId: null, name: b.name, items: [...items.values()].slice(0, 200), extra: all.filter((p) => !p.productId).map((p) => ({ name: p.name, qty: p.qty * nSets, price: p.price })) }, setId);
  }

  /** Use another piece in one colour/size of the set. Bundles already made from the set change with it. */
  async addOverride(setId: string, b: { colourId: string | null; sizeId: string; pieceProductId: string; useProductId: string }): Promise<SetInfo[]> {
    if (!(await this.db.one("SELECT 1 FROM bundle_set_pieces WHERE set_id = $1 AND product_id = $2", [setId, b.pieceProductId]))) throw new BadRequestException("That piece is not in this set");
    if (!(await this.db.one("SELECT 1 FROM product_variants WHERE product_id = $1 AND size_id = $2 AND colour_id IS NOT DISTINCT FROM $3::uuid AND NOT archived", [b.useProductId, b.sizeId, b.colourId]))) throw new BadRequestException("The other piece has no variant in this colour and size");
    const had = await this.db.one<{ id: string; use_product_id: string }>("SELECT id, use_product_id FROM bundle_set_overrides WHERE set_id = $1 AND colour_id IS NOT DISTINCT FROM $2::uuid AND size_id = $3 AND piece_product_id = $4", [setId, b.colourId, b.sizeId, b.pieceProductId]);
    const from = had?.use_product_id ?? b.pieceProductId;
    if (had) await this.db.q("UPDATE bundle_set_overrides SET use_product_id = $2 WHERE id = $1", [had.id, b.useProductId]);
    else await this.db.q("INSERT INTO bundle_set_overrides (team_id, set_id, colour_id, size_id, piece_product_id, use_product_id) VALUES (app_tid(), $1, $2, $3, $4, $5)", [setId, b.colourId, b.sizeId, b.pieceProductId, b.useProductId]);
    await this.swapItems(setId, from, b.useProductId, b.sizeId, b.colourId);
    return this.sets();
  }

  async removeOverride(setId: string, id: string): Promise<SetInfo[]> {
    const o = await this.db.one<{ colour_id: string | null; size_id: string; piece_product_id: string; use_product_id: string }>("DELETE FROM bundle_set_overrides WHERE id = $1 AND set_id = $2 RETURNING colour_id, size_id, piece_product_id, use_product_id", [id, setId]);
    if (!o) throw new NotFoundException("Change not found");
    await this.swapItems(setId, o.use_product_id, o.piece_product_id, o.size_id, o.colour_id);
    return this.sets();
  }

  private async swapItems(setId: string, from: string, to: string, sizeId: string, colourId: string | null): Promise<void> {
    await this.db.q(
      `UPDATE bundle_items i SET product_id = $2 FROM bundles b WHERE b.id = i.bundle_id AND b.set_id = $1 AND coalesce(i.product_id, b.product_id) = $3 AND i.size_id = $4 AND coalesce(i.colour_id, b.colour_id) IS NOT DISTINCT FROM $5::uuid`,
      [setId, to, from, sizeId, colourId]);
  }

  /** Deleting a set (or a bundle) only moves it to Drafts; restoring brings it back. */
  async archiveSet(id: string, archived: boolean): Promise<SetInfo[]> {
    try { if (!(await this.db.one("UPDATE bundle_sets SET archived = $2 WHERE id = $1 RETURNING id", [id, archived]))) throw new NotFoundException("Set not found"); }
    catch (e) { if ((e as { code?: string }).code === "23505") throw new BadRequestException("Another set already has this name. Rename that one first"); throw e; }
    await this.db.q("UPDATE bundles SET archived = $2 WHERE set_id = $1", [id, archived]);
    return this.sets();
  }

  async createBundle(b: { productId?: string; colourId?: string | null; name: string; items: { productId?: string; sizeId: string; colourId?: string | null; qty: number }[]; price?: number | null; extra?: { name: string; qty: number; price: number }[] }, setId: string | null = null): Promise<BundleInfo[]> {
    const pid = b.productId ?? b.items.find((i) => i.productId)?.productId;
    if (!pid) throw new BadRequestException("Choose a design for the bundle");
    const keys = new Set(b.items.map((i) => `${i.productId ?? ""}|${i.sizeId}|${i.colourId ?? ""}`));
    if (keys.size !== b.items.length) throw new BadRequestException("A size is listed twice");
    try {
      const r = await this.db.one<{ id: string }>("INSERT INTO bundles (team_id, product_id, colour_id, name, set_id, price, extra) VALUES (app_tid(), $1, $2, $3, $4, $5, $6::jsonb) RETURNING id", [pid, b.colourId ?? null, b.name, setId, b.price ?? null, JSON.stringify(b.extra ?? [])]);
      for (const i of b.items) await this.db.q("INSERT INTO bundle_items (team_id, bundle_id, size_id, colour_id, qty, product_id) VALUES (app_tid(), $1, $2, $3, $4, $5)", [r!.id, i.sizeId, i.colourId ?? null, i.qty, i.productId ?? null]);
    } catch (e) {
      const err = e as { code?: string; constraint?: string };
      if (err.code === "23505") throw new BadRequestException("A bundle with this name already exists");
      if (err.code === "23503") throw new BadRequestException("Unknown design, colour or size");
      throw e;
    }
    // Every size in the bundle must exist as a variant of the design (and colour), or the bundle could never be made.
    const missing = await this.db.q<{ n: string }>(
      `SELECT s.name AS n FROM bundle_items i JOIN bundles bu ON bu.id = i.bundle_id JOIN sizes s ON s.id = i.size_id
       WHERE bu.name = $1 AND NOT EXISTS (SELECT 1 FROM product_variants v WHERE v.product_id = coalesce(i.product_id, bu.product_id) AND v.size_id = i.size_id AND v.colour_id IS NOT DISTINCT FROM coalesce(i.colour_id, bu.colour_id) AND NOT v.archived)`, [b.name]);
    if (missing.length) throw new BadRequestException(`The design has no variant for size ${missing.map((m) => m.n).join(", ")}`);
    return this.bundles();
  }

  /** The price of a bundle when it is not just its pieces added up. Empty goes back to the pieces' price. */
  async setBundlePrice(id: string, price: number | null): Promise<BundleInfo[]> {
    if (!(await this.db.one("UPDATE bundles SET price = $2 WHERE id = $1 RETURNING id", [id, price]))) throw new NotFoundException();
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
       JOIN product_variants v ON v.product_id = coalesce(i.product_id, bu.product_id) AND v.size_id = i.size_id AND v.colour_id IS NOT DISTINCT FROM coalesce(i.colour_id, bu.colour_id) WHERE i.bundle_id = $1 ORDER BY v.id`, [bundleId]);
    if (!parts.length) throw new BadRequestException("This bundle has no pieces defined");
    const doc = await this.newDoc(kind, userId, kind === "make" ? b.godownId : null, kind === "make" ? null : b.godownId, b.note);
    const sign = kind === "make" ? -1 : 1;
    for (const p of parts) await this.move(doc, { variantId: p.variantId }, b.godownId, sign * p.qty * b.count, neg, null, p.sku);
    await this.move(doc, { bundleId }, b.godownId, -sign * b.count, kind === "make", null, "bundles");
    return this.doc(doc);
  }
}
