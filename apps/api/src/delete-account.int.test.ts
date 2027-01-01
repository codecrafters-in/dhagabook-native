import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { Client } from "pg";
import { bootApi, type TestApi } from "./testing/api";

let api: TestApi, db: Client;
beforeAll(async () => { api = await bootApi(); db = new Client({ connectionString: process.env.TEST_ADMIN_URL }); await db.connect(); });
afterAll(async () => { await db.end(); await api.app.close(); });
const n = async (sql: string, p: unknown[]) => Number((await db.query(`SELECT count(*) AS n ${sql}`, p)).rows[0].n);

describe("delete account", () => {
  it("needs the right password and the word DELETE", async () => {
    const o = await api.newOwner("Keep");
    expect((await api.call("POST", "/auth/delete-account", { token: o.token, body: { password: "wrong-password", confirm: "DELETE" } })).status).toBe(400);
    expect((await api.call("POST", "/auth/delete-account", { token: o.token, body: { password: o.password, confirm: "yes" } })).status).toBe(400);
    expect((await api.call("POST", "/auth/delete-account", { body: { password: o.password, confirm: "DELETE" } })).status).toBe(401);
    expect(await n("FROM teams WHERE id = $1", [o.teamId])).toBe(1);
  });

  it("an owner's company goes with everything in it, other companies stay", async () => {
    const o = await api.newOwner("Gone"), other = await api.newOwner("Other"), s = await api.joinTeam(o, "Helper");
    const party = await api.call("POST", `/teams/${o.teamId}/parties`, { token: o.token, body: { name: "Some customer", kinds: ["customer"], phone: "9876500001" } });
    expect(party.status).toBe(201);
    expect((await api.call("GET", "/auth/delete-account", { token: o.token })).body).toEqual({ owned: [{ id: o.teamId, name: "Gone team", others: 1 }], joined: [] });
    expect((await api.call("POST", "/auth/delete-account", { token: o.token, body: { password: o.password, confirm: "delete" } })).status).toBe(204);
    const tables = (await db.query("SELECT table_name AS t FROM information_schema.columns WHERE table_schema = 'public' AND column_name = 'team_id'")).rows.map((r) => r.t as string);
    expect(tables.length).toBeGreaterThan(50);
    for (const t of tables) expect(await n(`FROM ${t} WHERE team_id = $1`, [o.teamId]), t).toBe(0);
    expect(await n("FROM teams WHERE id = $1", [other.teamId])).toBe(1);
    expect(await n("FROM team_members WHERE team_id = $1", [other.teamId])).toBe(1);
    // Signed out everywhere, no personal detail left, and the email is free again.
    expect((await api.call("GET", "/auth/me", { token: o.token })).status).toBe(401);
    expect((await api.call("POST", "/auth/login", { body: { email: o.email, password: o.password } })).status).toBe(401);
    expect(await n("FROM users WHERE lower(email) = lower($1)", [o.email])).toBe(0);
    expect((await api.call("POST", "/auth/signup", { body: { email: o.email, password: o.password, name: "Again" } })).status).toBe(201);
    // The helper keeps their own account.
    expect((await api.call("GET", "/auth/me", { token: s.token })).status).toBe(200);
  });

  it("a member only leaves: the owner's company keeps its records", async () => {
    const o = await api.newOwner("Stay"), m = await api.joinTeam(o, "Mem", "manager");
    expect((await api.call("POST", `/teams/${o.teamId}/parties`, { token: m.token, body: { name: "Kept customer", kinds: ["customer"], phone: "9876500001" } })).status).toBe(201);
    expect((await api.call("GET", "/auth/delete-account", { token: m.token })).body).toEqual({ owned: [], joined: [{ id: o.teamId, name: "Stay team" }] });
    expect((await api.call("POST", "/auth/delete-account", { token: m.token, body: { password: m.password, confirm: "DELETE" } })).status).toBe(204);
    expect(await n("FROM parties WHERE team_id = $1 AND name = 'Kept customer'", [o.teamId])).toBe(1);
    expect((await api.call("GET", `/teams/${o.teamId}/members`, { token: o.token })).body).toHaveLength(1);
    expect(await n("FROM team_invites WHERE lower(email) = lower($1)", [m.email])).toBe(0);
  });
});
