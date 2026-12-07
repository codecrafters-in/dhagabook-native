import { ConflictException, Injectable, NotFoundException } from "@nestjs/common";
import type { MasterItem, MasterKind } from "@dhagabook/shared";
import { Db } from "../db/db.service";

interface Cfg { table: string; extra: Record<string, string> } // extra: API field -> column
const CFG: Record<MasterKind, Cfg> = {
  sizes: { table: "sizes", extra: {} },
  colours: { table: "colours", extra: { hex: "hex" } },
  categories: { table: "categories", extra: { parentId: "parent_id" } },
  units: { table: "units", extra: { code: "code" } },
  godowns: { table: "godowns", extra: { kind: "kind", address: "address" } },
  taxes: { table: "tax_rates", extra: { rate: "rate" } },
  terms: { table: "payment_terms", extra: { days: "days" } },
};

@Injectable()
export class MastersService {
  constructor(private readonly db: Db) {}

  private cols(kind: MasterKind) {
    const extra = Object.entries(CFG[kind].extra);
    return { select: ["id", "name", "sort", "archived", ...extra.map(([f, c]) => (f === c ? c : `${c} AS "${f}"`))].join(", "), extra };
  }

  async list(kind: MasterKind, includeArchived: boolean): Promise<MasterItem[]> {
    const { select } = this.cols(kind);
    const rows = await this.db.q<MasterItem>(`SELECT ${select} FROM ${CFG[kind].table} ${includeArchived ? "" : "WHERE NOT archived"} ORDER BY sort, lower(name)`);
    return kind === "taxes" ? rows.map((r) => ({ ...r, rate: Number(r.rate) })) : rows;
  }

  async create(kind: MasterKind, teamId: string, body: Record<string, unknown>): Promise<MasterItem> {
    const { extra } = this.cols(kind);
    // New items go to the end of the list unless the caller says otherwise.
    if (body.sort === undefined) body = { ...body, sort: (await this.db.one<{ n: number }>(`SELECT coalesce(max(sort) + 1, 0)::int AS n FROM ${CFG[kind].table}`))!.n };
    const fields = ["name", "sort", ...extra.map(([f]) => f)].filter((f) => body[f] !== undefined);
    const colOf = (f: string) => (f === "name" || f === "sort" ? f : CFG[kind].extra[f]!);
    const sql = `INSERT INTO ${CFG[kind].table} (team_id, ${fields.map(colOf).join(", ")}) VALUES ($1, ${fields.map((_, i) => `$${i + 2}`).join(", ")}) RETURNING id`;
    const r = await this.run(() => this.db.one<{ id: string }>(sql, [teamId, ...fields.map((f) => body[f])]));
    return this.get(kind, r!.id);
  }

  async update(kind: MasterKind, id: string, body: Record<string, unknown>): Promise<MasterItem> {
    const fields = ["name", "sort", "archived", ...Object.keys(CFG[kind].extra)].filter((f) => body[f] !== undefined);
    if (fields.length) {
      const colOf = (f: string) => (["name", "sort", "archived"].includes(f) ? f : CFG[kind].extra[f]!);
      const sql = `UPDATE ${CFG[kind].table} SET ${fields.map((f, i) => `${colOf(f)} = $${i + 2}`).join(", ")} WHERE id = $1 RETURNING id`;
      if (!(await this.run(() => this.db.one(sql, [id, ...fields.map((f) => body[f])])))) throw new NotFoundException("Not found");
    }
    return this.get(kind, id);
  }

  async remove(kind: MasterKind, id: string): Promise<void> {
    const item = await this.get(kind, id);
    const usedBy = await this.usedBy(CFG[kind].table, id);
    if (usedBy) throw new ConflictException(`"${item.name}" is used by ${usedBy}. Archive it instead so it can no longer be picked.`);
    await this.db.q(`DELETE FROM ${CFG[kind].table} WHERE id = $1`, [id]);
  }

  private async get(kind: MasterKind, id: string): Promise<MasterItem> {
    const { select } = this.cols(kind);
    const r = await this.db.one<MasterItem>(`SELECT ${select} FROM ${CFG[kind].table} WHERE id = $1`, [id]);
    if (!r) throw new NotFoundException("Not found");
    return kind === "taxes" ? { ...r, rate: Number(r.rate) } : r;
  }

  /**
   * Generic in-use check: every foreign key that points at this table is looked up in the catalog, so tables added later
   * (products, invoices, ...) block deletes automatically without anyone remembering to register them here.
   */
  private async usedBy(table: string, id: string): Promise<string | null> {
    const refs = await this.db.q<{ tbl: string; col: string }>(
      `SELECT c.conrelid::regclass::text AS tbl, a.attname AS col
       FROM pg_constraint c JOIN pg_attribute a ON a.attrelid = c.conrelid AND a.attnum = ANY (c.conkey)
       WHERE c.contype = 'f' AND c.confrelid = $1::regclass AND a.attname <> 'team_id'`, [table]);
    for (const r of refs) {
      if (r.tbl === table && r.col === "id") continue;
      const hit = await this.db.one(`SELECT 1 FROM ${r.tbl} WHERE "${r.col.replace(/"/g, '""')}" = $1 LIMIT 1`, [id]);
      if (hit) return r.tbl === table ? "sub-items" : r.tbl.replace(/_/g, " ");
    }
    return null;
  }

  private async run<T>(fn: () => Promise<T>): Promise<T> {
    try { return await fn(); } catch (e) {
      const err = e as { code?: string };
      if (err.code === "23505") throw new ConflictException("That name already exists");
      if (err.code === "23503") throw new NotFoundException("Referenced item not found");
      throw e;
    }
  }
}

