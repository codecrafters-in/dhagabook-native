import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { bootApi, type TestApi } from "./testing/api";

let api: TestApi;
let o: Awaited<ReturnType<TestApi["newOwner"]>>;
const T = () => `/teams/${o.teamId}`;
let godown: string, v: string;
const call = (m: string, path: string, body?: unknown) => api.call<any>(m, `${T()}${path}`, { token: o.token, body }); // eslint-disable-line @typescript-eslint/no-explicit-any
const line = (qty: number) => ({ variantId: v, qty, rate: 100, taxPct: 5 });

beforeAll(async () => {
  api = await bootApi();
  o = await api.newOwner("r3c");
  const sizes = Object.fromEntries((await call("GET", "/masters/sizes")).body.map((x: { id: string; name: string }) => [x.name, x.id]));
  godown = (await call("GET", "/masters/godowns")).body[0].id;
  const pr = await call("POST", "/products", { designNo: "R3C-1", name: "Poplin", sizeIds: [sizes["44 inch"]] });
  v = pr.body.variants[0].id;
  await call("POST", "/stock/adjust", { godownId: godown, lines: [{ variantId: v, qty: 500 }] });
});
afterAll(async () => { await api.app.close(); });

describe("dispatch details after the invoice is made", () => {
  it("LR, vehicle and transporter can be added later and show on the invoice", async () => {
    const c = (await call("POST", "/parties", { name: "Disp Cust", kinds: ["customer"], phone: "9100000001" })).body.id;
    const t = (await call("POST", "/parties", { name: "Disp Road", kinds: ["transporter"], phone: "9100000002" })).body.id;
    const inv = (await call("POST", "/sales/invoices", { partyId: c, godownId: godown, lines: [line(5)] })).body;
    const r = await call("PUT", `/sales/docs/${inv.id}/dispatch`, { transporterId: t, lrNo: "LR-77", vehicleNo: "GJ05AB1234", dispatchedOn: "2026-12-10" });
    expect(r.status).toBe(200);
    expect(r.body).toMatchObject({ transporterId: t, lrNo: "LR-77", vehicleNo: "GJ05AB1234", dispatchedOn: "2026-12-10" });
    expect((await call("PUT", `/sales/docs/${inv.id}/dispatch`, { transporterId: c, lrNo: "", vehicleNo: "" })).status).toBe(400);
  });
});

describe("usual godown", () => {
  it("is saved on the party and offered when billing", async () => {
    const g = (await call("POST", "/masters/godowns", { name: "Second godown" })).body.id;
    const c = (await call("POST", "/parties", { name: "God Cust", kinds: ["customer"], phone: "9100000003", godownId: g })).body.id;
    expect((await call("GET", `/parties/${c}`)).body.godownId).toBe(g);
    expect((await call("GET", `/sales/party-context?partyId=${c}`)).body.godownId).toBe(g);
  });
});

describe("party merge", () => {
  it("moves invoices to the kept party, keeps the other phone and archives the duplicate", async () => {
    const a = (await call("POST", "/parties", { name: "Dup Keep", kinds: ["customer"], phone: "9100000004" })).body.id;
    const b = (await call("POST", "/parties", { name: "Dup Gone", kinds: ["customer"], phone: "9100000005", opening: { amount: 700, type: "receivable" } })).body.id;
    const inv = (await call("POST", "/sales/invoices", { partyId: b, godownId: godown, lines: [line(2)] })).body;
    expect((await call("POST", `/parties/${b}/merge`, { intoId: b })).status).toBe(400);
    const r = await call("POST", `/parties/${b}/merge`, { intoId: a });
    expect(r.status).toBe(200);
    expect((await call("GET", `/sales/docs/${inv.id}`)).body.partyId).toBe(a);
    const keep = (await call("GET", `/parties/${a}`)).body;
    expect(keep.notes).toContain("9100000005");
    expect(keep.receivable).toBe(700);
    expect((await call("GET", `/parties/${b}`)).body.archived).toBe(true);
  });
});

