import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { Client } from "pg";
import { gstinCheckChar, type AgeingRow, type ImportResult, type PartyDetail, type PartyPage } from "@dhagabook/shared";
import { Db } from "./db/db.service";
import { bootApi, type TestApi } from "./testing/api";

let api: TestApi;
let o: Awaited<ReturnType<TestApi["newOwner"]>>;
const T = (t = o) => `/teams/${t.teamId}`;
const gstin = (body14: string) => body14 + gstinCheckChar(body14);
const post = (path: string, body: unknown, t = o) => api.call("POST", `${T(t)}${path}`, { token: t.token, body });
let phone = 9_000_000_000;
const nextPhone = () => String(++phone);

beforeAll(async () => { api = await bootApi(); o = await api.newOwner("party"); });
afterAll(async () => { await api.app.close(); });

describe("parties (S4-AT-01, S4-TC-01, S4-TC-02)", () => {
  it("creates a customer with a valid GSTIN and fills the state from it; refuses bad GSTINs with a clear reason", async () => {
    const ok = await post("/parties", { name: "Tulsi Fashion", kinds: ["customer"], gstin: gstin("24ABCDE1234F1Z"), phone: nextPhone(), city: "Surat" });
    expect(ok.status).toBe(201);
    expect(ok.body).toMatchObject({ name: "Tulsi Fashion", kinds: ["customer"], stateCode: "24" });
    const cases: [string, RegExp][] = [["24ABCDE1234F1", /15 characters/], [gstin("00ABCDE1234F1Z"), /state code/], ["24ABCDE1234F1Z0", /check character/]];
    for (const [g, msg] of cases) {
      const r = await post("/parties", { name: "Bad", kinds: ["customer"], gstin: g });
      expect(r.status).toBe(400);
      expect(JSON.stringify(r.body)).toMatch(msg);
    }
    expect((await post("/parties", { name: "Same GSTIN", kinds: ["vendor"], gstin: gstin("24ABCDE1234F1Z") })).status).toBe(409);
  });

  it("warns about a repeated phone number, and saves anyway when told to", async () => {
    const ph = nextPhone();
    await post("/parties", { name: "Ravi Traders", kinds: ["customer"], phone: ph });
    const dup = await post("/parties", { name: "Ravi Stores", kinds: ["customer"], phone: `+91 ${ph.slice(0, 5)} ${ph.slice(5)}` });
    expect(dup.status).toBe(409);
    expect(dup.body).toMatchObject({ code: "duplicate_phone", existing: [{ name: "Ravi Traders" }] });
    expect((await post("/parties", { name: "Ravi Stores", kinds: ["customer"], phone: ph, force: true })).status).toBe(201);
  });

  it("one party can be customer and vendor; an agent link must point at an agent; a price list can be attached", async () => {
    const agent = (await post("/parties", { name: "Agent Amit", kinds: ["agent"], phone: nextPhone() })).body as PartyDetail;
    const plain = (await post("/parties", { name: "Not an agent", kinds: ["customer"], phone: nextPhone() })).body as PartyDetail;
    const pl = (await post("/pricelists", { name: "Retail" })).body as { id: string };
    const both = await post("/parties", { name: "Both Ways", kinds: ["customer", "vendor"], phone: nextPhone(), agentId: agent.id, pricelistId: pl.id });
    expect(both.body).toMatchObject({ kinds: ["customer", "vendor"], agentId: agent.id, pricelistId: pl.id });
    expect((await post("/parties", { name: "Bad agent", kinds: ["customer"], phone: nextPhone(), agentId: plain.id })).status).toBe(400);
    expect((await api.call("GET", `${T()}/parties?kind=vendor&limit=100`, { token: o.token })).body.items.map((p: { name: string }) => p.name)).toContain("Both Ways");
  });

  it("edits, archives, hides archived from the list and the picker, and blocks deleting a party with balances", async () => {
    const p = (await post("/parties", { name: "Edit Me", kinds: ["customer"], phone: nextPhone() })).body as PartyDetail;
    expect((await api.call<PartyDetail>("PATCH", `${T()}/parties/${p.id}`, { token: o.token, body: { name: "Edited", creditDays: 30 } })).body).toMatchObject({ name: "Edited", creditDays: 30 });
    await post(`/parties/${p.id}/openings`, { type: "receivable", amount: 500, billDate: "2026-03-01" });
    expect((await api.call("DELETE", `${T()}/parties/${p.id}`, { token: o.token })).status).toBe(409);
    await api.call("PATCH", `${T()}/parties/${p.id}`, { token: o.token, body: { archived: true } });
    expect((await api.call<PartyPage>("GET", `${T()}/parties?q=Edited`, { token: o.token })).body.items).toHaveLength(0);
    expect((await api.call<PartyPage>("GET", `${T()}/parties/search?q=Edited`, { token: o.token })).body).toEqual([]);
    expect((await api.call<PartyPage>("GET", `${T()}/parties?q=Edited&archived=1`, { token: o.token })).body.items).toHaveLength(1);
    const fresh = (await post("/parties", { name: "Delete Me", kinds: ["vendor"], phone: nextPhone() })).body as PartyDetail;
    expect((await api.call("DELETE", `${T()}/parties/${fresh.id}`, { token: o.token })).status).toBe(204);
  });

  it("the picker returns at most 10 best matches by name, phone or GSTIN, name-prefix first, in one query", async () => {
    for (let i = 0; i < 14; i++) await post("/parties", { name: `Zed Pick ${String(i).padStart(2, "0")}`, kinds: ["customer"], phone: nextPhone() });
    await post("/parties", { name: "Contains zed pick inside", kinds: ["customer"], phone: nextPhone() });
    const db = api.app.get(Db), orig = db.q.bind(db);
    let n = 0;
    db.q = ((...a: Parameters<typeof orig>) => { n++; return orig(...a); }) as typeof db.q;
    let r;
    try { r = await api.call<{ name: string }[]>("GET", `${T()}/parties/search?q=zed%20pick`, { token: o.token }); } finally { db.q = orig as typeof db.q; }
    expect(r.body).toHaveLength(10);
    expect(r.body.every((p) => p.name.startsWith("Zed Pick"))).toBe(true);
    expect(n).toBeLessThanOrEqual(3);
    expect((await api.call<{ name: string }[]>("GET", `${T()}/parties/search?q=100%25`, { token: o.token })).body).toEqual([]); // % is literal
  });

  it("pages through parties with the cursor without repeats", async () => {
    const seen = new Set<string>();
    let cursor: string | null = null;
    do {
      const r: { body: PartyPage } = await api.call<PartyPage>("GET", `${T()}/parties?limit=10${cursor ? `&cursor=${cursor}` : ""}`, { token: o.token });
      for (const it of r.body.items) { expect(seen.has(it.id)).toBe(false); seen.add(it.id); }
      cursor = r.body.nextCursor;
    } while (cursor);
    expect(seen.size).toBeGreaterThan(20);
  });
});

