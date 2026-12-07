import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { Client } from "pg";

/** Applies apps/api/migrations/*.sql in order, once each, as app_owner. Safe to re-run. */
export async function migrate(ownerUrl: string, dir = join(__dirname, "..", "..", "migrations")): Promise<string[]> {
  const db = new Client({ connectionString: ownerUrl });
  await db.connect();
  const applied: string[] = [];
  try {
    await db.query("CREATE TABLE IF NOT EXISTS schema_migrations (name text PRIMARY KEY, applied_at timestamptz NOT NULL DEFAULT now())");
    const done = new Set((await db.query<{ name: string }>("SELECT name FROM schema_migrations")).rows.map((r) => r.name));
    for (const file of readdirSync(dir).filter((f) => f.endsWith(".sql")).sort()) {
      if (done.has(file)) continue;
      await db.query("BEGIN");
      try {
        await db.query(readFileSync(join(dir, file), "utf8"));
        await db.query("INSERT INTO schema_migrations (name) VALUES ($1)", [file]);
        await db.query("COMMIT");
        applied.push(file);
      } catch (e) {
        await db.query("ROLLBACK");
        throw new Error(`migration ${file} failed: ${(e as Error).message}`, { cause: e });
      }
    }
  } finally {
    await db.end();
  }
  return applied;
}