describe("partial dispatch of an order", () => {
  it("invoices part, keeps the rest open, counts it as promised stock, and reopens on cancel", async () => {
    const c = (await call("POST", "/parties", { name: "Part Cust", kinds: ["customer"], phone: "9100000006" })).body.id;
    const o1 = (await call("POST", "/sales/docs", { kind: "order", partyId: c, lines: [line(100)] })).body;
    expect(o1.status).toBe("confirmed");
    const items = (await call("GET", "/sales/items?q=R3C-1")).body;
    expect(items[0].committed).toBeGreaterThanOrEqual(100);
    const i1 = await call("POST", `/sales/docs/${o1.id}/convert`, { godownId: godown, lines: [{ variantId: v, qty: 40 }] });
    expect(i1.status).toBe(201);
    expect(i1.body.lines[0].qty).toBe(40);
    let order = (await call("GET", `/sales/docs/${o1.id}`)).body;
    expect(order.status).toBe("confirmed");
    expect(order.lines[0].dispatchedQty).toBe(40);
    expect((await call("POST", `/sales/docs/${o1.id}/convert`, { godownId: godown, lines: [{ variantId: v, qty: 61 }] })).status).toBe(400);
    expect((await call("POST", `/sales/docs/${o1.id}/convert`, { godownId: godown })).status).toBe(201); // the remaining 60
    order = (await call("GET", `/sales/docs/${o1.id}`)).body;
    expect(order.status).toBe("invoiced");
    await call("POST", `/sales/docs/${i1.body.id}/cancel`, { reason: "test" });
    order = (await call("GET", `/sales/docs/${o1.id}`)).body;
    expect(order.status).toBe("confirmed");
    expect(order.lines[0].dispatchedQty).toBe(60);
  });
});

describe("delivery challan", () => {
  it("has its own CH number, lines, and can be cancelled; unrelated order is refused", async () => {
    const c = (await call("POST", "/parties", { name: "Chal Cust", kinds: ["customer"], phone: "9100000007" })).body.id;
    const other = (await call("POST", "/parties", { name: "Chal Other", kinds: ["customer"], phone: "9100000008" })).body.id;
    const ord = (await call("POST", "/sales/docs", { kind: "order", partyId: c, lines: [line(10)] })).body;
    const r = await call("POST", "/challans", { partyId: c, docId: ord.id, vehicleNo: "GJ05X1", lines: [{ variantId: v, qty: 10, pieces: "1-5" }] });
    expect(r.status, JSON.stringify(r.body)).toBe(201);
    expect(r.body.number).toMatch(/^CH-/);
    expect(r.body).toMatchObject({ docNumber: ord.number, qty: 10, status: "open" });
    expect((await call("POST", "/challans", { partyId: other, docId: ord.id, lines: [{ variantId: v, qty: 1 }] })).status).toBe(400);
    expect((await call("GET", "/challans")).body.some((x: { id: string }) => x.id === r.body.id)).toBe(true);
    expect((await call("POST", `/challans/${r.body.id}/cancel`)).body.status).toBe("cancelled");
  });

  const cover = async (id: string) => { const r = await call("GET", `/challans/for-doc/${id}`); expect(r.status, JSON.stringify(r.body)).toBe(200); return { made: r.body.rows.map((x: { number: string }) => x.number), left: Object.values(r.body.left) }; };
  const challan = async (partyId: string, docId: string, qty: number) => (await call("POST", "/challans", { partyId, docId, lines: [{ variantId: v, qty }] })).body;

  it("an order and its invoice share challans, whichever one the challan was made from", async () => {
    const c = (await call("POST", "/parties", { name: "Chal Share", kinds: ["customer"], phone: "9100000059" })).body.id;
    const ord = (await call("POST", "/sales/docs", { kind: "order", partyId: c, lines: [line(10)] })).body;
    const inv = (await call("POST", `/sales/docs/${ord.id}/convert`, { godownId: godown })).body;
    expect(await cover(ord.id)).toEqual({ made: [], left: [10] }); // invoiced in full, yet nothing is on a challan
    const a = await challan(c, inv.id, 4);
    expect(await cover(ord.id)).toEqual({ made: [a.number], left: [6] });
    expect(await cover(inv.id)).toEqual({ made: [a.number], left: [6] });
    const b = await challan(c, ord.id, 6);
    expect(await cover(ord.id)).toEqual({ made: [a.number, b.number], left: [0] });
    expect(await cover(inv.id)).toEqual({ made: [a.number, b.number], left: [0] });
    await call("POST", `/challans/${b.id}/cancel`);
    expect(await cover(inv.id)).toEqual({ made: [a.number], left: [6] });
    expect((await call("GET", `/challans/for-doc/${c}`)).status).toBe(404);
  });

  it("part invoices keep their own challans, and both bills of a split sale count as one", async () => {
    const c = (await call("POST", "/parties", { name: "Chal Part", kinds: ["customer"], phone: "9100000060" })).body.id;
    const ord = (await call("POST", "/sales/docs", { kind: "order", partyId: c, lines: [line(10)] })).body;
    const i1 = (await call("POST", `/sales/docs/${ord.id}/convert`, { godownId: godown, lines: [{ variantId: v, qty: 4 }] })).body;
    const i2 = (await call("POST", `/sales/docs/${ord.id}/convert`, { godownId: godown })).body;
    const a = await challan(c, i1.id, 4);
    expect(await cover(i1.id)).toEqual({ made: [a.number], left: [0] });
    expect(await cover(i2.id)).toEqual({ made: [], left: [6] });
    expect(await cover(ord.id)).toEqual({ made: [a.number], left: [6] });
    const split = (await call("POST", "/sales/invoices", { partyId: c, godownId: godown, chPercent: 40, lines: [line(8)] })).body;
    expect(split.pairId).toBeTruthy();
    const s = await challan(c, split.id, 6);
    expect((await cover(split.id)).left).toEqual([2]);
    expect(await cover(split.pairId)).toEqual({ made: [s.number], left: [2] });
  });
});

