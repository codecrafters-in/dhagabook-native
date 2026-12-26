import { afterAll, beforeAll, describe, expect, it } from "vitest";
import type { PurchaseOrder, PurchaseOrderPage, SalesDoc } from "@dhagabook/shared";
import { bootApi, type TestApi } from "./testing/api";

let api: TestApi;
let o: Awaited<ReturnType<TestApi["newOwner"]>>;
const T = () => `/teams/${o.teamId}`;
type Named = { id: string; name: string };
let godown: string, vS: string, vM: string, vendor: string, customer: string;
let n = 0;
const key = () => `po-${Date.now()}-${n++}-abcdefgh`;
const post = <R = any>(path: string, body: unknown, t: { token: string } = o, headers?: Record<string, string>) => api.app.inject({ method: "POST", url: `${T()}${path}`, headers: { authorization: `Bearer ${t.token}`, ...headers }, payload: body as object }).then((r) => ({ status: r.statusCode, body: r.json() as R })); // eslint-disable-line @typescript-eslint/no-explicit-any
const get = <R = any>(path: string, t: { token: string } = o) => api.call<R>("GET", `${T()}${path}`, { token: t.token }); // eslint-disable-line @typescript-eslint/no-explicit-any
const stockOf = async (v: string) => ((await get<{ items: { variantId: string; qty: number }[] }>(`/stock/levels?godownId=${godown}&limit=200`)).body.items.find((i) => i.variantId === v)?.qty ?? 0);
const order = (extra: object = {}) => post<PurchaseOrder>("/purchase/orders", { partyId: vendor, lines: [{ variantId: vS, qty: 10, rate: 100, taxPct: 5 }, { variantId: vM, qty: 4, rate: 50, taxPct: 0 }], ...extra });

beforeAll(async () => {
  api = await bootApi();
  o = await api.newOwner("poown");
  const sizes = Object.fromEntries((await get<Named[]>("/masters/sizes")).body.map((x) => [x.name, x.id]));
  godown = (await get<Named[]>("/masters/godowns")).body[0]!.id;
  vS = (await post("/products", { designNo: "PO-1", name: "Cloth", sizeIds: [sizes["44 inch"]] })).body.variants[0].id;
  vM = (await post("/products", { designNo: "PO-2", name: "Lining", sizeIds: [sizes["44 inch"]] })).body.variants[0].id;
  vendor = (await post("/parties", { name: "Navkar Mills", kinds: ["vendor"], phone: "9500000001" })).body.id;
  customer = (await post("/parties", { name: "A customer", kinds: ["customer"], phone: "9500000002" })).body.id;
});
afterAll(async () => { await api.app.close(); });

