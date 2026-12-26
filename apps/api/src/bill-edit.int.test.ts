import { afterAll, beforeAll, describe, expect, it } from "vitest";
import type { LedgerRow, PartyContext, PaymentInfo, PurchaseOrder, SalesDoc } from "@dhagabook/shared";
import { bootApi, type TestApi } from "./testing/api";

let api: TestApi;
let o: Awaited<ReturnType<TestApi["newOwner"]>>;
let godown: string, shop2: string, pen: string, book: string, freight: string, penId: string, cash: string;
let n = 0;
const key = () => `edit-${Date.now()}-${n++}-abcdefgh`;
type Named = { id: string; name: string };
const call = <R = any>(method: "GET" | "POST" | "PUT" | "DELETE", path: string, body?: unknown, t: { token: string } = o, headers: Record<string, string> = {}) => // eslint-disable-line @typescript-eslint/no-explicit-any
  api.app.inject({ method, url: `/teams/${o.teamId}${path}`, headers: { authorization: `Bearer ${t.token}`, ...headers }, ...(body === undefined ? {} : { payload: body as object }) }).then((r) => ({ status: r.statusCode, body: (r.body ? JSON.parse(r.body) : null) as R }));
const party = async (name: string, extra: object = {}) => (await call("POST", "/parties", { name: `${name} ${++n}`, kinds: ["customer", "vendor"], phone: String(9_100_000_000 + n), ...extra })).body.id as string;
const product = async (name: string, extra: object = {}) => (await call("POST", "/products", { designNo: `${name}-${++n}`, name, sizeIds: [size], ...extra })).body;
let size: string;
const stock = async (v = pen, g = godown) => (await call<{ items: { variantId: string; qty: number }[] }>("GET", `/stock/levels?godownId=${g}&limit=200`)).body.items.find((i) => i.variantId === v)?.qty ?? 0;
const owes = async (p: string, kind = "sales") => (await call<PartyContext>("GET", `/${kind}/party-context?partyId=${p}`)).body.outstanding;
const line = (variantId: string, qty: number, rate: number, taxPct = 0, extra: object = {}) => ({ variantId, qty, rate, taxPct, ...extra });
const sell = async (partyId: string, lines: object[], extra: object = {}) => { const r = await call<SalesDoc>("POST", "/sales/invoices", { partyId, godownId: godown, lines, ...extra }, o, { "idempotency-key": key() }); expect(r.status, JSON.stringify(r.body)).toBe(201); return r.body; };
const buy = async (partyId: string, lines: object[], extra: object = {}) => { const r = await call<SalesDoc>("POST", "/purchase/bills", { partyId, godownId: godown, lines, ...extra }, o, { "idempotency-key": key() }); expect(r.status, JSON.stringify(r.body)).toBe(201); return r.body; };
const edit = (d: { id: string; partyId: string; kind: string }, lines: object[], extra: object = {}, t = o as { token: string }) => call<SalesDoc & { message?: string }>("PUT", d.kind === "bill" ? `/purchase/bills/${d.id}` : `/sales/invoices/${d.id}`, { partyId: d.partyId, godownId: godown, lines, ...extra }, t);
const pay = async (d: SalesDoc, amount: number, extra: object = {}) => { const r = await call<PaymentInfo>("POST", "/payments", { kind: d.kind === "bill" ? "payment" : "receipt", partyId: d.partyId, accountId: cash, amount, againstId: d.id, ...extra }, o, { "idempotency-key": key() }); expect(r.status, JSON.stringify(r.body)).toBe(201); return r.body; };
const history = async (id: string) => (await call<{ action: string; detail: string }[]>("GET", `/audit?entityId=${id}`)).body.filter((r) => r.action === "edit").map((r) => r.detail);
const today = new Date().toLocaleDateString("en-CA", { timeZone: "Asia/Kolkata" });

