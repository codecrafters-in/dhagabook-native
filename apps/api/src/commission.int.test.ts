import { afterAll, beforeAll, describe, expect, it } from "vitest";
import type { CommissionAgentDetail, CommissionStatement } from "@dhagabook/shared";
import { bootApi, type TestApi } from "./testing/api";

let api: TestApi;
let o: Awaited<ReturnType<TestApi["newOwner"]>>;
let godown: string, cash: string, catId: string;
const v: string[] = [], prodIds: string[] = [];
let ph = 7_100_000_000, n = 0;
const base = () => `/teams/${o.teamId}`;
const call = <R = any>(method: string, path: string, body?: unknown, headers: Record<string, string> = {}) => // eslint-disable-line @typescript-eslint/no-explicit-any
  api.app.inject({ method: method as "GET", url: `${base()}${path}`, headers: { authorization: `Bearer ${o.token}`, ...headers }, ...(body ? { payload: body as object } : {}) }).then((r) => ({ status: r.statusCode, body: (r.body ? JSON.parse(r.body) : undefined) as R }));
const party = async (name: string, extra: object = {}) => (await call("POST", "/parties", { name: `${name} ${++ph}`, phone: String(ph), kinds: ["customer"], ...extra })).body.id as string;
const agent = (rate: number, name = "Agent") => party(name, { kinds: ["agent"], commissionRate: rate });
const invoice = async (cust: string, lines: { i: number; qty: number; rate: number }[]) => (await call("POST", "/sales/invoices", { partyId: cust, godownId: godown, lines: lines.map((l) => ({ variantId: v[l.i], qty: l.qty, rate: l.rate, taxPct: 0 })) }, { "idempotency-key": `inv-${Date.now()}-${n++}-abcdefgh` })).body;
const receive = (partyId: string, amount: number, extra: object = {}) => call("POST", "/payments", { partyId, accountId: cash, amount, ...extra }, { "idempotency-key": `rc-${Date.now()}-${n++}-abcdefgh` });
const detail = async (a: string) => (await call<CommissionAgentDetail>("GET", `/commission/agents/${a}`)).body;
const stmt = async (a: string, q = "from=2000-01-01&to=2099-12-31") => (await call<CommissionStatement>("GET", `/commission/agents/${a}/statement?${q}`)).body;

beforeAll(async () => {
  api = await bootApi();
  o = await api.newOwner("comm");
  const sizes = (await call("GET", "/masters/sizes")).body;
  godown = (await call("GET", "/masters/godowns")).body[0].id;
  catId = (await call("POST", "/categories", { name: "Sarees" })).body.id;
  for (const [i, c] of [[0, catId], [1, null]] as const) {
    const p = (await call("POST", "/products", { designNo: `C-${i}`, name: `Item ${i}`, sizeIds: [sizes[0].id], ...(c ? { categoryId: c } : {}) })).body;
    prodIds.push(p.id); v.push(p.variants[0].id);
    await call("POST", "/stock/adjust", { godownId: godown, lines: [{ variantId: p.variants[0].id, qty: 1000 }] });
  }
  await call("POST", "/accounts", { name: "Cash", kind: "cash", book: "gst", openingAmount: 0 });
  cash = (await call("GET", "/accounts")).body.find((a: { name: string }) => a.name === "Cash").id;
});
afterAll(async () => { await api.app.close(); });

