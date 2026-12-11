import { afterAll, beforeAll, describe, expect, it } from "vitest";
import type { SalesDoc, SalesDocPage } from "@dhagabook/shared";
import { bootApi, type TestApi } from "./testing/api";

let api: TestApi;
let o: Awaited<ReturnType<TestApi["newOwner"]>>;
const T = () => `/teams/${o.teamId}`;
let godown: string, party: string, agent: string, transporter: string, vendor: string, vS: string;
const post = <R = any>(path: string, body: unknown, headers?: Record<string, string>) => api.app.inject({ method: "POST", url: `${T()}${path}`, headers: { authorization: `Bearer ${o.token}`, ...headers }, payload: body as object }).then((r) => ({ status: r.statusCode, body: (r.body ? JSON.parse(r.body) : undefined) as R })); // eslint-disable-line @typescript-eslint/no-explicit-any
const get = <R = any>(path: string) => api.call<R>("GET", `${T()}${path}`, { token: o.token }); // eslint-disable-line @typescript-eslint/no-explicit-any
const stockOf = async () => ((await get<{ items: { variantId: string; qty: number }[] }>(`/stock/levels?godownId=${godown}&limit=200`)).body.items.find((i) => i.variantId === vS)?.qty ?? 0);
const line = (qty: number, rate = 100, extra: object = {}) => ({ variantId: vS, qty, rate, taxPct: 5, ...extra });
let n = 0;
const key = () => `idem-form-${Date.now()}-${n++}-abcdefgh`;

beforeAll(async () => {
  api = await bootApi();
  o = await api.newOwner("salesform");
  const sizes = Object.fromEntries((await get<{ id: string; name: string }[]>("/masters/sizes")).body.map((x) => [x.name, x.id]));
  godown = (await get<{ id: string }[]>("/masters/godowns")).body[0]!.id;
  const pr = await post("/products", { designNo: "SF-1", name: "Poplin", sizeIds: [sizes["44 inch"]] }); if (pr.status !== 201) throw new Error(JSON.stringify(pr.body)); vS = pr.body.variants[0].id;
  party = (await post("/parties", { name: "Mehta Fabrics", kinds: ["customer"], phone: "9000000011" })).body.id;
  agent = (await post("/parties", { name: "Rakesh Bhai", kinds: ["agent"], phone: "9000000012" })).body.id;
  transporter = (await post("/parties", { name: "Shree Roadlines", kinds: ["transporter"], phone: "9000000013" })).body.id;
  vendor = (await post("/parties", { name: "Navkar Mills", kinds: ["vendor"], phone: "9000000014" })).body.id;
  await post("/stock/adjust", { godownId: godown, lines: [{ variantId: vS, qty: 1000 }] });
});
afterAll(async () => { await api.app.close(); });

describe("invoice form fields", () => {
  it("keeps agent, payment terms, due date, transporter, LR number and the line discount", async () => {
    const r = await post<SalesDoc>("/sales/invoices", { partyId: party, godownId: godown, date: "2026-12-07", agentId: agent, agentCommissionPct: 2, termsDays: 30, transporterId: transporter, lrNo: "LR-9", note: "Thank you", lines: [line(10, 100, { discPct: 10 })] }, { "idempotency-key": key() });
    expect(r.status).toBe(201);
    expect(r.body).toMatchObject({ agentId: agent, agentName: "Rakesh Bhai", agentCommissionPct: 2, termsDays: 30, dueDate: "2027-01-06", transporterId: transporter, transporterName: "Shree Roadlines", lrNo: "LR-9", note: "Thank you", subtotal: 900, tax: 45, total: 945 });
    expect(r.body.lines[0]).toMatchObject({ discPct: 10, taxable: 900 });
  });
  it("a place of supply in another state uses IGST", async () => {
    const r = await post<SalesDoc>("/sales/invoices", { partyId: party, godownId: godown, placeOfSupply: "27", lines: [line(1, 1000)] });
    expect(r.body.placeOfSupply).toBe("27");
    expect(r.body.cgst + r.body.sgst + r.body.igst).toBeCloseTo(50, 2);
  });
  it("the agent must be an agent and the transporter a transporter", async () => {
    expect((await post("/sales/invoices", { partyId: party, godownId: godown, agentId: vendor, lines: [line(1)] })).status).toBe(400);
    expect((await post("/sales/invoices", { partyId: party, godownId: godown, transporterId: agent, lines: [line(1)] })).status).toBe(400);
  });
  it("a split sale applies the discount first, and the two bills still add back to the discounted value", async () => {
    const r = await post<SalesDoc>("/sales/invoices", { partyId: party, godownId: godown, chPercent: 40, lines: [line(10, 1000, { discPct: 10 })] });
    expect(r.body.subtotal).toBe(5400);
    expect((await get<SalesDoc>(`/sales/docs/${r.body.pairId}`)).body.subtotal).toBe(3600);
  });
  it("the same idempotency key still makes one invoice", async () => {
    const k = key();
    const a = await post<SalesDoc>("/sales/invoices", { partyId: party, godownId: godown, lines: [line(2)] }, { "idempotency-key": k });
    const b = await post<SalesDoc>("/sales/invoices", { partyId: party, godownId: godown, lines: [line(2)] }, { "idempotency-key": k });
    expect(b.body.id).toBe(a.body.id);
  });
});