beforeAll(async () => {
  api = await bootApi();
  o = await api.newOwner("billedit");
  size = (await call<Named[]>("GET", "/masters/sizes")).body[0]!.id;
  godown = (await call<Named[]>("GET", "/masters/godowns")).body[0]!.id;
  shop2 = (await call<Named>("POST", "/masters/godowns", { name: "Second shop" })).body.id;
  const p = await product("Pen"); pen = p.variants[0].id; penId = p.id;
  book = (await product("Book")).variants[0].id;
  freight = (await product("Freight", { isService: true })).variants[0].id;
  await call("POST", "/stock/adjust", { godownId: godown, lines: [{ variantId: pen, qty: 100 }, { variantId: book, qty: 100 }] });
  await call("POST", "/accounts", { name: "Cash", kind: "cash", book: "gst", openingAmount: 100000 });
  cash = (await call<Named[]>("GET", "/accounts")).body.find((a) => a.name === "Cash")!.id;
});
afterAll(async () => { await api.app.close(); });

describe("editing a saved sale bill", () => {
  it("changes quantity, price, items and discount; stock, GST, balance and history follow and the number stays", async () => {
    const c = await party("Anil"), s0 = await stock(), b0 = await stock(book);
    const d = await sell(c, [line(pen, 10, 20, 5)]);
    expect(d.editBlock).toBeNull();
    const r = await edit(d, [line(pen, 8, 25, 5, { discPct: 10 }), line(book, 2, 50, 12)], { note: "Corrected" });
    expect(r.status, r.body.message).toBe(200);
    expect(r.body).toMatchObject({ id: d.id, number: d.number, status: "confirmed", subtotal: 280, tax: 21, cgst: 10.5, sgst: 10.5, total: 301, outstanding: 301, note: "Corrected", date: d.date });
    expect(await stock()).toBe(s0 - 8);
    expect(await stock(book)).toBe(b0 - 2);
    expect(await owes(c)).toBe(301);
    expect((await call<{ closing: number }>("GET", `/parties/${c}/ledger`)).body.closing).toBe(301);
    expect((await history(d.id))[0]).toBe("Total Rs 210 → Rs 301; Pen 10 → 8, price Rs 20 → Rs 25, discount 0% → 10%; Book added (2)");
    // Cancelling afterwards puts back exactly what the corrected bill holds.
    expect((await call("POST", `/sales/docs/${d.id}/cancel`, { reason: "Test cancel" })).status).toBe(200);
    expect(await stock()).toBe(s0); expect(await stock(book)).toBe(b0);
    expect((await edit(d, [line(pen, 1, 1)])).status).toBe(409);
  });

  it("the same save again changes nothing: no stock moves twice", async () => {
    const d = await sell(await party("Twice"), [line(pen, 5, 10)]), s = await stock();
    for (let i = 0; i < 2; i++) expect((await edit(d, [line(pen, 7, 10)])).status).toBe(200);
    expect(await stock()).toBe(s - 2);
    const rs = await Promise.all([6, 9, 4].map((q) => edit(d, [line(pen, q, 10)])));
    expect(rs.map((r) => r.status)).toEqual([200, 200, 200]);
    const last = (await call<SalesDoc>("GET", `/sales/docs/${d.id}`)).body;
    expect(await stock()).toBe(s + 5 - last.lines[0]!.qty); // whichever came last, stock matches it
  });

  it("GST reports show the corrected figures, and another state turns it to IGST", async () => {
    const c = await party("Report"), d = await sell(c, [line(pen, 1, 1000, 5)]);
    const month = async () => JSON.stringify((await call("GET", `/reports/gstr3b?month=${today.slice(0, 7)}`)).body);
    const a = await month();
    expect((await call("PUT", "/company", { legalName: "Shop", gstin: "24ABCDE1234F1Z6" })).status).toBe(200);
    const r = await edit(d, [line(pen, 1, 3000, 5)], { placeOfSupply: "27" });
    expect(r.body).toMatchObject({ igst: 150, cgst: 0, total: 3150, placeOfSupply: "27" });
    expect(await month()).not.toBe(a);
    // Left out, the place already on the bill stays.
    expect((await edit(d, [line(pen, 1, 2000, 5)])).body).toMatchObject({ igst: 100, placeOfSupply: "27" });
  });

  it("refuses to sell more than is there, and changes nothing then", async () => {
    const d = await sell(await party("Short"), [line(pen, 5, 10)]), s = await stock();
    const r = await edit(d, [line(pen, s + 6, 10)]);
    expect(r.status).toBe(400); expect(r.body.message).toContain("Not enough stock");
    expect(await stock()).toBe(s);
    expect((await call<SalesDoc>("GET", `/sales/docs/${d.id}`)).body.lines[0]!.qty).toBe(5);
    expect((await edit(d, [line(pen, s + 5, 10)])).status).toBe(200); // its own five count as available
    expect((await edit(d, [line(pen, 5, 10)])).status).toBe(200);
  });

  it("another godown: the goods go back to the old one and leave the new one", async () => {
    await call("POST", "/stock/adjust", { godownId: shop2, lines: [{ variantId: pen, qty: 20 }] });
    const d = await sell(await party("Godown"), [line(pen, 5, 10)]), s = await stock(), s2 = await stock(pen, shop2);
    expect((await edit(d, [line(pen, 5, 10)], { godownId: shop2 })).body.godownId).toBe(shop2);
    expect([await stock(), await stock(pen, shop2)]).toEqual([s + 5, s2 - 5]);
    await call("POST", `/sales/docs/${d.id}/cancel`, { reason: "Test cancel" });
    expect(await stock(pen, shop2)).toBe(s2);
  });

  it("a bill of services only can get goods, and lose them again", async () => {
    const d = await sell(await party("Service"), [line(freight, 1, 100)]), s = await stock();
    await edit(d, [line(freight, 1, 100), line(pen, 3, 10)]); expect(await stock()).toBe(s - 3);
    await edit(d, [line(freight, 1, 100)]); expect(await stock()).toBe(s);
    await edit(d, [line(pen, 2, 10)]); expect(await stock()).toBe(s - 2);
    await call("POST", `/sales/docs/${d.id}/cancel`, { reason: "Test cancel" }); expect(await stock()).toBe(s);
  });

  it("payments stay; when the bill becomes smaller the extra is the customer's advance, and it can be used again", async () => {
    const c = await party("Payer"), d = await sell(c, [line(pen, 10, 100)]);
    const p1 = await pay(d, 600), p2 = await pay(d, 400);
    const r = await edit(d, [line(pen, 7, 100)]);
    expect(r.body).toMatchObject({ total: 700, paid: 700, outstanding: 0 });
    expect(await owes(c)).toBe(-300);
    const one = async (id: string) => (await call<PaymentInfo>("GET", `/payments/${id}`)).body;
    expect((await one(p1.id)).advanceLeft + (await one(p2.id)).advanceLeft).toBe(300);
    expect(await one(p2.id)).toMatchObject({ amount: 400, advanceLeft: 300 });
    // Bigger again: it is part paid, and the money on it is untouched.
    expect((await edit(d, [line(pen, 12, 100)])).body).toMatchObject({ total: 1200, paid: 700, outstanding: 500 });
    expect(await owes(c)).toBe(200);
    // Far smaller: a receipt can come off the bill entirely.
    expect((await edit(d, [line(pen, 1, 100)])).body).toMatchObject({ paid: 100, payments: [{ id: p1.id, amount: 100 }] });
    expect(await owes(c)).toBe(-900);
  });

  it("wrong customer: the bill and its payment move together, unless the receipt paid other bills too", async () => {
    const a = await party("Wrong"), b = await party("Right"), d = await sell(a, [line(pen, 2, 100)]);
    const p = await pay(d, 150);
    const r = await edit({ ...d, partyId: b }, [line(pen, 2, 100)]);
    expect(r.body, r.body.message).toMatchObject({ partyId: b, paid: 150, outstanding: 50 });
    expect([await owes(a), await owes(b)]).toEqual([0, 50]);
    expect((await call<PaymentInfo>("GET", `/payments/${p.id}`)).body.partyId).toBe(b);
    for (const x of [a, b]) { const l = (await call<{ rows: LedgerRow[]; closing: number }>("GET", `/parties/${x}/ledger`)).body; expect(l.closing).toBe(x === a ? 0 : 50); }
    expect((await history(d.id))[0]).toMatch(/^Customer Wrong \d+ → Right \d+$/);
    const d2 = await sell(b, [line(pen, 1, 100)]);
    await pay(d2, 500, { rest: "advance" });
    const no = await edit({ ...d2, partyId: a }, [line(pen, 1, 100)]);
    expect(no.status).toBe(409); expect(no.body.message).toContain("cannot be changed");
    expect((await call<SalesDoc>("GET", `/sales/docs/${d2.id}`)).body.partyId).toBe(b);
  });

  it("agent commission follows the corrected bill", async () => {
    const ag = await party("Agent", { kinds: ["agent"], commissionRate: 10 }), c = await party("Via agent"), d = await sell(c, [line(pen, 10, 100)], { agentId: ag });
    await pay(d, 1000);
    const earned = async () => (await call<{ due: number }>("GET", `/commission/agents/${ag}/statement?from=2000-01-01&to=2099-12-31`)).body.due;
    expect(await earned()).toBe(100);
    await edit(d, [line(pen, 6, 100)], { agentId: ag }); expect(await earned()).toBe(60);
    await edit(d, [line(pen, 6, 100)], { agentId: ag, note: "only a note" }); expect(await earned()).toBe(60);
    await edit(d, [line(pen, 6, 100)], { agentId: null }); expect(await earned()).toBe(0);
  });

  it("date: due date follows, another financial year and a locked month are refused", async () => {
    const d = await sell(await party("Dates"), [line(pen, 1, 10)], { termsDays: 15 });
    const y = new Date(Date.parse(today) - 86400000).toISOString().slice(0, 10);
    const r = await edit(d, [line(pen, 1, 10)], { date: y, termsDays: 15 });
    expect(r.body).toMatchObject({ date: y, dueDate: new Date(Date.parse(y) + 15 * 86400000).toISOString().slice(0, 10) });
    const far = await edit(d, [line(pen, 1, 10)], { date: `${Number(today.slice(0, 4)) - 2}-05-01` });
    expect(far.status).toBe(400); expect(far.body.message).toContain("belongs to the year");
    const co = (await call("GET", "/company")).body;
    await call("PUT", "/company", { ...co, booksLockedTill: y });
    const locked = await edit(d, [line(pen, 2, 10)], { date: today });
    expect(locked.status).toBe(409); expect(locked.body.message).toContain("locked till");
    expect((await call<SalesDoc>("GET", `/sales/docs/${d.id}`)).body.editBlock).toContain("locked till");
    const open = await sell(await party("Open"), [line(pen, 1, 10)]);
    expect(open.editBlock).toBeNull();
    expect((await edit(open, [line(pen, 1, 10)], { date: y })).status).toBe(409); // cannot be moved into the locked days either
    await call("PUT", "/company", { ...co, booksLockedTill: "" });
    expect((await edit(d, [line(pen, 2, 10)])).status).toBe(200);
  });

  it("not after goods came back, with an e-way bill, or with an e-invoice; possible again once those are gone", async () => {
    const c = await party("Blocked", { gstin: "24ABCDE1234F1Z6" }), d = await sell(c, [line(pen, 4, 100, 5)]);
    const why = async () => (await call<SalesDoc>("GET", `/sales/docs/${d.id}`)).body.editBlock;
    const cn = (await call<SalesDoc>("POST", `/sales/docs/${d.id}/credit-note`, { reason: "Returned", godownId: godown, lines: [{ variantId: pen, qty: 1 }] })).body;
    expect(await why()).toContain(`Sale return ${cn.number}`);
    expect((await edit(d, [line(pen, 3, 100, 5)])).status).toBe(409);
    await call("POST", `/sales/docs/${cn.id}/cancel`, { reason: "Test cancel" });
    expect(await why()).toBeNull();
    const ew = (await call<{ id: string }>("POST", "/e-way-bills", { docId: d.id })).body.id;
    expect(await why()).toContain("e-way bill was started");
    expect((await edit(d, [line(pen, 3, 100, 5)])).status).toBe(409);
    await call("DELETE", `/e-way-bills/${ew}`);
    expect((await edit(d, [line(pen, 3, 100, 5)])).status).toBe(200);
    const irn = await call("POST", `/e-invoices/${d.id}/done`, { irn: "a".repeat(64), ackNo: "112010036563310", ackDate: today });
    expect(irn.status, JSON.stringify(irn.body)).toBe(200);
    expect(await why()).toContain("e-invoice");
    expect((await edit(d, [line(pen, 2, 100, 5)])).status).toBe(409);
  });

  it("made from an order: customer stays, and what is left on the order follows", async () => {
    const c = await party("Order"), ord = (await call<SalesDoc>("POST", "/sales/docs", { kind: "order", partyId: c, lines: [line(pen, 10, 10)] })).body;
    const inv = (await call<SalesDoc>("POST", `/sales/docs/${ord.id}/convert`, { godownId: godown }, o, { "idempotency-key": key() })).body;
    const status = async () => (await call<SalesDoc>("GET", `/sales/docs/${ord.id}`)).body.status;
    expect(await status()).toBe("invoiced");
    expect((await edit(inv, [line(pen, 6, 10)])).status).toBe(200); expect(await status()).toBe("confirmed");
    expect((await edit(inv, [line(pen, 10, 10)])).status).toBe(200); expect(await status()).toBe("invoiced");
    expect((await edit({ ...inv, partyId: await party("Other") }, [line(pen, 10, 10)])).status).toBe(409);
  });

  it("a delivery challan holds the customer and items, not the price", async () => {
    const c = await party("Challan"), d = await sell(c, [line(pen, 4, 10)]);
    expect((await call("POST", "/challans", { partyId: c, docId: d.id, lines: [{ variantId: pen, qty: 1 }] })).status).toBe(201);
    expect((await edit(d, [line(pen, 5, 10)])).status).toBe(409);
    expect((await edit(d, [line(pen, 4, 12)])).body.total).toBe(48);
  });

  it("only people who may edit sales, only this shop's bills, and never through the wrong door", async () => {
    const d = await sell(await party("Rights"), [line(pen, 1, 10)]);
    const staff = await api.joinTeam(o, "billstaff", "staff");
    const viaStaff = await edit(d, [line(pen, 1, 11)], {}, staff);
    expect(viaStaff.status).toBe(403);
    const other = await api.newOwner("billother");
    expect((await api.app.inject({ method: "PUT", url: `/teams/${other.teamId}/sales/invoices/${d.id}`, headers: { authorization: `Bearer ${other.token}` }, payload: { partyId: d.partyId, godownId: godown, lines: [line(pen, 1, 1)] } })).statusCode).toBe(404);
    expect((await call("PUT", `/purchase/bills/${d.id}`, { partyId: d.partyId, godownId: godown, lines: [line(pen, 1, 1)] })).status).toBe(404);
    expect((await edit(d, [])).status).toBe(400);
    expect((await edit(d, [line(pen, 1, 1), line(pen, 2, 1)])).status).toBe(400);
    expect((await edit(d, [line(pen, 1, 10)], { book: "ch" })).status).toBe(400);
  });

  it("a sale split in two bills stays as it is", async () => {
    const d = await sell(await party("Split"), [line(pen, 2, 100, 5)], { chPercent: 40 });
    expect(d.editBlock).toContain("two bills together");
    expect((await edit(d, [line(pen, 1, 100, 5)])).status).toBe(409);
  });
});