describe("commission is earned as the customer pays", () => {
  it("is paid on the value before GST, not on the tax part of the receipt", async () => {
    const a = await agent(2), c = await party("Taxed", { agentId: a });
    await call("POST", "/sales/invoices", { partyId: c, godownId: godown, lines: [{ variantId: v[1], qty: 10, rate: 1000, taxPct: 5 }] }, { "idempotency-key": `inv-tax-${Date.now()}-abcdefghij` });
    await receive(c, 10500); // 10,000 + 5% GST
    expect((await detail(a)).agent.earned).toBe(200); // 2% of 10,000, not of 10,500
  });

  it("every statement row of an earning carries the invoice it came from (link-002)", async () => {
    const a = await agent(10), c = await party("Linked", { agentId: a });
    const inv = await invoice(c, [{ i: 1, qty: 1, rate: 1000 }]);
    await receive(c, 500);
    const rows = (await stmt(a)).rows.filter((r) => r.kind === "earned");
    expect(rows).toHaveLength(1);
    expect(rows[0]!.invoiceId).toBe(inv.id);
  });

  it("partial payments earn on the cash applied, nothing before any payment", async () => {
    const a = await agent(5), c = await party("Cust", { agentId: a });
    await invoice(c, [{ i: 1, qty: 10, rate: 1000 }]); // 10,000
    expect((await detail(a)).agent.earned).toBe(0);
    await receive(c, 4000);
    expect((await detail(a)).agent).toMatchObject({ earned: 200, due: 200 });
    await receive(c, 6000);
    expect((await detail(a)).agent).toMatchObject({ earned: 500, due: 500 });
    const s = await stmt(a);
    expect(s.rows.filter((r) => r.kind === "earned").map((r) => r.amount)).toEqual([200, 300]);
  });

  it("a deduction (kasar) settles the bill but earns nothing on the deducted part", async () => {
    const a = await agent(10), c = await party("Kasar", { agentId: a });
    await invoice(c, [{ i: 1, qty: 10, rate: 1000 }]);
    const r = await receive(c, 9500, { deduction: 500, deductionKind: "kasar" });
    expect(r.status).toBe(201);
    expect((await detail(a)).agent.earned).toBe(950);
  });

  it("rules: product beats category beats customer beats the agent's default", async () => {
    const a = await agent(2), c = await party("Rules", { agentId: a });
    expect((await call("POST", `/commission/agents/${a}/rules`, { scope: "customer", targetId: c, rate: 4 })).status).toBe(201);
    await invoice(c, [{ i: 1, qty: 10, rate: 1000 }]);
    await receive(c, 10000);
    expect((await detail(a)).agent.earned).toBe(400); // customer rule over default 2
    await call("POST", `/commission/agents/${a}/rules`, { scope: "category", targetId: catId, rate: 6 });
    await call("POST", `/commission/agents/${a}/rules`, { scope: "product", targetId: prodIds[0], rate: 10 });
    await invoice(c, [{ i: 0, qty: 10, rate: 1000 }]); // product rule 10%
    await receive(c, 10000);
    expect((await detail(a)).agent.earned).toBe(1400);
    await call("POST", `/commission/agents/${a}/rules`, { scope: "product", targetId: prodIds[0], rate: 8 }); // update, not duplicate
    const d = await detail(a);
    expect(d.rules.map((r) => [r.scope, r.rate]).sort()).toEqual([["category", 6], ["customer", 4], ["product", 8]]);
    expect(d.rules.find((r) => r.scope === "product")!.targetName).toBe("Item 0");
    await call("DELETE", `/commission/rules/${d.rules.find((r) => r.scope === "product")!.id}`);
    expect((await detail(a)).rules).toHaveLength(2);
  });

  it("a mixed invoice blends the rates by line value", async () => {
    const a = await agent(0), c = await party("Mixed", { agentId: a });
    await call("POST", `/commission/agents/${a}/rules`, { scope: "product", targetId: prodIds[0], rate: 10 });
    await invoice(c, [{ i: 0, qty: 5, rate: 1000 }, { i: 1, qty: 5, rate: 1000 }]); // 5000 at 10% + 5000 at 0%
    await receive(c, 10000);
    expect((await detail(a)).agent.earned).toBe(500);
  });

  it("customers without an agent earn nobody anything", async () => {
    const c = await party("Nobody");
    await invoice(c, [{ i: 1, qty: 1, rate: 1000 }]);
    expect((await receive(c, 1000)).status).toBe(201);
  });
});

describe("reversals", () => {
  it("a credit note on cash already received takes commission back; one on an unpaid balance does not", async () => {
    const a = await agent(5), c = await party("CN", { agentId: a });
    const inv = await invoice(c, [{ i: 1, qty: 10, rate: 1000 }]);
    await receive(c, 10000);
    expect((await detail(a)).agent.earned).toBe(500);
    expect((await call("POST", `/sales/docs/${inv.id}/credit-note`, { reason: "returned", lines: [{ variantId: v[1], qty: 2 }] })).status).toBe(201);
    expect((await detail(a)).agent).toMatchObject({ earned: 500, reversed: 100, due: 400 });
    expect((await stmt(a)).rows.map((r) => [r.kind, r.amount])).toEqual([["earned", 500], ["reversed", -100]]);

    const c2 = await party("CN2", { agentId: a });
    const inv2 = await invoice(c2, [{ i: 1, qty: 10, rate: 1000 }]);
    await receive(c2, 4000); // earns 200; 6000 unpaid
    await call("POST", `/sales/docs/${inv2.id}/credit-note`, { reason: "returned", lines: [{ variantId: v[1], qty: 2 }] }); // 2000 off the unpaid part
    expect((await detail(a)).agent.reversed).toBe(100);
    await receive(c2, 4000); // 8000 net, all paid: earns on the remaining 4000
    expect((await detail(a)).agent.earned).toBe(500 + 200 + 200);
  });

  it("cancelling a receipt reverses what it earned", async () => {
    const a = await agent(5), c = await party("Cancel", { agentId: a });
    await invoice(c, [{ i: 1, qty: 10, rate: 1000 }]);
    const r = await receive(c, 10000);
    await call("POST", `/payments/${r.body.id}/cancel`, { reason: "wrong" });
    expect((await detail(a)).agent).toMatchObject({ earned: 500, reversed: 500, due: 0 });
  });
});

