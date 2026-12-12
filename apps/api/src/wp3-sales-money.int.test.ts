import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { gstinCheckChar, type AccountInfo, type CommissionAgentDetail, type PartyDetail, type PaymentInfo, type SalesDoc } from "@dhagabook/shared";
import { bootApi, type TestApi } from "./testing/api";

let api: TestApi;
let o: Awaited<ReturnType<TestApi["newOwner"]>>;
const call = <R = any>(method: string, path: string, body?: unknown, headers: Record<string, string> = {}) => // eslint-disable-line @typescript-eslint/no-explicit-any
  api.app.inject({ method: method as "GET", url: `/teams/${o.teamId}${path}`, headers: { authorization: `Bearer ${o.token}`, ...headers }, ...(body ? { payload: body as object } : {}) }).then((r) => ({ status: r.statusCode, body: (r.body ? JSON.parse(r.body) : undefined) as R }));
const gstin = (b14: string) => b14 + gstinCheckChar(b14);
let godown: string, v: string, cash: string, transporter: string;
let ph = 9_400_000_000, n = 0;
const party = async (name: string, extra: object = {}) => (await call("POST", "/parties", { name: `${name} ${++ph}`, phone: String(ph), kinds: ["customer"], ...extra })).body.id as string;
const agent = (rate: number, name = "Agent") => party(name, { kinds: ["agent"], commissionRate: rate });
const line = (qty: number, rate: number) => ({ variantId: v, qty, rate, taxPct: 0 });
const invoice = async (partyId: string, qty: number, rate: number, extra: object = {}) => (await call<SalesDoc>("POST", "/sales/invoices", { partyId, godownId: godown, lines: [line(qty, rate)], ...extra })).body;
const receive = (partyId: string, amount: number, extra: object = {}) => call<PaymentInfo>("POST", "/payments", { partyId, accountId: cash, amount, ...extra }, { "idempotency-key": `wp3-${Date.now()}-${n++}-abcdefgh` });
const agentOf = async (a: string) => (await call<CommissionAgentDetail>("GET", `/commission/agents/${a}`)).body.agent;

beforeAll(async () => {
  api = await bootApi();
  o = await api.newOwner("wp3");
  const sizes = (await call("GET", "/masters/sizes")).body;
  godown = (await call("GET", "/masters/godowns")).body[0].id;
  const p = (await call("POST", "/products", { designNo: "W-1", name: "Cloth", sizeIds: [sizes[0].id] })).body;
  v = p.variants[0].id;
  await call("POST", "/stock/adjust", { godownId: godown, lines: [{ variantId: v, qty: 100000 }] });
  await call("POST", "/accounts", { name: "Cash", kind: "cash", book: "gst", openingAmount: 0 });
  cash = (await call("GET", "/accounts")).body.find((a: { name: string }) => a.name === "Cash").id;
  expect((await call("PUT", "/company", { legalName: "Aura Textiles", gstin: gstin("27AABCU9603R1Z"), address: "12 Ring Road", city: "Mumbai", state: "Maharashtra", pincode: "400003" })).status).toBe(200);
  transporter = (await call("POST", "/parties", { name: "Fast Transport", kinds: ["transporter"], phone: "9300000001" })).body.id;
});
afterAll(async () => { await api.app.close(); });

describe("sales-001: quotation and order keep place of supply, agent, terms, transporter, LR all the way to the invoice", () => {
  it("round-trips every header field and the invoice made from the order has them too", async () => {
    const a = await agent(4), c = await party("Cust");
    const q = (await call<SalesDoc>("POST", "/sales/docs", { kind: "quotation", partyId: c, lines: [line(10, 100)], placeOfSupply: "29", agentId: a, termsDays: 30, transporterId: transporter, lrNo: "LR-77" })).body;
    expect(q).toMatchObject({ placeOfSupply: "29", agentId: a, termsDays: 30, transporterId: transporter, lrNo: "LR-77", cgst: 0, sgst: 0 });
    expect(q.igst).toBeCloseTo(0, 2); // taxPct 0 here; the split is checked below with tax
    const order = (await call<SalesDoc>("POST", `/sales/docs/${q.id}/convert`, {}, { "idempotency-key": `wp3-c-${n++}-abcdefgh` })).body;
    expect(order).toMatchObject({ kind: "order", placeOfSupply: "29", agentId: a, termsDays: 30, transporterId: transporter, lrNo: "LR-77" });
    const inv = (await call<SalesDoc>("POST", `/sales/docs/${order.id}/convert`, { godownId: godown }, { "idempotency-key": `wp3-c-${n++}-abcdefgh` })).body;
    expect(inv).toMatchObject({ kind: "invoice", placeOfSupply: "29", agentId: a, termsDays: 30, transporterId: transporter, lrNo: "LR-77" });
    expect(inv.dueDate).toBe(new Date(Date.parse(inv.date) + 30 * 86400000).toISOString().slice(0, 10));
  });
  it("an inter-state quotation is taxed as IGST, and an edit keeps the fields", async () => {
    const c = await party("Far");
    const q = (await call<SalesDoc>("POST", "/sales/docs", { kind: "quotation", partyId: c, lines: [{ ...line(10, 100), taxPct: 5 }], placeOfSupply: "29" })).body;
    expect(q).toMatchObject({ igst: 50, cgst: 0, sgst: 0 });
    const e = (await call<SalesDoc>("PUT", `/sales/docs/${q.id}`, { partyId: c, lines: [{ ...line(20, 100), taxPct: 5 }], placeOfSupply: "29", termsDays: 15, lrNo: "L2" })).body;
    expect(e).toMatchObject({ placeOfSupply: "29", igst: 100, termsDays: 15, lrNo: "L2" });
  });
});