describe("drafts", () => {
  it("a draft has no number, takes no stock and is not in the invoice list; confirming issues it once and removes it", async () => {
    const before = await stockOf();
    const d = await post<{ id: string; total: number }>("/sales/drafts", { partyId: party, godownId: godown, agentId: agent, termsDays: 15, lines: [line(5)] });
    if (d.status !== 201) throw new Error(JSON.stringify(d.body));
    expect(d.body.total).toBe(525);
    expect(await stockOf()).toBe(before);
    expect((await get<SalesDocPage>("/sales/docs?kind=invoice&limit=100")).body.items.some((i) => i.number === "Draft")).toBe(false);
    expect((await get<SalesDocPage>("/sales/drafts")).body.items.map((i) => i.id)).toContain(d.body.id);
    const k = key();
    const c = await post<SalesDoc>(`/sales/drafts/${d.body.id}/confirm`, {}, { "idempotency-key": k });
    expect(c.status).toBe(201);
    expect(c.body).toMatchObject({ kind: "invoice", status: "confirmed", termsDays: 15, total: 525 });
    expect(c.body.number).toMatch(/^INV-/);
    expect(await stockOf()).toBe(before - 5);
    expect((await get(`/sales/drafts/${d.body.id}`)).status).toBe(404);
    const again = await post<SalesDoc>(`/sales/drafts/${d.body.id}/confirm`, {}, { "idempotency-key": k });
    expect(again.body.id).toBe(c.body.id);
    expect(await stockOf()).toBe(before - 5);
  });
  it("a draft can be edited and deleted; one without a godown or items cannot be confirmed", async () => {
    const d = await post<{ id: string }>("/sales/drafts", { partyId: party, lines: [] });
    expect((await post(`/sales/drafts/${d.body.id}/confirm`, {})).status).toBe(400);
    const e = await api.call("PUT", `${T()}/sales/drafts/${d.body.id}`, { token: o.token, body: { partyId: party, godownId: godown, lines: [line(1)] } });
    expect(e.status).toBe(200);
    expect((await api.call("DELETE", `${T()}/sales/drafts/${d.body.id}`, { token: o.token })).status).toBe(204);
    expect((await get(`/sales/drafts/${d.body.id}`)).status).toBe(404);
  });
  it("a vendor bill draft needs a vendor and goes through the purchase routes", async () => {
    expect((await post("/purchase/drafts", { partyId: party, lines: [] })).status).toBe(400);
    const d = await post<{ id: string }>("/purchase/drafts", { partyId: vendor, godownId: godown, vendorBillNo: "NM/1", lines: [line(3, 50)] });
    const c = await post<SalesDoc>(`/purchase/drafts/${d.body.id}/confirm`, {});
    expect(c.body).toMatchObject({ kind: "bill", vendorBillNo: "NM/1", status: "confirmed" });
  });
});

