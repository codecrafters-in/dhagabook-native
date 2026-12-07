import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { findRlsGaps, startTestDb, withClient, type TestDb } from "./index";

let db: TestDb;
const TEAM_A = "11111111-1111-1111-1111-111111111111";
const TEAM_B = "22222222-2222-2222-2222-222222222222";

beforeAll(async () => {
  db = await startTestDb();
  await withClient(db.ownerUrl, (c) => c.query(`
    CREATE TABLE products (id uuid DEFAULT gen_random_uuid() PRIMARY KEY, team_id uuid NOT NULL, name text NOT NULL);
    ALTER TABLE products ENABLE ROW LEVEL SECURITY; ALTER TABLE products FORCE ROW LEVEL SECURITY;
    CREATE POLICY team_isolation ON products
      USING (team_id = nullif(current_setting('app.team_id', true), '')::uuid)
      WITH CHECK (team_id = nullif(current_setting('app.team_id', true), '')::uuid);`));
});
afterAll(async () => { await db?.stop(); });

/** Runs `sql` as app_user inside a transaction scoped to `team` (like the API's per-request interceptor). */
const asTeam = (team: string | null, sql: string, params: unknown[] = []) =>
  withClient(db.userUrl, async (c) => {
    await c.query("BEGIN");
    try {
      if (team) await c.query("SELECT set_config('app.team_id', $1, true)", [team]);
      const r = await c.query(sql, params);
      await c.query("COMMIT");
      return r;
    } catch (e) { await c.query("ROLLBACK"); throw e; }
  });

describe("test database harness (S0-TC-02)", () => {
  it("app_user is not a superuser and cannot bypass RLS", async () => {
    const r = await withClient(db.userUrl, (c) => c.query("SELECT rolsuper, rolbypassrls FROM pg_roles WHERE rolname = current_user"));
    expect(r.rows[0]).toEqual({ rolsuper: false, rolbypassrls: false });
  });
  it("fails closed: no team set means no rows and no inserts", async () => {
    await asTeam(TEAM_A, "INSERT INTO products (team_id, name) VALUES ($1, 'Kurta')", [TEAM_A]);
    expect((await asTeam(null, "SELECT * FROM products")).rowCount).toBe(0);
    await expect(asTeam(null, "INSERT INTO products (team_id, name) VALUES ($1, 'x')", [TEAM_A])).rejects.toThrow(/row-level security/);
  });
  it("a team sees only its own rows and cannot write into another team", async () => {
    await asTeam(TEAM_B, "INSERT INTO products (team_id, name) VALUES ($1, 'Saree')", [TEAM_B]);
    expect((await asTeam(TEAM_A, "SELECT name FROM products")).rows).toEqual([{ name: "Kurta" }]);
    expect((await asTeam(TEAM_B, "SELECT name FROM products")).rows).toEqual([{ name: "Saree" }]);
    await expect(asTeam(TEAM_A, "INSERT INTO products (team_id, name) VALUES ($1, 'x')", [TEAM_B])).rejects.toThrow(/row-level security/);
  });
});

describe("RLS coverage check (S0-AT-03)", () => {
  it("passes when every business table is protected", async () => {
    expect(await withClient(db.ownerUrl, findRlsGaps)).toEqual([]);
  });
  it("reports a table that forgot team_id and RLS", async () => {
    await withClient(db.ownerUrl, (c) => c.query("CREATE TABLE leaky (id int PRIMARY KEY, note text)"));
    const gaps = await withClient(db.ownerUrl, findRlsGaps);
    expect(gaps.map((g) => `${g.table}: ${g.problem}`)).toEqual(["leaky: no team_id column", "leaky: row level security not enabled"]);
  });
});