describe("link-001/002/003: the agent is stored on the document", () => {
  it("a Direct sale (agentId null) pays no commission even if the customer has an agent; an unset agent copies the customer's", async () => {
    const a = await agent(10), c = await party("WithAgent", { agentId: a });
    const direct = await invoice(c, 10, 100, { agentId: null });
    expect(direct.agentId).toBeNull();
    const copied = await invoice(c, 10, 100);
    expect(copied).toMatchObject({ agentId: a, agentCommissionPct: 10 });
    expect((await receive(c, 1000, { againstId: direct.id })).status).toBe(201);
    expect((await agentOf(a)).earned).toBe(0);
    expect((await receive(c, 1000, { againstId: copied.id })).status).toBe(201);
    expect((await agentOf(a)).earned).toBe(100);
    // the agent filter on the list matches exactly the invoices that paid him
    const list = (await call<{ items: { id: string }[] }>("GET", `/sales/docs?kind=invoice&agentId=${a}`)).body.items.map((i) => i.id);
    expect(list).toEqual([copied.id]);
    // a customer's later change of agent does not move an old invoice
    const b = await agent(5);
    await call("PATCH", `/parties/${c}`, { agentId: b });
    expect((await call<SalesDoc>("GET", `/sales/docs/${copied.id}`)).body.agentId).toBe(a);
  });
  it("an archived agent cannot be archived while customers use him, and a sale to his customer is Direct with a warning in the context", async () => {
    const a = await agent(3, "Retiring"), c = await party("His customer", { agentId: a });
    const r = await call("PATCH", `/parties/${a}`, { archived: true });
    expect(r.status).toBe(409);
    expect(r.body.message).toMatch(/still the agent of 1 customer/);
    await call("PATCH", `/parties/${c}`, { agentId: null });
    expect((await call("PATCH", `/parties/${a}`, { archived: true })).status).toBe(200);
    // customer re-pointed to an archived agent behind our back (old data): the form context drops him and names him
    const c2 = await party("Old data", { agentId: a });
    const ctx = (await call(`GET`, `/sales/party-context?partyId=${c2}`)).body;
    expect(ctx).toMatchObject({ agentId: null, archivedAgentName: expect.stringContaining("Retiring") });
    const inv = await invoice(c2, 1, 100); // does not fail: Direct
    expect(inv.agentId).toBeNull();
    expect((await call("POST", "/sales/invoices", { partyId: c2, godownId: godown, lines: [line(1, 100)], agentId: a })).status).toBe(400);
  });
});

describe("flow-016: undoing one sale keeps a receipt that also paid other bills", () => {
  it("only this invoice is un-allocated; the receipt and the other bill stay, commission only for this sale is taken back", async () => {
    const a = await agent(10), c = await party("Shared", { agentId: a });
    const i1 = await invoice(c, 10, 100), i2 = await invoice(c, 10, 100); // 1000 each
    const r = (await receive(c, 1500, { againstId: i1.id })).body;
    expect(r.allocations.map((x) => x.amount)).toEqual([1000]);
    expect(r.advanceLeft).toBe(500);
    // second invoice paid from the advance of the same receipt
    await call("POST", `/parties/${c}/apply-advance`);
    expect((await call<PaymentInfo>("GET", `/payments/${r.id}`)).body.allocations.map((x) => x.amount).sort((p, q) => q - p)).toEqual([1000, 500]);
    expect((await agentOf(a)).earned).toBe(150);
    const plan = (await call<{ items: { number: string }[]; stays?: { number: string; text: string }[] }>("GET", `/sales/docs/${i2.id}/undo-check`)).body;
    expect(plan.items.map((x) => x.number)).toEqual([i2.number]);
    expect(plan.stays?.[0]?.number).toBe(r.number);
    expect(plan.stays?.[0]?.text).toMatch(/not cancelled/);
    expect((await call("POST", `/sales/docs/${i2.id}/undo`, { reason: "Wrong party" })).status).toBe(200);
    const after = (await call<PaymentInfo>("GET", `/payments/${r.id}`)).body;
    expect(after.status).toBe("confirmed");
    expect(after.allocations.map((x) => x.amount)).toEqual([1000]);
    expect(after.advanceLeft).toBe(500);
    expect((await call<SalesDoc>("GET", `/sales/docs/${i1.id}`)).body.outstanding).toBe(0);
    expect((await call<SalesDoc>("GET", `/sales/docs/${i2.id}`)).body.status).toBe("cancelled");
    expect(await agentOf(a)).toMatchObject({ earned: 150, reversed: 50 }); // the 50 earned on the cancelled invoice is taken back, the 100 on i1 stays
  });
});