describe("editing a saved purchase bill", () => {
  const cost = async () => (await call<{ cost: number }>("GET", `/products/${penId}`)).body.cost;

  it("stock, GST credit, what we owe and the supplier's bill number follow", async () => {
    const v = await party("Supplier"), s = await stock(), d = await buy(v, [line(pen, 10, 20, 5)], { vendorBillNo: "A-1", vendorBillDate: today });
    const r = await edit(d, [line(pen, 12, 22, 5), line(book, 1, 40, 5)], { vendorBillNo: "A-2" });
    expect(r.status, r.body.message).toBe(200);
    expect(r.body).toMatchObject({ number: d.number, subtotal: 304, tax: 15.2, total: 319, vendorBillNo: "A-2", vendorBillDate: today });
    expect(await stock()).toBe(s + 12);
    expect(await owes(v, "purchase")).toBe(319);
    const d2 = await buy(v, [line(book, 1, 10)], { vendorBillNo: "B-1" });
    expect((await edit(d2, [line(book, 1, 10)], { vendorBillNo: "a-2 " })).status).toBe(409); // the same bill twice
    expect((await edit(d, [line(pen, 12, 22, 5)], { vendorBillNo: "A-2" })).status).toBe(200); // its own number is fine
    await call("POST", `/sales/docs/${d.id}/cancel`, { reason: "Test cancel" });
    expect(await stock()).toBe(s);
    expect((await edit({ ...d2, partyId: await party("Not a supplier", { kinds: ["customer"] }) }, [line(book, 1, 10)])).status).toBe(400);
  });

  it("the product's cost follows the corrected price", async () => {
    const p = await product("Costed"), v = p.variants[0].id as string, c = async () => (await call<{ cost: number }>("GET", `/products/${p.id}`)).body.cost;
    const vendor = await party("Cost supplier");
    await buy(vendor, [line(v, 10, 8)]);
    const d = await buy(vendor, [line(v, 10, 10)]);
    expect(await c()).toBe(9);
    await edit(d, [line(v, 10, 14)]); expect(await c()).toBe(11);
    await edit(d, [line(book, 1, 5)]); expect(await c()).toBe(8);
    expect(await cost()).toBeGreaterThanOrEqual(0);
  });

  it("goods already sold cannot be taken off the bill, and the reason names them", async () => {
    const p = await product("Lamp"), v = p.variants[0].id as string, d = await buy(await party("Sold supplier"), [line(v, 10, 10)]);
    await sell(await party("Buyer"), [line(v, 8, 20)]);
    const r = await edit(d, [line(v, 7, 10)]);
    expect(r.status).toBe(400); expect(r.body.message).toMatch(/^Some of Lamp.* already sold or moved/);
    expect(await stock(v)).toBe(2);
    expect((await edit(d, [line(v, 8, 10)])).status).toBe(200); expect(await stock(v)).toBe(0);
    expect((await edit(d, [line(v, 8, 11)])).status).toBe(200); // price only, with nothing left in stock
  });

  it("payments made stay, and the extra is an advance with the supplier", async () => {
    const v = await party("Paid supplier"), d = await buy(v, [line(pen, 10, 10)]);
    await pay(d, 100);
    expect((await edit(d, [line(pen, 6, 10)])).body).toMatchObject({ total: 60, paid: 60, outstanding: 0 });
    expect(await owes(v, "purchase")).toBe(-40);
  });

  it("made from a purchase order: price and date only", async () => {
    const v = await party("Order supplier"), po = (await call<PurchaseOrder>("POST", "/purchase/orders", { partyId: v, status: "sent", lines: [line(pen, 10, 10)] })).body;
    const d = await buy(v, [line(pen, 10, 10)], { purchaseOrderId: po.id }), s = await stock();
    const no = await edit(d, [line(pen, 9, 10)]);
    expect(no.status).toBe(409); expect(no.body.message).toContain(po.number);
    expect((await edit(d, [line(pen, 10, 12)])).body.total).toBe(120);
    expect(await stock()).toBe(s);
  });

  it("not after goods went back to the supplier", async () => {
    const d = await buy(await party("Return supplier"), [line(pen, 5, 10)]);
    const dn = await call<SalesDoc>("POST", `/sales/docs/${d.id}/credit-note`, { reason: "Damaged", godownId: godown, lines: [{ variantId: pen, qty: 1 }] });
    expect(dn.status).toBe(201);
    expect((await call<SalesDoc>("GET", `/purchase/docs/${d.id}`)).body.editBlock).toContain("Purchase return");
    expect((await edit(d, [line(pen, 4, 10)])).status).toBe(409);
  });
});
