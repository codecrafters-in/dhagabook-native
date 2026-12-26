import { afterAll, beforeAll, describe, expect, it } from "vitest";
import type { AgeingRow, DashboardData, LedgerRow, OpenBill, PaymentInfo, SalesDoc } from "@dhagabook/shared";
import { bootApi, type TestApi } from "./testing/api";

let api: TestApi;
let o: Awaited<ReturnType<TestApi["newOwner"]>>;
const T = () => `/teams/${o.teamId}`;
type Named = { id: string; name: string };
let godown: string, vS: string, vendor: string, cash: string, customer: string;
const today = new Date().toLocaleDateString("en-CA", { timeZone: "Asia/Kolkata" });
let n = 0;
const key = () => `pur-${Date.now()}-${n++}-abcdefgh`;
const post = <R = any>(path: string, body: unknown, t: { token: string } = o, headers?: Record<string, string>) => api.app.inject({ method: "POST", url: `${T()}${path}`, headers: { authorization: `Bearer ${t.token}`, ...headers }, payload: (body ?? {}) as object }).then((r) => ({ status: r.statusCode, body: (r.body ? JSON.parse(r.body) : undefined) as R })); // eslint-disable-line @typescript-eslint/no-explicit-any
const get = <R = any>(path: string, t: { token: string } = o) => api.call<R>("GET", `${T()}${path}`, { token: t.token }); // eslint-disable-line @typescript-eslint/no-explicit-any
const stockOf = async () => ((await get<{ items: { variantId: string; qty: number }[] }>(`/stock/levels?godownId=${godown}&limit=200`)).body.items.find((i) => i.variantId === vS)?.qty ?? 0);
let billNo = 0; // the same vendor bill number twice is refused, so each bill gets its own (the first is V-1)
const bill = (qty: number, rate = 500, taxPct = 12, extra: object = {}) => post<SalesDoc>("/purchase/bills", { partyId: vendor, godownId: godown, vendorBillNo: `V-${++billNo}`, lines: [{ variantId: vS, qty, rate, taxPct }], ...extra }, o, { "idempotency-key": key() });

beforeAll(async () => {
  api = await bootApi();
  o = await api.newOwner("purch");
  const sizes = Object.fromEntries((await get<Named[]>("/masters/sizes")).body.map((x) => [x.name, x.id]));
  godown = (await get<Named[]>("/masters/godowns")).body[0]!.id;
  vS = (await post("/products", { designNo: "K-1", name: "Kurta", sizeIds: [sizes["44 inch"]] })).body.variants[0].id;
  vendor = (await post("/parties", { name: "Surat Mills", kinds: ["vendor"], phone: "9400000001" })).body.id;
  customer = (await post("/parties", { name: "A customer", kinds: ["customer"], phone: "9400000002" })).body.id;
  await post("/accounts", { name: "Cash", kind: "cash", book: "gst", openingAmount: 100000 });
  await post("/accounts", { name: "CH cash", kind: "cash", book: "ch", openingAmount: 100000 });
  cash = (await get<{ id: string; name: string }[]>("/accounts")).body.find((a) => a.name === "Cash")!.id;
});
afterAll(async () => { await api.app.close(); });

describe("purchase bill (S10)", () => {
  it("a GST bill takes the stock in, numbers itself, carries the supplier's bill number, and needs a supplier", async () => {
    const r = await bill(10);
    expect(r.status).toBe(201);
    expect(r.body).toMatchObject({ kind: "bill", book: "gst", subtotal: 5000, tax: 600, total: 5600 });
    expect(r.body.number).toMatch(/^PB-/);
    expect(r.body.vendorBillNo).toBe("V-1");
    expect(await stockOf()).toBe(10);
    expect((await post("/purchase/bills", { partyId: customer, godownId: godown, lines: [{ variantId: vS, qty: 1, rate: 1, taxPct: 0 }] })).status).toBe(400);
    const clerk = await api.joinTeam(o, "pclerk", "salesperson");
    expect((await post("/purchase/bills", { partyId: vendor, godownId: godown, lines: [{ variantId: vS, qty: 1, rate: 1, taxPct: 0 }] }, clerk)).status).toBe(403);
  });

  it("a split purchase makes a GST bill and a CH bill in step, stock in once; the same key makes one bill", async () => {
    const before = await stockOf(), k = key();
    const rs = await Promise.all(Array.from({ length: 3 }, () => post<SalesDoc>("/purchase/bills", { partyId: vendor, godownId: godown, chPercent: 40, lines: [{ variantId: vS, qty: 10, rate: 1000, taxPct: 5 }] }, o, { "idempotency-key": k })));
    expect(new Set(rs.map((r) => r.body.id)).size).toBe(1);
    expect(rs[0]!.body).toMatchObject({ subtotal: 6000, tax: 300, total: 6300 });
    const ch = (await get<SalesDoc>(`/sales/docs/${rs[0]!.body.pairId}`)).body;
    expect(ch).toMatchObject({ kind: "bill", book: "ch", total: 4000, tax: 0 });
    expect(await stockOf()).toBe(before + 10);
  });
});