describe("mna-016 / sales-004: money beyond the chosen invoice never lands silently elsewhere", () => {
  it("receiving 500 against a 378 invoice keeps the rest as advance; 'oldest' settles older dues on request", async () => {
    const c = await party("Over");
    const old = await invoice(c, 1, 122), cur = await invoice(c, 1, 378);
    const r = (await receive(c, 500, { againstId: cur.id })).body;
    expect(r.allocations.map((x) => x.amount)).toEqual([378]);
    expect(r.advanceLeft).toBe(122);
    expect((await call<SalesDoc>("GET", `/sales/docs/${old.id}`)).body.outstanding).toBe(122);
    const c2 = await party("OverOldest");
    const old2 = await invoice(c2, 1, 122), cur2 = await invoice(c2, 1, 378);
    const r2 = (await receive(c2, 500, { againstId: cur2.id, rest: "oldest" })).body;
    expect(r2.allocations.map((x) => [x.ref, x.amount]).sort()).toEqual([[cur2.number, 378], [old2.number, 122]].sort());
    expect(r2.advanceLeft).toBe(0);
  });
});

describe("link-022 / mnc-021: opening balance", () => {
  it("cannot be lowered below what was received, keeps its date on a re-save, and the header equals the ledger", async () => {
    const c = await party("Opening", { opening: { amount: 5000, type: "receivable", book: "gst", billDate: "2025-04-01" } });
    expect((await receive(c, 2000)).status).toBe(201);
    const low = await call("PATCH", `/parties/${c}`, { opening: { amount: 1000, type: "receivable", book: "gst" } });
    expect(low.status).toBe(409);
    expect(low.body.message).toMatch(/already been received/);
    const same = await call<PartyDetail>("PATCH", `/parties/${c}`, { name: "Opening renamed", opening: { amount: 5000, type: "receivable", book: "gst" } });
    expect(same.status).toBe(200);
    expect(same.body.openings[0]).toMatchObject({ billDate: "2025-04-01", amount: 5000, settled: 2000 });
    expect(same.body.receivable).toBe(5000);
    expect((await call("PATCH", `/parties/${c}`, { opening: { amount: 2000, type: "receivable", book: "gst" } })).status).toBe(200);
    const led = (await call<{ closing: number }>("GET", `/parties/${c}/ledger?book=gst`)).body;
    const det = (await call<{ owes: number }>("GET", `/parties/${c}`)).body;
    expect(led.closing).toBe(0);
    expect(det.owes).toBe(0);
    expect((await call("PATCH", `/parties/${c}`, { opening: { amount: 0, type: "receivable", book: "gst" } })).status).toBe(409);
  });
});

describe("mnc-041: renaming or archiving a cash/bank account keeps its opening balance", () => {
  it("a name-only change does not touch the opening amount", async () => {
    const created = (await call<AccountInfo[]>("POST", "/accounts", { name: "Petty", kind: "cash", book: "gst", openingAmount: 300 })).body;
    const id = created.find((a) => a.name === "Petty")!.id;
    const r = await call<AccountInfo[]>("PATCH", `/accounts/${id}`, { name: "Petty 2" });
    expect(r.status).toBe(200);
    expect(r.body.find((a) => a.id === id)).toMatchObject({ name: "Petty 2", openingAmount: 300, book: "gst" });
    const bal = (await call<{ id: string; balance: number }[]>("GET", "/accounts/balances")).body.find((a) => a.id === id)!;
    expect(bal.balance).toBe(300);
    const arch = await call<AccountInfo[]>("PATCH", `/accounts/${id}`, { archived: true });
    expect(arch.body.find((a) => a.id === id)).toMatchObject({ archived: true, openingAmount: 300 });
  });
});