describe("opening balances, ageing and import (S4-AT-03, S4-TC-03, S4-UAT-01)", () => {
  it("imports 200 customers with old dues; totals tie to the file, ageing buckets are right, a second import changes nothing", async () => {
    const t = await api.newOwner("opening");
    const rows = Array.from({ length: 200 }, (_, i) => ({
      name: `Old Customer ${i}`, kind: "customer", phone: String(8_100_000_000 + i), city: "Surat",
      openingAmount: 1000 + i, openingType: "receivable", openingDate: i < 100 ? "2026-09-01" : "2026-11-20", ...(i === 5 ? { gstin: "BAD" } : {}), ...(i === 6 ? { openingDate: "01/09/2026" } : {}),
    }));
    const run = async () => (await api.call<ImportResult>("POST", `${T(t)}/parties/import`, { token: t.token, body: { rows } })).body;
    const first = await run();
    expect(first.errors.map((e) => e.row)).toEqual([6, 7]);
    expect(first.created).toBe(198);
    const good = rows.filter((_, i) => i !== 5 && i !== 6);
    const fileTotal = good.reduce((s, r) => s + r.openingAmount, 0);
    const sum = (await api.call<{ book: string; type: string; total: number; bills: number }[]>("GET", `${T(t)}/openings/summary`, { token: t.token })).body;
    expect(sum).toEqual([{ book: "gst", type: "receivable", total: fileTotal, bills: 198 }]);
    const age = (await api.call<AgeingRow[]>("GET", `${T(t)}/reports/ageing?type=receivable&book=gst&asOf=2026-12-07`, { token: t.token })).body;
    expect(age).toHaveLength(198);
    expect(age.reduce((s, r) => s + r.total, 0)).toBe(fileTotal);
    // 2026-09-01 is 97 days before 2026-12-07 -> 90+ bucket; 2026-11-20 is 17 days -> 1-30 bucket.
    expect(age.reduce((s, r) => s + r.d90, 0)).toBe(good.slice(0, 98).reduce((s, r) => s + r.openingAmount, 0));
    expect(age.reduce((s, r) => s + r.d1_30, 0)).toBe(good.slice(98).reduce((s, r) => s + r.openingAmount, 0));
    const again = await run();
    expect(again.created).toBe(0); expect(again.updated).toBe(198);
    expect((await api.call<{ total: number }[]>("GET", `${T(t)}/openings/summary`, { token: t.token })).body[0]!.total).toBe(fileTotal); // dues not doubled
    const one = (await api.call<PartyPage>("GET", `${T(t)}/parties?q=Old%20Customer%20199`, { token: t.token })).body.items[0]!;
    expect((await api.call<PartyDetail>("GET", `${T(t)}/parties/${one.id}`, { token: t.token })).body.receivable).toBe(1199);
  });

  it("adds and removes a dated opening bill; payables are kept apart from receivables; due date drives ageing", async () => {
    const v = (await post("/parties", { name: "Vendor V", kinds: ["vendor"], phone: nextPhone() })).body as PartyDetail;
    const r = await post(`/parties/${v.id}/openings`, { type: "payable", amount: 2500.5, billDate: "2026-10-01", dueDate: "2026-12-20", ref: "INV-77" });
    expect(r.body).toMatchObject({ payable: 2500.5, receivable: 0 });
    const age = (await api.call<AgeingRow[]>("GET", `${T()}/reports/ageing?type=payable&book=gst&asOf=2026-12-07`, { token: o.token })).body;
    expect(age.find((a) => a.partyId === v.id)).toMatchObject({ notDue: 2500.5, d90: 0 }); // not yet due
    expect((await post(`/parties/${v.id}/openings`, { type: "payable", amount: 0, billDate: "2026-10-01" })).status).toBe(400);
    expect((await api.call("DELETE", `${T()}/openings/${r.body.openings[0].id}`, { token: o.token })).status).toBe(204);
  });

  it("CH opening dues are invisible and unwritable without the CH right (API and database)", async () => {
    const t = await api.newOwner("chopen");
    const clerk = await api.joinTeam(t, "chclerk", "salesperson");
    const p = (await post("/parties", { name: "CH Customer", kinds: ["customer"], phone: nextPhone() }, t)).body as PartyDetail;
    expect((await post(`/parties/${p.id}/openings`, { book: "ch", type: "receivable", amount: 700, billDate: "2026-08-01" }, t)).status).toBe(201);
    await post(`/parties/${p.id}/openings`, { type: "receivable", amount: 300, billDate: "2026-08-01" }, t);
    const asOwner = (await api.call<PartyDetail>("GET", `${T(t)}/parties/${p.id}`, { token: t.token })).body;
    expect(asOwner.openings.map((b) => b.book).sort()).toEqual(["ch", "gst"]);
    const asClerk = (await api.call<PartyDetail>("GET", `${T(t)}/parties/${p.id}`, { token: clerk.token })).body;
    expect(asClerk.openings.map((b) => b.book)).toEqual(["gst"]);
    expect(asClerk.receivable).toBe(300);
    expect((await api.call("POST", `${T(t)}/parties/${p.id}/openings`, { token: clerk.token, body: { book: "ch", type: "receivable", amount: 1, billDate: "2026-08-01" } })).status).toBe(404);
    expect((await api.call("GET", `${T(t)}/reports/ageing?type=receivable&book=ch`, { token: clerk.token })).status).toBe(404);
    expect((await api.call<{ book: string }[]>("GET", `${T(t)}/openings/summary`, { token: clerk.token })).body.map((s) => s.book)).toEqual(["gst"]);
    const c = new Client({ connectionString: process.env.TEST_USER_URL });
    await c.connect();
    await c.query("BEGIN"); await c.query("SELECT set_config('app.team_id', $1, true), set_config('app.ch', '', true)", [t.teamId]);
    expect((await c.query("SELECT count(*)::int AS n FROM opening_bills WHERE book = 'ch'")).rows[0].n).toBe(0);
    await expect(c.query("INSERT INTO opening_bills (team_id, party_id, book, type, amount, bill_date) VALUES ($1,$2,'ch','receivable',1,'2026-01-01')", [t.teamId, p.id])).rejects.toThrow(/row-level security/);
    await c.query("ROLLBACK"); await c.end();
  });

  it("cash and bank accounts with opening balances; CH accounts stay hidden", async () => {
    const t = await api.newOwner("acct");
    const clerk = await api.joinTeam(t, "acctclerk", "salesperson");
    await post("/accounts", { name: "Cash in hand", kind: "cash", openingAmount: 12500, openingDate: "2026-04-01" }, t);
    await post("/accounts", { name: "HDFC Current", kind: "bank", openingAmount: 250000.75 }, t);
    await post("/accounts", { name: "CH cash box", kind: "cash", book: "ch", openingAmount: 9000 }, t);
    expect((await post("/accounts", { name: "cash IN hand", kind: "cash" }, t)).status).toBe(409);
    const own = (await api.call<{ name: string; openingAmount: number }[]>("GET", `${T(t)}/accounts`, { token: t.token })).body;
    expect(own.map((a) => a.name).sort()).toEqual(["CH cash box", "Cash in hand", "HDFC Current"]);
    expect(own.find((a) => a.name === "HDFC Current")!.openingAmount).toBe(250000.75);
    expect((await api.call<{ name: string }[]>("GET", `${T(t)}/accounts`, { token: clerk.token })).body.map((a) => a.name).sort()).toEqual(["Cash in hand", "HDFC Current"]);
    expect((await api.call("POST", `${T(t)}/accounts`, { token: clerk.token, body: { name: "Sneaky CH", kind: "cash", book: "ch" } })).status).toBe(404);
  });
});

describe("who may do what", () => {
  it("staff can look but not change parties; a salesperson can add and edit but not delete; reports need the right", async () => {
    const staff = await api.joinTeam(o, "pstaff2", "staff"), sales = await api.joinTeam(o, "psales2", "salesperson");
    expect((await api.call("GET", `${T()}/parties`, { token: staff.token })).status).toBe(200); // staff may view parties
    expect((await api.call("POST", `${T()}/parties`, { token: staff.token, body: { name: "x", kinds: ["customer"] } })).status).toBe(403);
    const made = await api.call<PartyDetail>("POST", `${T()}/parties`, { token: sales.token, body: { name: "By clerk", kinds: ["customer"], phone: nextPhone() } });
    expect(made.status).toBe(201);
    expect((await api.call("DELETE", `${T()}/parties/${made.body.id}`, { token: sales.token })).status).toBe(403);
    expect((await api.call("GET", `${T()}/reports/ageing`, { token: staff.token })).status).toBe(403);
  });
});
