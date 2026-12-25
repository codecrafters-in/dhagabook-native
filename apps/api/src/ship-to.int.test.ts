import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { bootApi, type TestApi } from "./testing/api";

let api: TestApi, o: Awaited<ReturnType<TestApi["newOwner"]>>, godown: string, v: string, ph = 7_410_000_000;
const call = (m: string, path: string, body?: unknown) => api.call<any>(m, `/teams/${o.teamId}${path}`, { token: o.token, body }); // eslint-disable-line @typescript-eslint/no-explicit-any
const party = async (extra: object = {}) => (await call("POST", "/parties", { name: `Cust ${++ph}`, phone: String(ph), kinds: ["customer"], address: "12 Main Rd", city: "Surat", pincode: "395001", ...extra })).body.id as string;
const lines = (qty: number) => [{ variantId: v, qty, rate: 100, taxPct: 5 }];
const GODOWN = { label: "Godown", address: "Plot 9, Sachin GIDC", city: "Surat", pincode: "394230", contactName: "Ramesh", phone: "9876500001" }, SHOP = { label: "Shop", address: "Shop 4, Ring Road", city: "Surat", pincode: "395002" };

beforeAll(async () => {
  api = await bootApi(); o = await api.newOwner("shipto");
  godown = (await call("GET", "/masters/godowns")).body[0].id;
  v = (await call("POST", "/products", { designNo: "SH-1", name: "Cloth", hsn: "5407", sizeIds: [(await call("GET", "/masters/sizes")).body[0].id] })).body.variants[0].id;
  await call("POST", "/stock/adjust", { godownId: godown, lines: [{ variantId: v, qty: 500 }] });
});
afterAll(async () => { await api.app.close(); });

describe("delivery address of one document", () => {
  it("an order sent in parts goes to the godown, the shop and the main address", async () => {
    const c = await party({ deliveryAddress: "Usual Place, Udhna" });
    await call("POST", `/parties/${c}/places`, { kind: "address", ...GODOWN });
    const ctx = (await call("GET", `/sales/party-context?partyId=${c}`)).body;
    expect(ctx).toMatchObject({ address: "12 Main Rd", deliveryAddress: "Usual Place, Udhna" });
    expect(ctx.places).toHaveLength(1); expect(ctx.places[0]).toMatchObject(GODOWN);

    const q = (await call("POST", "/sales/docs", { kind: "quotation", partyId: c, lines: lines(10), shipTo: GODOWN })).body;
    const ord = (await call("POST", `/sales/docs/${q.id}/convert`, {})).body;
    expect(ord.kind).toBe("order"); expect(ord.partyDelivery).toBe("Plot 9, Sachin GIDC, Surat, 394230");
    const send = async (qty: number, extra: object = {}) => (await call("POST", `/sales/docs/${ord.id}/convert`, { godownId: godown, lines: [{ variantId: v, qty }], ...extra })).body;
    const a = await send(3), b = await send(3, { shipTo: SHOP }), m = await send(2, { shipTo: { main: true } }), u = await send(2, { shipTo: null });
    expect(a.shipTo).toMatchObject(GODOWN);
    expect(b.partyDelivery).toBe("Shop 4, Ring Road, Surat, 395002");
    expect(m.partyDelivery).toBe("");
    expect(u.partyDelivery).toBe("Usual Place, Udhna");
    const rel = (await call("GET", `/sales/docs/${ord.id}`)).body.related;
    expect([a, b, m, u].map((x) => rel.find((r: { id: string }) => r.id === x.id).deliver)).toEqual(["Godown", "Shop", "", "Usual Place, Udhna"]);

    const ew = (await call("POST", "/e-way-bills", { docId: a.id })).body;
    expect((await call("GET", `/e-way-bills/${ew.id}`)).body.shipTo).toMatchObject({ address: "Plot 9, Sachin GIDC", place: "Surat", pincode: "394230" });
    const ch = async (docId: string, extra: object = {}) => (await call("GET", `/challans/${(await call("POST", "/challans", { partyId: c, docId, lines: [{ variantId: v, qty: 1 }], ...extra })).body.id}`)).body.partyDelivery;
    expect(await ch(a.id)).toBe("Plot 9, Sachin GIDC, Surat, 394230");
    expect(await ch(b.id, { shipTo: null })).toBe("Usual Place, Udhna");
  });

  it("an edit without the address keeps it, another customer drops it, and it can be corrected after confirming", async () => {
    const c = await party(), c2 = await party({ deliveryAddress: "Other Usual" });
    const ord = (await call("POST", "/sales/docs", { kind: "order", partyId: c, lines: lines(2), shipTo: SHOP })).body;
    const put = async (body: object) => (await call("PUT", `/sales/docs/${ord.id}`, { partyId: c, lines: lines(2), ...body })).body;
    expect((await put({})).shipTo).toMatchObject(SHOP);
    expect((await put({ partyId: c2 })).partyDelivery).toBe("Other Usual");
    const inv = (await call("POST", "/sales/invoices", { partyId: c, godownId: godown, lines: lines(1) })).body;
    expect(inv.partyDelivery).toBe(""); expect(inv.shipTo).toBeNull();
    expect((await call("PUT", `/sales/docs/${inv.id}/dispatch`, { lrNo: "", vehicleNo: "", shipTo: SHOP })).body.partyDelivery).toContain("Ring Road");
    expect((await call("PUT", `/sales/docs/${inv.id}/dispatch`, { lrNo: "L1", vehicleNo: "" })).body.partyDelivery).toContain("Ring Road");
    expect((await call("POST", "/sales/invoices", { partyId: c, godownId: godown, lines: lines(1), shipTo: { label: "Shop" } })).status).toBe(400);
  });

  it("a draft invoice keeps its address until it is confirmed", async () => {
    const c = await party();
    const d = (await call("POST", "/sales/drafts", { kind: "invoice", partyId: c, godownId: godown, lines: lines(1), shipTo: GODOWN })).body;
    expect(d.shipTo).toMatchObject(GODOWN);
    expect((await call("POST", `/sales/drafts/${d.id}/confirm`)).body.shipTo).toMatchObject(GODOWN);
  });
});
