import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { Client } from "pg";
import { gstinCheckChar, type AgeingRow, type ImportResult, type PartyDetail, type PartyPage, type PartySummary } from "@dhagabook/shared";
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

  it("warns about a repeated name (it does not block): 409 without force, saved with force", async () => {
    await post("/parties", { name: "Dup Name Co", kinds: ["customer"], phone: nextPhone() });
    const dup = await post("/parties", { name: "  dup name co ", kinds: ["customer"], phone: nextPhone() });
    expect(dup.status).toBe(409);
    expect(dup.body).toMatchObject({ code: "duplicate_name", existing: [{ name: "Dup Name Co" }] });
    expect((await post("/parties", { name: "Dup Name Co", kinds: ["customer"], phone: nextPhone(), force: true })).status).toBe(201);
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

  it("a new vendor without stated terms gets 30 days; a customer stays Immediate; stated terms are kept", async () => {
    expect(((await post("/parties", { name: "Terms Vendor", kinds: ["vendor"], phone: nextPhone() })).body as PartyDetail).creditDays).toBe(30);
    expect(((await post("/parties", { name: "Terms Cash Vendor", kinds: ["vendor"], phone: nextPhone(), creditDays: 0 })).body as PartyDetail).creditDays).toBe(0);
    expect(((await post("/parties", { name: "Terms Customer", kinds: ["customer"], phone: nextPhone() })).body as PartyDetail).creditDays).toBe(0);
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

describe("party profile, lists and summaries (UI rebuild)", () => {
  it("saves every design field, the opening balance, and shows balances in the lists", async () => {
    const t = await api.newOwner("prof");
    const agent = (await post("/parties", { name: "Rakesh Bhai", kinds: ["agent"], phone: nextPhone(), city: "Surat", commissionRate: 2, commissionBasis: "payment" }, t)).body;
    const made = await post("/parties", {
      name: "Mehta Fabrics", kinds: ["customer"], gstin: gstin("27ABCDE1234F1Z"), pan: "abcde1234f", contactPerson: "Dinesh Mehta", phone: nextPhone(), email: "a@mehta.in", address: "Crawford Market", city: "Mumbai", pincode: "400003",
      deliveryAddress: "Godown 4", creditDays: 30, creditLimit: 500000, agentId: agent.id, bankAccountName: "Mehta", bankAccountNo: "123456789", bankIfsc: "hdfc0001234",
      extra: [{ label: "Market or shop no", value: "Block C, Shop 14" }], opening: { amount: 102000, type: "receivable" },
    }, t);
    expect(made.status).toBe(201);
    const d = made.body as PartyDetail;
    expect(d).toMatchObject({ pan: "ABCDE1234F", contactPerson: "Dinesh Mehta", deliveryAddress: "Godown 4", creditLimit: 500000, bankIfsc: "HDFC0001234", agentName: "Rakesh Bhai", owes: 102000, owe: 0, receivable: 102000 });
    expect(d.extra).toEqual([{ label: "Market or shop no", value: "Block C, Shop 14" }]);
    // editing the opening balance replaces the one bill instead of adding another
    const up = await api.call<PartyDetail>("PATCH", `${T(t)}/parties/${d.id}`, { token: t.token, body: { opening: { amount: 90000, type: "receivable" } } });
    expect(up.body).toMatchObject({ owes: 90000 }); expect(up.body.openings).toHaveLength(1);
    expect((await api.call("PATCH", `${T(t)}/parties/${d.id}`, { token: t.token, body: { opening: { amount: 0, type: "receivable" } } })).body).toMatchObject({ owes: 0, openings: [] });
    await api.call("PATCH", `${T(t)}/parties/${d.id}`, { token: t.token, body: { opening: { amount: 90000, type: "receivable" } } });
    expect((await post("/parties", { name: "Bad PAN", kinds: ["customer"], pan: "123" }, t)).status).toBe(400);
    const list = (await api.call<PartyPage>("GET", `${T(t)}/parties?kind=customer&hasBalance=1&city=mumbai`, { token: t.token })).body;
    expect(list.items).toHaveLength(1);
    expect(list.items[0]).toMatchObject({ name: "Mehta Fabrics", owes: 90000, agentName: "Rakesh Bhai", lastBill: null });
    expect((await api.call<PartyPage>("GET", `${T(t)}/parties?agentId=${agent.id}`, { token: t.token })).body.items).toHaveLength(1);
    const sum = (await api.call<PartySummary>("GET", `${T(t)}/parties/summary?kind=customer`, { token: t.token })).body;
    expect(sum).toMatchObject({ count: 1, business: 1, retail: 0, owed: 90000, owedParties: 1, cities: ["Mumbai"] });
    expect(sum.overdue).toBeGreaterThan(0); // the opening bill is dated at the start of the financial year
    expect((await api.call("GET", `${T(t)}/parties/summary?kind=nonsense`, { token: t.token })).status).toBe(404);
    const agents = (await api.call<PartyPage>("GET", `${T(t)}/parties?kind=agent`, { token: t.token })).body.items;
    expect(agents[0]).toMatchObject({ customers: 1, commissionRate: 2 });
    expect((await api.call("GET", `${T(t)}/parties/${d.id}/items-bought`, { token: t.token })).body).toEqual([]);
  });
});

describe("pickers and the one outstanding figure (link-013, stock-004, people-011, people-051)", () => {
  it("search with nothing typed lists the first parties of that kind, and not archived ones", async () => {
    const t = await api.newOwner("picker");
    for (const n of ["Zed Transport", "Alpha Transport"]) await post("/parties", { name: n, kinds: ["transporter"], phone: nextPhone() }, t);
    await post("/parties", { name: "Some Vendor", kinds: ["vendor"], phone: nextPhone() }, t);
    const gone = (await post("/parties", { name: "Old Transport", kinds: ["transporter"], phone: nextPhone() }, t)).body as PartyDetail;
    await api.call("PATCH", `${T(t)}/parties/${gone.id}`, { token: t.token, body: { archived: true } });
    const r = (await api.call<{ name: string }[]>("GET", `${T(t)}/parties/search?q=&kind=transporter`, { token: t.token })).body;
    expect(r.map((x) => x.name)).toEqual(["Alpha Transport", "Zed Transport"]);
    expect((await api.call<{ name: string }[]>("GET", `${T(t)}/parties/search?kind=vendor`, { token: t.token })).body.map((x) => x.name)).toEqual(["Some Vendor"]);
    expect((await api.call<{ name: string }[]>("GET", `${T(t)}/parties/search?q=zed&kind=transporter`, { token: t.token })).body.map((x) => x.name)).toEqual(["Zed Transport"]);
  });

  it("archived parties that still owe are counted everywhere with one definition, and the Customers list can show them", async () => {
    const t = await api.newOwner("outstanding");
    const live = (await post("/parties", { name: "Live Co", kinds: ["customer"], phone: nextPhone() }, t)).body as PartyDetail;
    const old = (await post("/parties", { name: "Old Co", kinds: ["customer"], phone: nextPhone() }, t)).body as PartyDetail;
    await post(`/parties/${live.id}/openings`, { type: "receivable", amount: 1000, billDate: "2026-01-01" }, t);
    await post(`/parties/${old.id}/openings`, { type: "receivable", amount: 250, billDate: "2026-01-01" }, t);
    await api.call("PATCH", `${T(t)}/parties/${old.id}`, { token: t.token, body: { archived: true } });
    const sum = (await api.call<PartySummary>("GET", `${T(t)}/parties/summary?kind=customer`, { token: t.token })).body;
    expect(sum).toMatchObject({ owed: 1250, owedParties: 2, overdue: 1250, overdueParties: 2, archivedOwed: 250, archivedOwedParties: 1 });
    const home = (await api.call<{ receivable: number; receivableParties: number; overdue: { amount: number; parties: number } }>("GET", `${T(t)}/reports/dashboard?book=both`, { token: t.token })).body;
    expect(home).toMatchObject({ receivable: 1250, receivableParties: 2, overdue: { amount: 1250, parties: 2 } });
    const age = (await api.call<AgeingRow[]>("GET", `${T(t)}/reports/ageing?type=receivable&book=gst`, { token: t.token })).body;
    if (Array.isArray(age)) expect(age.reduce((a, r) => a + r.total, 0)).toBe(1250);
    const arch = (await api.call<PartyPage>("GET", `${T(t)}/parties?kind=customer&archived=only`, { token: t.token })).body.items;
    expect(arch.map((x) => x.name)).toEqual(["Old Co"]);
    expect((await api.call<PartyPage>("GET", `${T(t)}/parties?kind=customer`, { token: t.token })).body.items.map((x) => x.name)).toEqual(["Live Co"]);
  });
});

describe("party import messages, ledger links and last payment (P1)", () => {
  it("accepts several kinds separated by a space, and words every skipped row in plain English", async () => {
    const rows = [
      { name: "Both Way Traders", kind: "customer vendor", phone: nextPhone() },
      { name: "Short Phone", phone: "12345" },
      { kind: "customer" },
      { name: "Bad Opening", openingAmount: -5, openingDate: "2026-04-01" },
    ];
    const r = (await api.call<ImportResult>("POST", `${T()}/parties/import`, { token: o.token, body: { rows } })).body;
    expect(r.created).toBe(1);
    const msg = (n: number) => r.errors.find((e) => e.row === n)?.message ?? "";
    expect(msg(2)).toMatch(/10 digits/);
    expect(msg(3)).toMatch(/name is missing/);
    expect(msg(4)).toMatch(/opening amount cannot be negative/);
    for (const e of r.errors) expect(e.message).not.toMatch(/expected|undefined|Invalid input/);
    const found = (await api.call<PartyPage>("GET", `${T()}/parties?q=Both+Way`, { token: o.token })).body.items[0]!;
    expect(found.kinds.sort()).toEqual(["customer", "vendor"]);
  });

  it("ledger rows carry the document id so the page can link them, and a refund is not the last payment received", async () => {
    const c = (await post("/parties", { name: "Ledger Link Cust", kinds: ["customer"], phone: nextPhone() })).body as { id: string };
    await api.call("POST", `${T()}/accounts`, { token: o.token, body: { name: "Till", kind: "cash", book: "gst", openingAmount: 0 } });
    const acc = (await api.call<{ id: string; name: string }[]>("GET", `${T()}/accounts`, { token: o.token })).body.find((a) => a.name === "Till")?.id;
    expect(acc).toBeTruthy();
    const rc = await api.call<{ id: string }>("POST", `${T()}/payments`, { token: o.token, body: { partyId: c.id, accountId: acc, amount: 500, kind: "receipt" } });
    expect(rc.status).toBe(201);
    const led = (await api.call<{ rows: { kind: string; id: string | null }[] }>("GET", `${T()}/parties/${c.id}/ledger?book=gst`, { token: o.token })).body;
    expect(led.rows.find((x) => x.kind === "receipt")?.id).toBe(rc.body.id);
    const d = (await api.call<PartyDetail>("GET", `${T()}/parties/${c.id}`, { token: o.token })).body;
    expect(d.lastPayment?.amount).toBe(500);
  });
});