describe("payouts and statement", () => {
  it("a payout reduces due, cannot exceed it, and cancelling restores it; the statement splits by period", async () => {
    const a = await agent(5), c = await party("Pay", { agentId: a });
    await invoice(c, [{ i: 1, qty: 10, rate: 1000 }]);
    await receive(c, 10000, { date: "2026-03-10" });
    expect((await call("POST", `/commission/agents/${a}/payouts`, { amount: 600 })).status).toBe(400);
    const p = await call("POST", `/commission/agents/${a}/payouts`, { amount: 200, date: "2026-04-05", mode: "bank", reference: "UTR1" });
    expect(p.status).toBe(201);
    expect((await detail(a)).agent).toMatchObject({ earned: 500, paid: 200, due: 300 });
    const apr = await stmt(a, "from=2026-04-01&to=2026-04-30");
    expect(apr).toMatchObject({ opening: 500, earned: 0, reversed: 0, paid: 200, due: 300 });
    expect(apr.rows).toHaveLength(1);
    const mar = await stmt(a, "from=2026-03-01&to=2026-03-31");
    expect(mar).toMatchObject({ opening: 0, earned: 500, paid: 0, due: 500 });
    expect((await call("POST", `/commission/payouts/${p.body.id}/cancel`)).status).toBe(204);
    expect((await detail(a)).agent.due).toBe(500);
    expect((await call("POST", `/commission/payouts/${p.body.id}/cancel`)).status).toBe(409);
  });

  it("profit and loss counts commission earned but not paid yet as an expense", async () => {
    const a = await agent(5), c = await party("PL", { agentId: a });
    await invoice(c, [{ i: 1, qty: 10, rate: 1000 }]);
    await receive(c, 10000, { date: "2026-02-10" });
    const feb = (await call("GET", "/reports/profit-loss?book=both&from=2026-02-01&to=2026-02-28")).body;
    const row = feb.expenses.find((e: { category: string }) => e.category === "Agent commission earned, not paid yet");
    expect(row.amount).toBeGreaterThanOrEqual(500);
    expect(feb.expensesTotal).toBeGreaterThanOrEqual(500);
  });

  it("the list totals and permissions", async () => {
    const list = (await call("GET", "/commission/agents")).body;
    expect(list.rows.length).toBe(list.agents);
    expect(list.due).toBeCloseTo(list.rows.reduce((s: number, r: { due: number }) => s + r.due, 0));
    const staff = await api.joinTeam(o, "commstaff");
    const as = (m: string, p: string, b?: unknown) => api.call(m, `${base()}${p}`, { token: staff.token, body: b });
    expect((await as("GET", "/commission/agents")).status).toBe(200);
    const a = await agent(1);
    expect((await as("POST", `/commission/agents/${a}/payouts`, { amount: 1 })).status).toBe(403);
    expect((await as("POST", `/commission/agents/${a}/rules`, { scope: "category", targetId: catId, rate: 1 })).status).toBe(403);
  });
});

describe("deleting an agent lists the real blockers", () => {
  it("names the customers, rules and commission that still use him", async () => {
    const a = await agent(3), c = await party("Tied cust", { agentId: a });
    await call("POST", `/commission/agents/${a}/rules`, { scope: "customer", targetId: c, rate: 4 });
    const chk = (await call<{ blockers: { text: string }[] }>("GET", `/parties/${a}/delete-check`)).body;
    const text = chk.blockers.map((b) => b.text).join(" | ");
    expect(text).toMatch(/has this party as the agent/);
    expect(text).toMatch(/commission rule/);
  });
});

describe("a commission payout comes out of an account", () => {
  it("books an expense against the chosen account and gives it back when cancelled", async () => {
    const a = await agent(10), c = await party("Payout cust", { agentId: a });
    await invoice(c, [{ i: 1, qty: 10, rate: 1000 }]);
    await receive(c, 10000); // 1,000 commission
    const bal = async () => (await call<{ id: string; balance: number }[]>("GET", "/accounts/balances")).body.find((x) => x.id === cash)!.balance;
    const before = await bal();
    const p = await call("POST", `/commission/agents/${a}/payouts`, { amount: 400, mode: "cash", accountId: cash });
    expect(p.status).toBe(201);
    expect(await bal()).toBe(before - 400);
    const exp = (await call<{ items: { category: string; amount: number }[] }>("GET", "/expenses-report")).body;
    expect(exp.items.some((e) => e.category === "Agent commission" && e.amount === 400)).toBe(true);
    await call("POST", `/commission/payouts/${p.body.id}/cancel`);
    expect(await bal()).toBe(before);
  });
});