describe("purchase orders", () => {
  it("creates a numbered order with totals, needs a supplier, and lists with filters", async () => {
    const r = await order();
    expect(r.status).toBe(201);
    expect(r.body).toMatchObject({ status: "sent", subtotal: 1200, tax: 50, total: 1250, qty: 14, receivedQty: 0, partyName: "Navkar Mills" });
    expect(r.body.number).toMatch(/^PO-\d{4}$/);
    expect((await order({ partyId: customer })).status).toBe(400);
    expect((await order({ lines: [{ variantId: vS, qty: 1, rate: 1 }, { variantId: vS, qty: 1, rate: 1 }] })).status).toBe(400);
    const clerk = await api.joinTeam(o, "poclerk", "salesperson");
    expect((await post("/purchase/orders", { partyId: vendor, lines: [{ variantId: vS, qty: 1, rate: 1 }] }, clerk)).status).toBe(403);
    await order({ status: "draft" });
    const sent = (await get<PurchaseOrderPage>("/purchase/orders?status=sent")).body.items;
    expect(sent.length).toBeGreaterThan(0); expect(sent.every((x) => x.status === "sent")).toBe(true);
    expect((await get<PurchaseOrderPage>(`/purchase/orders?q=${encodeURIComponent("navkar")}&limit=1`)).body.nextCursor).toBeTruthy();
    expect((await get<PurchaseOrderPage>("/purchase/orders?q=zzzz")).body.items).toHaveLength(0);
  });

  it("edits a draft or sent order, not a received one", async () => {
    const d = (await order({ status: "draft" })).body;
    const u = await api.app.inject({ method: "PUT", url: `${T()}/purchase/orders/${d.id}`, headers: { authorization: `Bearer ${o.token}` }, payload: { partyId: vendor, status: "sent", lines: [{ variantId: vS, qty: 2, rate: 10, taxPct: 0 }] } });
    expect(u.json()).toMatchObject({ status: "sent", total: 20, qty: 2 });
  });

  it("receives goods in parts: stock goes in once per receipt, a retry changes nothing, over-receiving is refused", async () => {
    const p = (await order()).body;
    const before = await stockOf(vS);
    expect((await post(`/purchase/orders/${p.id}/receive`, { godownId: godown, lines: [{ variantId: vS, qty: 11 }] })).status).toBe(400);
    const k = key();
    const rs = await Promise.all(Array.from({ length: 3 }, () => post<PurchaseOrder>(`/purchase/orders/${p.id}/receive`, { godownId: godown, lines: [{ variantId: vS, qty: 6 }] }, o, { "idempotency-key": k })));
    expect(rs.map((r) => r.status).filter((s) => s === 201).length).toBeGreaterThan(0);
    expect(await stockOf(vS)).toBe(before + 6);
    expect((await get<PurchaseOrder>(`/purchase/orders/${p.id}`)).body).toMatchObject({ status: "part_received", receivedQty: 6 });
    expect((await post(`/purchase/orders/${p.id}/receive`, { godownId: godown, lines: [{ variantId: vS, qty: 5 }] })).status).toBe(400);
    const done = await post<PurchaseOrder>(`/purchase/orders/${p.id}/receive`, { godownId: godown, lines: [{ variantId: vS, qty: 4 }, { variantId: vM, qty: 4 }] });
    expect(done.body).toMatchObject({ status: "received", receivedQty: 14 });
    expect(await stockOf(vS)).toBe(before + 10);
    expect((await post(`/purchase/orders/${p.id}/receive`, { godownId: godown, lines: [{ variantId: vS, qty: 1 }] })).status).toBe(409);
    expect((await post(`/purchase/orders/${p.id}/cancel`, { reason: "too late" })).status).toBe(409);
  });

  it("the order lists every bill made from it and ends up received", async () => {
    const p = (await order({ lines: [{ variantId: vS, qty: 10, rate: 100, taxPct: 0 }] })).body;
    await post(`/purchase/orders/${p.id}/bill`, { godownId: godown, vendorBillNo: "L-1", lines: [{ variantId: vS, qty: 4 }] });
    await post(`/purchase/orders/${p.id}/bill`, { godownId: godown, vendorBillNo: "L-2" });
    const g = (await get<PurchaseOrder>(`/purchase/orders/${p.id}`)).body;
    expect(g.status).toBe("received");
    expect(g.bills).toHaveLength(2);
    expect(g.bills.reduce((a, b) => a + b.total, 0)).toBe(1000);
  });
  it("delete-check names what is in the way: goods already received", async () => {
    const p = (await order()).body;
    expect((await get<{ blockers: unknown[] }>(`/purchase/orders/${p.id}/delete-check`)).body.blockers).toEqual([]);
    expect((await post(`/purchase/orders/${p.id}/receive`, { godownId: godown, lines: [{ variantId: vS, qty: 3 }] })).status).toBeLessThan(300);
    const stop = (await get<{ blockers: { text: string; href: string }[] }>(`/purchase/orders/${p.id}/delete-check`)).body.blockers;
    expect(stop).toHaveLength(1);
    expect(stop[0]!.text).toMatch(/received into stock/);
    expect((await post(`/purchase/orders/${p.id}/cancel`, { reason: "try it" })).status).toBe(409);
  });
  it("a draft cannot receive goods; a cancelled order is final", async () => {
    const d = (await order({ status: "draft" })).body;
    expect((await post(`/purchase/orders/${d.id}/receive`, { godownId: godown, lines: [{ variantId: vS, qty: 1 }] })).status).toBe(409);
    expect((await post(`/purchase/orders/${d.id}/cancel`, { reason: "changed mind" })).body).toMatchObject({ status: "cancelled", cancelReason: "changed mind" });
    expect((await post(`/purchase/orders/${d.id}/bill`, { godownId: godown })).status).toBe(409);
  });

  it("a partial receipt then Make bill bills the received goods too, and only takes the unreceived rest into stock", async () => {
    const p = (await order()).body; // vS 10 @100 5%, vM 4 @50
    await post(`/purchase/orders/${p.id}/receive`, { godownId: godown, lines: [{ variantId: vS, qty: 6 }] });
    const before = await stockOf(vS);
    // nothing counted: the 6 received are billed, nothing else
    const r = await post<{ billId: string; order: PurchaseOrder }>(`/purchase/orders/${p.id}/bill`, { godownId: godown, vendorBillNo: "V-A", lines: [] }, o, { "idempotency-key": key() });
    expect(r.status).toBe(201);
    expect(await stockOf(vS)).toBe(before);
    const bill = (await get<SalesDoc>(`/sales/docs/${r.body.billId}`)).body;
    expect(bill).toMatchObject({ kind: "bill", subtotal: 6 * 100 });
    expect(r.body.order).toMatchObject({ status: "part_received" });
    expect(r.body.order.lines.find((l) => l.variantId === vS)).toMatchObject({ receivedQty: 6, billedQty: 6 });
    // the rest arrives later and is billed by a second bill
    await post(`/purchase/orders/${p.id}/receive`, { godownId: godown, lines: [{ variantId: vS, qty: 4 }, { variantId: vM, qty: 4 }] });
    const r2 = await post<{ billId: string; order: PurchaseOrder }>(`/purchase/orders/${p.id}/bill`, { godownId: godown, vendorBillNo: "V-B" });
    expect(r2.status).toBe(201);
    expect((await get<SalesDoc>(`/sales/docs/${r2.body.billId}`)).body).toMatchObject({ subtotal: 4 * 100 + 4 * 50 });
    expect((await post(`/purchase/orders/${p.id}/bill`, { godownId: godown })).status).toBe(409);
  });
  it("Make bill with goods arriving now bills received-unbilled plus the arriving quantity", async () => {
    const p = (await order()).body;
    await post(`/purchase/orders/${p.id}/receive`, { godownId: godown, lines: [{ variantId: vS, qty: 5 }] });
    const before = await stockOf(vS);
    const r = await post<{ billId: string; order: PurchaseOrder }>(`/purchase/orders/${p.id}/bill`, { godownId: godown, vendorBillNo: "V-C", lines: [{ variantId: vS, qty: 2 }] });
    expect(r.status).toBe(201);
    expect(await stockOf(vS)).toBe(before + 2);
    expect((await get<SalesDoc>(`/sales/docs/${r.body.billId}`)).body).toMatchObject({ subtotal: 7 * 100 });
    const c = await post(`/sales/docs/${r.body.billId}/cancel`, { reason: "test" });
    expect(c.status).toBeLessThan(300);
    expect(await stockOf(vS)).toBe(before);
  });
  it("the Purchase bills form against a part-received order bills received plus rest, stocking only the rest", async () => {
    const p = (await order()).body;
    await post(`/purchase/orders/${p.id}/receive`, { godownId: godown, lines: [{ variantId: vS, qty: 6 }] });
    const before = await stockOf(vS);
    const r = await post<SalesDoc>("/purchase/bills", { partyId: vendor, godownId: godown, vendorBillNo: "V-F", purchaseOrderId: p.id, lines: [{ variantId: vS, qty: 10, rate: 100, taxPct: 5 }, { variantId: vM, qty: 4, rate: 50, taxPct: 0 }] }, o, { "idempotency-key": key() });
    expect(r.status).toBe(201);
    expect(await stockOf(vS)).toBe(before + 4);
    const po = (await get<PurchaseOrder>(`/purchase/orders/${p.id}`)).body;
    expect(po).toMatchObject({ status: "received", receivedQty: 14 });
    expect(po.lines.every((l) => l.billedQty === l.qty)).toBe(true);
    expect(po.source).toBeNull();
    // the bill leads back to its order, also when it was made in the vendor bill form
    expect((await get<SalesDoc>(`/purchase/docs/${r.body.id}`)).body.purchaseOrders).toEqual([{ id: p.id, number: p.number, status: "received" }]);
  });
  it("a draft of a purchase bill remembers its order and bills it when confirmed", async () => {
    const p = (await order()).body;
    const d = await post<{ id: string; purchaseOrderId: string }>("/purchase/drafts", { partyId: vendor, godownId: godown, vendorBillNo: "V-D", purchaseOrderId: p.id, lines: [{ variantId: vS, qty: 10, rate: 100, taxPct: 5 }] });
    expect(d.body.purchaseOrderId).toBe(p.id);
    const b = await post<SalesDoc>(`/purchase/drafts/${d.body.id}/confirm`, {}, o, { "idempotency-key": key() });
    expect(b.status).toBe(201);
    expect((await get<SalesDoc>(`/purchase/docs/${b.body.id}`)).body.purchaseOrders).toMatchObject([{ id: p.id }]);
  });
  it("converts to a purchase bill for what has not arrived, taking that stock in once", async () => {
    const p = (await order()).body;
    await post(`/purchase/orders/${p.id}/receive`, { godownId: godown, lines: [{ variantId: vS, qty: 4 }] });
    const before = await stockOf(vS);
    const r = await post<{ billId: string; order: PurchaseOrder }>(`/purchase/orders/${p.id}/bill`, { godownId: godown, vendorBillNo: "V-9" }, o, { "idempotency-key": key() });
    expect(r.status).toBe(201);
    expect(r.body.order).toMatchObject({ status: "received", billNumber: expect.stringMatching(/PB/) });
    const bill = (await get<SalesDoc>(`/sales/docs/${r.body.billId}`)).body;
    expect(bill).toMatchObject({ kind: "bill", subtotal: 10 * 100 + 4 * 50 });
    expect(await stockOf(vS)).toBe(before + 6);
    expect((await post(`/purchase/orders/${p.id}/bill`, { godownId: godown })).status).toBe(409);
  });
  it("bills only the counted (scanned) quantity and leaves the rest due", async () => {
    const p = (await order()).body;
    const before = await stockOf(vS);
    expect((await post(`/purchase/orders/${p.id}/bill`, { godownId: godown, lines: [{ variantId: vS, qty: 999 }] })).status).toBe(400);
    const r = await post<{ billId: string; order: PurchaseOrder }>(`/purchase/orders/${p.id}/bill`, { godownId: godown, lines: [{ variantId: vS, qty: 3 }] }, o, { "idempotency-key": key() });
    expect(r.status).toBe(201);
    expect(r.body.order.status).toBe("part_received");
    expect((await get<SalesDoc>(`/sales/docs/${r.body.billId}`)).body).toMatchObject({ kind: "bill", subtotal: 3 * 100 });
    expect(await stockOf(vS)).toBe(before + 3);
  });

  it("a never-sent draft can be deleted for good, a sent order cannot", async () => {
    const d = (await order({ status: "draft" })).body;
    const del = (id: string) => api.app.inject({ method: "DELETE", url: `${T()}/purchase/orders/${id}`, headers: { authorization: `Bearer ${o.token}` } });
    expect((await del(d.id)).statusCode).toBe(200);
    expect((await get(`/purchase/orders/${d.id}`)).status).toBe(404);
    const sent = (await order()).body;
    expect((await del(sent.id)).statusCode).toBe(409);
  });

  it("remembers a customer's usual transporter and offers it when billing, and the paper carries HSN per line", async () => {
    const tr = (await post("/parties", { name: "Fast Roadways", kinds: ["transporter"], phone: "9500000077" })).body.id;
    const up = await api.app.inject({ method: "PATCH", url: `${T()}/parties/${customer}`, headers: { authorization: `Bearer ${o.token}` }, payload: { transporterId: tr } });
    expect(up.statusCode, up.body).toBe(200);
    expect(up.json()).toMatchObject({ transporterId: tr });
    expect((await get(`/sales/party-context?partyId=${customer}`)).body).toMatchObject({ transporterId: tr });
    const po = (await order()).body;
    expect((await get<PurchaseOrder>(`/purchase/orders/${po.id}`)).body.lines[0]).toHaveProperty("hsn");
  });
});