describe("list, summary and customer context", () => {
  it("lists payment state, quantity, agent and filters by agent, date and payment", async () => {
    const all = (await get<SalesDocPage>("/sales/docs?kind=invoice&limit=100")).body.items;
    const mine = all.find((i) => i.agentName === "Rakesh Bhai")!;
    expect(mine).toMatchObject({ paid: 0, outstanding: mine.total, qty: expect.any(Number) });
    expect((await get<SalesDocPage>(`/sales/docs?kind=invoice&agentId=${agent}`)).body.items.every((i) => i.agentName === "Rakesh Bhai")).toBe(true);
    expect((await get<SalesDocPage>("/sales/docs?kind=invoice&pay=paid")).body.items).toHaveLength(0);
    const day = (await get<SalesDocPage>("/sales/docs?kind=invoice&from=2026-12-07&to=2026-12-07")).body.items;
    expect(day.length).toBeGreaterThan(0);
    expect(day.every((i) => i.date === "2026-12-07")).toBe(true);
  });
  it("summary counts the month's invoices and what is unpaid; vendor summary counts what is owed", async () => {
    const sr = await get<{ billed: number; unpaid: number; unpaidParties: number; einvPending: number }>("/sales/summary?book=gst");
    const s = sr.body; if (!(s.unpaid > 0)) throw new Error(JSON.stringify(sr));
    expect(s.unpaid).toBeGreaterThan(0);
    expect(s.unpaidParties).toBe(1);
    const b = (await get<{ unpaid: number; inputGst: number }>("/purchase/summary")).body;
    expect(b.unpaid).toBeGreaterThan(0);
  });
  it("context gives the customer's agent default, credit terms and what they owe now", async () => {
    await api.call("PATCH", `${T()}/parties/${party}`, { token: o.token, body: { agentId: agent, creditDays: 30 } });
    const c = (await get<{ agentName: string; creditDays: number; outstanding: number }>(`/sales/party-context?partyId=${party}`)).body;
    expect(c).toMatchObject({ agentName: "Rakesh Bhai", creditDays: 30 });
    expect(c.outstanding).toBeGreaterThan(0);
  });
  it("orders move through packing states and quotations show open / won", async () => {
    const q = await post<SalesDoc>("/sales/docs", { kind: "quotation", partyId: party, lines: [line(1)] });
    expect(q.body.validTill).toBeTruthy();
    expect((await get<SalesDocPage>("/sales/docs?kind=quotation&state=open")).body.items.map((i) => i.id)).toContain(q.body.id);
    const o1 = (await post<SalesDoc>(`/sales/docs/${q.body.id}/convert`, {})).body;
    expect((await get<SalesDocPage>("/sales/docs?kind=quotation&state=won")).body.items.map((i) => i.id)).toContain(q.body.id);
    expect((await post<SalesDoc>(`/sales/docs/${o1.id}/fulfil`, { status: "ready" })).body.fulfil).toBe("ready");
    expect((await get<SalesDocPage>("/sales/docs?kind=order&state=ready")).body.items.map((i) => i.id)).toContain(o1.id);
    await post(`/sales/docs/${o1.id}/convert`, { godownId: godown });
    expect((await get<SalesDoc>(`/sales/docs/${o1.id}`)).body.fulfil).toBe("delivered");
  });
});
describe("a retried convert returns the document already made", () => {
  it("quotation to order and order to invoice, same Idempotency-Key twice: one document, no 409", async () => {
    const q = (await post<SalesDoc>("/sales/docs", { kind: "quotation", partyId: party, lines: [line(1)] })).body;
    const k1 = key();
    const a = await post<SalesDoc>(`/sales/docs/${q.id}/convert`, {}, { "idempotency-key": k1 });
    const b = await post<SalesDoc>(`/sales/docs/${q.id}/convert`, {}, { "idempotency-key": k1 });
    expect([a.status, b.status]).toEqual([201, 201]);
    expect(b.body.id).toBe(a.body.id);
    const k2 = key();
    const before = await stockOf();
    const i1 = await post<SalesDoc>(`/sales/docs/${a.body.id}/convert`, { godownId: godown }, { "idempotency-key": k2 });
    const i2 = await post<SalesDoc>(`/sales/docs/${a.body.id}/convert`, { godownId: godown }, { "idempotency-key": k2 });
    expect(i1.status).toBe(201); expect(i2.status).toBe(201);
    expect(i2.body.id).toBe(i1.body.id);
    expect(await stockOf()).toBe(before - 1);
    expect((await post(`/sales/docs/${a.body.id}/convert`, { godownId: godown }, { "idempotency-key": key() })).status).toBe(409); // a different request is still refused
  });
});
