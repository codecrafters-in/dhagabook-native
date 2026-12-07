import { NotFoundException } from "@nestjs/common";
import type { Db } from "../db/db.service";

const snake = (k: string) => k.replace(/[A-Z]/g, (c) => "_" + c.toLowerCase());
const IDENT = /^[a-z_]+$/;

/** Tiny helpers for simple tenant tables. Table and column names are code constants (checked), values are always parameters. RLS enforces the team. */
export async function insertRow(db: Db, table: string, teamId: string, row: object): Promise<string> {
  const e = Object.entries(row as Record<string, unknown>).filter(([, v]) => v !== undefined);
  const cols = ["team_id", ...e.map(([k]) => snake(k))];
  if (![table, ...cols].every((c) => IDENT.test(c))) throw new Error("bad identifier");
  const r = await db.one<{ id: string }>(`INSERT INTO ${table} (${cols.join(", ")}) VALUES (${cols.map((_, i) => `$${i + 1}`).join(", ")}) RETURNING id`, [teamId, ...e.map(([, v]) => (v !== null && typeof v === "object" ? JSON.stringify(v) : v))]);
  return r!.id;
}
export async function updateRow(db: Db, table: string, id: string, row: object): Promise<void> {
  const e = Object.entries(row as Record<string, unknown>).filter(([, v]) => v !== undefined);
  if (!e.length) return;
  if (![table, ...e.map(([k]) => snake(k))].every((c) => IDENT.test(c))) throw new Error("bad identifier");
  await db.q(`UPDATE ${table} SET ${e.map(([k], i) => `${snake(k)} = $${i + 2}`).join(", ")} WHERE id = $1`, [id, ...e.map(([, v]) => (v !== null && typeof v === "object" ? JSON.stringify(v) : v))]);
}
/** 404 unless the row is visible to this team. Controllers call it before validating the body, so another team's id always looks like it does not exist. */
export async function must(db: Db, table: string, id: string): Promise<void> {
  if (!IDENT.test(table)) throw new Error("bad identifier");
  if (!(await db.one(`SELECT 1 FROM ${table} WHERE id = $1`, [id]))) throw new NotFoundException();
}
export const nextNumber = async (db: Db, table: string, prefix: string, teamId: string): Promise<string> => {
  if (!IDENT.test(table)) throw new Error("bad identifier");
  await db.q("SELECT pg_advisory_xact_lock(hashtext($1))", [`${teamId}:${table}`]);
  const r = await db.one<{ n: number }>(`SELECT coalesce(max(substring(number from '\\d+$')::int), 0) + 1 AS n FROM ${table}`);
  return `${prefix}-${String(r!.n).padStart(4, "0")}`;
};
