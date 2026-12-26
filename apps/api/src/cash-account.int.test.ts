import { readFileSync } from "node:fs";
import { join } from "node:path";
import { withClient } from "@dhagabook/testing";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { bootApi, type TestApi } from "./testing/api";

let api: TestApi;
beforeAll(async () => { api = await bootApi(); });
afterAll(async () => { await api.app.close(); });

type Acc = { id: string; name: string; kind: string; book: string; openingAmount: number };

/** A shop made the way the apps make it, without the test harness's changes. */
async function shop(tag: string) {
  const u = await api.newUser(tag);
  const t = (await api.call("POST", "/teams", { token: u.token, body: { name: `${tag} store` } })).body;
  const token = t.accessToken as string, base = `/teams/${t.team.id}`;
  const accounts = async () => (await api.call<Acc[]>("GET", `${base}/accounts`, { token })).body;
  return { id: t.team.id as string, token, base, accounts };
}

describe("a ready Cash account", () => {
  it("a new shop can record an expense and receive money straight away", async () => {
    const s = await shop("grocer");
    const accs = await s.accounts();
    expect(accs).toHaveLength(1);
    expect(accs[0]).toMatchObject({ name: "Cash", kind: "cash", book: "gst", openingAmount: 0 });
    const party = (await api.call("POST", `${s.base}/parties`, { token: s.token, body: { name: "Suresh", kinds: ["customer"] } })).body.id;
    const headers = { authorization: `Bearer ${s.token}`, "idempotency-key": `cash-${Date.now()}-abcdefgh` };
    const paid = await api.app.inject({ method: "POST", url: `${s.base}/payments`, headers, payload: { kind: "receipt", mode: "cash", partyId: party, accountId: accs[0]!.id, amount: 500 } });
    expect(paid.statusCode).toBe(201);
    const spent = await api.call("POST", `${s.base}/expenses`, { token: s.token, body: { accountId: accs[0]!.id, category: "Tea", amount: 20 } });
    expect(spent.status).toBe(201);
    const bal = (await api.call<{ id: string; balance: number }[]>("GET", `${s.base}/accounts/balances`, { token: s.token })).body;
    expect(bal.find((a) => a.id === accs[0]!.id)!.balance).toBe(480);
  });

  it("older shops with no account get one, and shops that have one are left alone", async () => {
    const none = await shop("none"), bankOnly = await shop("bankonly"), second = await shop("second"), renamed = await shop("renamed");
    for (const s of [none, bankOnly, second]) { const id = (await s.accounts())[0]!.id; for (const at of ["accounts", "archive/account"]) await api.call("DELETE", `${s.base}/${at}/${id}`, { token: s.token }); }
    await api.call("POST", `${bankOnly.base}/accounts`, { token: bankOnly.token, body: { name: "SBI", kind: "bank" } });
    await api.call("PATCH", `${renamed.base}/accounts/${(await renamed.accounts())[0]!.id}`, { token: renamed.token, body: { name: "Galla" } });
    const sql = readFileSync(join(__dirname, "..", "migrations", "178_cash_account.sql"), "utf8");
    await withClient(process.env.TEST_ADMIN_URL!, (c) => c.query("INSERT INTO accounts (team_id, name, kind, book) VALUES ($1, 'Cash', 'cash', 'ch')", [second.id]));
    // As app_owner, which row level security also holds, the way the real upgrade runs. The second run adds nothing.
    await withClient(process.env.TEST_OWNER_URL!, async (c) => { for (let i = 0; i < 2; i++) { await c.query("BEGIN"); await c.query(sql); await c.query("COMMIT"); } });
    const names = async (s: { accounts: () => Promise<Acc[]> }) => (await s.accounts()).filter((a) => a.book === "gst").map((a) => a.name);
    expect(await names(none)).toEqual(["Cash"]);
    expect(await names(bankOnly)).toEqual(["SBI"]);
    expect(await names(second)).toEqual(["Cash in hand"]);
    expect(await names(renamed)).toEqual(["Galla"]);
    const forced = await withClient(process.env.TEST_ADMIN_URL!, (c) => c.query("SELECT relname FROM pg_class WHERE relname IN ('teams', 'accounts') AND relkind = 'r' AND relforcerowsecurity"));
    expect(forced.rowCount).toBe(2);
  });
});
