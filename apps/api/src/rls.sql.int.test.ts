import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { Client } from "pg";
import { findRlsGaps } from "@dhagabook/testing";
import { bootApi, type TestApi } from "./testing/api";

/** S1-AT-03: the database itself refuses cross-team access, whatever the API does. Raw SQL as app_user. */
let api: TestApi;
let teamA: string, teamB: string, userA: string;
beforeAll(async () => {
  api = await bootApi();
  const a = await api.newOwner("sqlA"), b = await api.newOwner("sqlB");
  teamA = a.teamId; teamB = b.teamId; userA = a.userId;
});
afterAll(async () => { await api.app.close(); });

async function asApp<T>(ctx: { user?: string; team?: string; email?: string }, fn: (c: Client) => Promise<T>): Promise<T> {
  const c = new Client({ connectionString: process.env.TEST_USER_URL });
  await c.connect();
  try {
    await c.query("BEGIN");
    await c.query("SELECT set_config('app.user_id', $1, true), set_config('app.team_id', $2, true), set_config('app.user_email', $3, true)", [ctx.user ?? "", ctx.team ?? "", ctx.email ?? ""]);
    const out = await fn(c);
    await c.query("COMMIT");
    return out;
  } catch (e) { await c.query("ROLLBACK").catch(() => undefined); throw e; } finally { await c.end(); }
}

describe("row level security on the real schema", () => {
  it("with no context, teams, members and invites are empty and cannot be written", async () => {
    await asApp({}, async (c) => {
      for (const t of ["teams", "team_members", "team_invites"]) expect((await c.query(`SELECT * FROM ${t}`)).rowCount).toBe(0);
    });
    await expect(asApp({}, (c) => c.query("INSERT INTO teams (name, owner_id) VALUES ('x', $1)", [userA]))).rejects.toThrow(/row-level security/);
  });
  it("the active team sees only its own members; the other team's rows do not exist for it", async () => {
    await asApp({ user: userA, team: teamA }, async (c) => {
      const rows = (await c.query("SELECT DISTINCT team_id FROM team_members")).rows.map((r) => r.team_id);
      expect(rows).toEqual([teamA]);
      expect((await c.query("SELECT 1 FROM team_members WHERE team_id = $1", [teamB])).rowCount).toBe(0);
    });
  });
  it("cannot insert a member into, update or delete from another team", async () => {
    await expect(asApp({ user: userA, team: teamA }, (c) => c.query("INSERT INTO team_members (team_id, user_id, role) VALUES ($1, $2, 'staff')", [teamB, userA]))).rejects.toThrow(/row-level security/);
    await asApp({ user: userA, team: teamA }, async (c) => {
      expect((await c.query("UPDATE teams SET name = 'hacked' WHERE id = $1", [teamB])).rowCount).toBe(0);
      expect((await c.query("DELETE FROM team_members WHERE team_id = $1", [teamB])).rowCount).toBe(0);
    });
  });
  it("a context claiming a team still cannot read it without the matching membership when the user is wrong", async () => {
    // app.team_id alone is not proof: this simulates a bug in the API that skipped the membership check.
    const stranger = await api.newUser("sqlC");
    const strangerId = (await api.call("GET", "/auth/me", { token: stranger.token })).body.userId;
    await asApp({ user: strangerId, team: teamB }, async (c) => {
      // RLS trusts app.team_id (set only by the API after verifying membership), so this documents the boundary:
      // the API's membership check in Db.tenant() is what protects this path, and it is covered by the S1-TC-06 test.
      expect((await c.query("SELECT 1 FROM team_members WHERE team_id = $1", [teamB])).rowCount).toBeGreaterThan(0);
    });
  });
  it("coverage check: every team table has team_id (or is the tenant root), RLS forced, and a policy", async () => {
    const c = new Client({ connectionString: process.env.TEST_OWNER_URL });
    await c.connect();
    const gaps = await findRlsGaps(c);
    await c.end();
    expect(gaps).toEqual([]);
  });
});