describe("vendor last rate", () => {
  it("the item list for a vendor offers the rate of their last bill", async () => {
    const ven = (await call("POST", "/parties", { name: "Rate Mill", kinds: ["vendor"], phone: "9100000009" })).body.id;
    const b = await call("POST", "/purchase/bills", { partyId: ven, godownId: godown, vendorBillNo: "RM-1", lines: [{ variantId: v, qty: 5, rate: 77, taxPct: 5 }] });
    expect(b.status, JSON.stringify(b.body)).toBe(201);
    const it = (await call("GET", `/sales/items?q=R3C-1&partyId=${ven}&purchase=1`)).body;
    expect(it[0].rate).toBe(77);
  });
});

describe("extra addresses and shipments", () => {
  it("a party keeps several addresses and contacts", async () => {
    const c = (await call("POST", "/parties", { name: "Multi Cust", kinds: ["customer"], phone: "9100000010" })).body.id;
    expect((await call("POST", `/parties/${c}/places`, { kind: "address", label: "Shop 2", address: "Ring Road", city: "Surat", pincode: "395002" })).body).toHaveLength(1);
    const r = await call("POST", `/parties/${c}/places`, { kind: "contact", contactName: "Accounts", phone: "9999999999" });
    expect(r.body).toHaveLength(2);
    expect((await call("POST", `/parties/${c}/places`, { kind: "contact" })).status).toBe(400);
    expect((await call("DELETE", `/parties/${c}/places/${r.body[0].id}`)).body).toHaveLength(1);
  });
  it("invoices can be listed by transporter", async () => {
    const c = (await call("POST", "/parties", { name: "Ship Cust", kinds: ["customer"], phone: "9100000011" })).body.id;
    const t = (await call("POST", "/parties", { name: "Ship Road", kinds: ["transporter"], phone: "9100000012" })).body.id;
    const inv = (await call("POST", "/sales/invoices", { partyId: c, godownId: godown, transporterId: t, lrNo: "LR-5", lines: [line(1)] })).body;
    const l = (await call("GET", `/sales/docs?kind=invoice&transporterId=${t}`)).body;
    expect(l.items.map((x: { id: string }) => x.id)).toEqual([inv.id]);
    expect(l.items[0].lrNo).toBe("LR-5");
  });
});