describe("pay supplier, ledger, ageing (S10)", () => {
  it("a payment clears the oldest payable first (opening, then bills); the ledger shows what we owe; dashboard and ageing include bills", async () => {
    const v = (await post("/parties", { name: "Pay Mills", kinds: ["vendor"], phone: "9400000003" })).body.id;
    await post(`/parties/${v}/openings`, { type: "payable", amount: 1000, billDate: "2020-01-01" });
    const b = (await post<SalesDoc>("/purchase/bills", { partyId: v, godownId: godown, lines: [{ variantId: vS, qty: 2, rate: 500, taxPct: 0 }] })).body;
    expect(b.total).toBe(1000);
    const before = (await get<DashboardData>(`/reports/dashboard?book=gst&today=${today}`)).body.payable;
    const r = await post<PaymentInfo>("/payments", { kind: "payment", partyId: v, accountId: cash, amount: 1500 }, o, { "idempotency-key": key() });
    expect(r.status).toBe(201);
    expect(r.body.allocations.map((a) => [a.target, a.amount])).toEqual([["opening", 1000], ["invoice", 500]]);
    expect(r.body.number).toMatch(/^PV-/);
    const open = (await get<OpenBill[]>(`/parties/${v}/open-bills?book=gst&kind=payment`)).body;
    expect(open).toHaveLength(1); expect(open[0]).toMatchObject({ outstanding: 500 });
    const l = (await get<{ rows: LedgerRow[]; closing: number }>(`/parties/${v}/ledger?book=gst`)).body;
    expect(l.closing).toBe(-500); // we owe the vendor 500
    expect((await get<DashboardData>(`/reports/dashboard?book=gst&today=${today}`)).body.payable).toBe(before - 1500);
    const ageing = (await get<AgeingRow[]>(`/reports/ageing?type=payable&book=gst&asOf=${today}`)).body.find((x) => x.partyId === v)!;
    expect(ageing.total).toBe(500);
  });
});

describe("purchase return and cancel (S10)", () => {
  it("a purchase return returns goods to the supplier on both books, cannot exceed the bill, and takes stock out", async () => {
    const b = (await post<SalesDoc>("/purchase/bills", { partyId: vendor, godownId: godown, chPercent: 50, lines: [{ variantId: vS, qty: 10, rate: 1000, taxPct: 5 }] })).body;
    const before = await stockOf();
    const d = await post<SalesDoc>(`/sales/docs/${b.id}/credit-note`, { reason: "damaged", godownId: godown, lines: [{ variantId: vS, qty: 2 }] });
    expect(d.status).toBe(201);
    expect(d.body).toMatchObject({ kind: "debit_note", book: "gst", subtotal: 1000, tax: 50, total: 1050 });
    expect((await get<SalesDoc>(`/sales/docs/${d.body.pairId}`)).body).toMatchObject({ kind: "debit_note", book: "ch", total: 1000 });
    expect(await stockOf()).toBe(before - 2);
    expect((await post(`/sales/docs/${b.id}/credit-note`, { reason: "too many", lines: [{ variantId: vS, qty: 9 }] })).status).toBe(400);
    expect((await post(`/sales/docs/${b.id}/cancel`, { reason: "has a purchase return" })).status).toBe(409);
  });

  it("cancelling a bill (CH first) takes the pieces back out, and is refused when they are already sold", async () => {
    const b = (await bill(5, 100, 0, { chPercent: 20 })).body;
    expect((await post(`/sales/docs/${b.id}/cancel`, { reason: "wrong supplier" })).status).toBe(409); // CH first
    expect((await post(`/sales/docs/${b.pairId}/cancel`, { reason: "wrong supplier" })).status).toBe(200);
    const before = await stockOf();
    expect((await post(`/sales/docs/${b.id}/cancel`, { reason: "wrong supplier" })).body).toMatchObject({ status: "cancelled" });
    expect(await stockOf()).toBe(before - 5);
    // sell everything, then try to cancel a bill whose pieces are gone
    const b2 = (await bill(3, 100, 0)).body;
    const have = await stockOf();
    await post("/sales/invoices", { partyId: customer, godownId: godown, lines: [{ variantId: vS, qty: have, rate: 10, taxPct: 0 }] });
    const r = await post(`/sales/docs/${b2.id}/cancel`, { reason: "too late" });
    expect(r.status).toBe(400);
    expect(JSON.stringify(r.body)).toMatch(/Not enough stock/);
  });

  it("purchase documents show in the document list under their own kind", async () => {
    const l = (await get<{ items: { kind: string }[] }>("/sales/docs?kind=bill&limit=100")).body.items;
    expect(l.length).toBeGreaterThan(0);
    expect(l.every((d) => d.kind === "bill")).toBe(true);
  });
});
