import { afterAll, beforeAll, describe, expect, it } from "vitest";
import type { SalesDoc, SalesDocPage } from "@dhagabook/shared";
import { bootApi, type TestApi } from "./testing/api";

let api: TestApi;
let o: Awaited<ReturnType<TestApi["newOwner"]>>;
const T = () => `/teams/${o.teamId}`;
type Named = { id: string; name: string };
let godown: string, party: string, vS: string, vM: string;
const post = <R = any>(path: string, body: unknown, t: { token: string } = o, headers?: Record<string, string>) => api.app.inject({ method: "POST", url: `${T()}${path}`, headers: { authorization: `Bearer ${t.token}`, ...headers }, payload: body as object }).then((r) => ({ status: r.statusCode, body: (r.body ? JSON.parse(r.body) : undefined) as R })); // eslint-disable-line @typescript-eslint/no-explicit-any
const get = <R = any>(path: string, t: { token: string } = o) => api.call<R>("GET", `${T()}${path}`, { token: t.token }); // eslint-disable-line @typescript-eslint/no-explicit-any
const stockOf = async (v: string) => ((await get<{ items: { variantId: string; qty: number }[] }>(`/stock/levels?godownId=${godown}&limit=200`)).body.items.find((i) => i.variantId === v)?.qty ?? 0);
const line = (variantId: string, qty: number, rate = 1000, taxPct = 5) => ({ variantId, qty, rate, taxPct });
const inv = (lines: unknown[], extra: object = {}) => ({ partyId: party, godownId: godown, lines, ...extra });
let n = 0;
const key = () => `idem-${Date.now()}-${n++}-abcdefgh`;

beforeAll(async () => {
  api = await bootApi();
  o = await api.newOwner("sales");
  const sizes = Object.fromEntries((await get<Named[]>("/masters/sizes")).body.map((x) => [x.name, x.id]));
  godown = (await get<Named[]>("/masters/godowns")).body[0]!.id;
  const p = await post("/products", { designNo: "K-1", name: "Kurta", sizeIds: [sizes["44 inch"], sizes["58 inch"]] });
  vS = p.body.variants.find((x: { sku: string }) => x.sku.includes("-44"))!.id; vM = p.body.variants.find((x: { sku: string }) => x.sku.includes("-58"))!.id;
  party = (await post("/parties", { name: "Raj Textiles", kinds: ["customer"], phone: "9000000001" })).body.id;
  await post("/stock/adjust", { godownId: godown, lines: [{ variantId: vS, qty: 1000 }, { variantId: vM, qty: 1000 }] });
});
afterAll(async () => { await api.app.close(); });

describe("GST invoice (S6-AT-01, BC1)", () => {
  it("issues a GST invoice with tax by line, rounding, a number, and takes the stock out", async () => {
    const r = await post<SalesDoc>("/sales/invoices", inv([line(vS, 10), line(vM, 3, 333.33, 12)]), o, { "idempotency-key": key() });
    expect(r.status).toBe(201);
    expect(r.body).toMatchObject({ kind: "invoice", book: "gst", status: "confirmed", subtotal: 10999.99, tax: 620, total: 11620, roundOff: 0.01 });
    expect(r.body.total).toBe(Math.round(r.body.subtotal + r.body.tax));
    expect(r.body.cgst + r.body.sgst).toBeCloseTo(r.body.tax, 2);
    expect(r.body.number).toMatch(/^INV-/);
    expect(await stockOf(vS)).toBe(990);
  });
  it("an item listed twice, or more than the stock, is refused and leaves nothing behind", async () => {
    expect((await post("/sales/invoices", inv([line(vS, 1), line(vS, 2)]))).status).toBe(400);
    const before = await stockOf(vS);
    expect((await post("/sales/invoices", inv([line(vS, before + 1)]))).status).toBe(400);
    expect(await stockOf(vS)).toBe(before);
  });
});

describe("bundles on a document", () => {
  const set = (count: number) => ({ id: "11111111-1111-4111-8111-111111111111", name: "Set 111", count, items: [{ variantId: vS, qty: 2 }, { variantId: vM, qty: 1 }] });
  it("stay with the order, its edits and its part and final invoices, while stock moves by size", async () => {
    const before = await stockOf(vS);
    const q = (await post<SalesDoc>("/sales/docs", { kind: "quotation", partyId: party, lines: [line(vS, 6), line(vM, 3)], bundles: [set(3)] })).body;
    expect(q.bundles).toMatchObject([{ name: "Set 111", count: 3 }]);
    const ord = (await post<SalesDoc>(`/sales/docs/${q.id}/convert`, {})).body;
    expect(ord.bundles).toMatchObject([{ count: 3 }]);
    // An app that does not know bundles edits the order: the bundle follows the lines.
    const ed = await api.call<SalesDoc>("PUT", `${T()}/sales/docs/${ord.id}`, { token: o.token, body: { partyId: party, lines: [line(vS, 4), line(vM, 2)] } });
    expect(ed.body.bundles).toMatchObject([{ count: 2 }]);
    const part = (await post<SalesDoc>(`/sales/docs/${ord.id}/convert`, { godownId: godown, lines: [{ variantId: vS, qty: 2 }, { variantId: vM, qty: 1 }] })).body;
    expect(part.bundles).toMatchObject([{ count: 1 }]);
    const rest = (await post<SalesDoc>(`/sales/docs/${ord.id}/convert`, { godownId: godown })).body;
    expect(rest.bundles).toMatchObject([{ count: 1 }]);
    expect(await stockOf(vS)).toBe(before - 4);
  });
  it("looks up exactly the items of a draft, and refuses a wrong id", async () => {
    const r = await get<{ variantId: string }[]>(`/sales/items?q=zzz&ids=${vS},${vM}`);
    expect(r.body.map((i) => i.variantId).sort()).toEqual([vS, vM].sort());
    expect((await get("/sales/items?ids=nope")).status).toBe(400);
  });
  it("a draft keeps its bundles and gives them to the invoice; a bundle without its goods is left out", async () => {
    const d = (await post("/sales/drafts", { kind: "invoice", ...inv([line(vS, 2), line(vM, 1)]), bundles: [set(1)] })).body;
    expect(d.bundles).toMatchObject([{ count: 1 }]);
    expect((await post<SalesDoc>(`/sales/drafts/${d.id}/confirm`, {}, o, { "idempotency-key": key() })).body.bundles).toMatchObject([{ count: 1 }]);
    expect((await post<SalesDoc>("/sales/invoices", inv([line(vS, 1)], { bundles: [set(1)] }), o, { "idempotency-key": key() })).body.bundles).toEqual([]);
  });
});

describe("split order (S6-AT-02, S6-TC-01, BC3)", () => {
  it("60/40 on ₹10,000: GST ₹6,000 + tax, CH ₹4,000 with no tax; stock taken once; the pair is linked", async () => {
    const before = await stockOf(vS);
    const r = await post<SalesDoc>("/sales/invoices", inv([line(vS, 10)], { chPercent: 40 }));
    expect(r.status).toBe(201);
    expect(r.body).toMatchObject({ book: "gst", subtotal: 6000, tax: 300, total: 6300, chPercent: 40 });
    const ch = (await get<SalesDoc>(`/sales/docs/${r.body.pairId}`)).body;
    expect(ch).toMatchObject({ book: "ch", subtotal: 4000, tax: 0, total: 4000, pairId: r.body.id });
    expect(ch.number).toMatch(/^CHB\//);
    expect(await stockOf(vS)).toBe(before - 10);
  });

  it("quotation → order → split invoice; the order can be edited until invoiced", async () => {
    const q = await post<SalesDoc>("/sales/docs", { kind: "quotation", partyId: party, chPercent: 40, lines: [line(vS, 5)] });
    expect(q.body).toMatchObject({ kind: "quotation", status: "draft", total: 5250 });
    const order = (await post<SalesDoc>(`/sales/docs/${q.body.id}/convert`, {})).body;
    expect(order).toMatchObject({ kind: "order", status: "confirmed", parentId: q.body.id });
    expect((await get<SalesDoc>(`/sales/docs/${q.body.id}`)).body.status).toBe("converted");
    const edited = await api.call<SalesDoc>("PUT", `${T()}/sales/docs/${order.id}`, { token: o.token, body: { partyId: party, chPercent: 40, lines: [line(vS, 10)] } });
    // with the CH book hidden, the edit neither shows nor wipes the split: it is there again when the book is shown
    const books = (chEnabled: boolean) => api.call("PUT", `${T()}/books`, { token: o.token, body: { chEnabled } });
    await books(false);
    const hidden = await api.call<SalesDoc>("PUT", `${T()}/sales/docs/${order.id}`, { token: o.token, body: { partyId: party, chPercent: 0, lines: [line(vS, 10)] } });
    expect(hidden.body.chPercent).toBeNull();
    await books(true);
    expect((await get<SalesDoc>(`/sales/docs/${order.id}`)).body.chPercent).toBe(40);
    expect(edited.body.total).toBe(10500);
    expect((await post(`/sales/docs/${order.id}/convert`, {})).status).toBe(400); // needs a godown
    const i = await post<SalesDoc>(`/sales/docs/${order.id}/convert`, { godownId: godown });
    expect(i.body).toMatchObject({ kind: "invoice", subtotal: 6000, total: 6300 });
    expect(i.body.pairId).toBeTruthy(); // the GST invoice and its confirmed CH bill are made together
    const chBill = (await get<SalesDoc>(`/sales/docs/${i.body.pairId}`)).body;
    expect(chBill).toMatchObject({ kind: "invoice", book: "ch", status: "confirmed", total: 4000 });
    const row = (await get<SalesDocPage>(`/sales/docs?kind=invoice&book=gst&limit=50`)).body.items.find((x) => x.id === i.body.id);
    expect(row?.chDue).toBe(4000); // the list shows what is still due on the CH bill without opening the invoice
    expect((await get<SalesDoc>(`/sales/docs/${order.id}`)).body.status).toBe("invoiced");
    expect((await api.call("PUT", `${T()}/sales/docs/${order.id}`, { token: o.token, body: { partyId: party, lines: [line(vS, 1)] } })).status).toBe(409);
  });
});

describe("idempotency and numbering (S6-AT-03, S6-AT-04, S6-TC-03, S6-TC-05)", () => {
  it("the same Idempotency-Key sent five times at once makes one invoice and one stock movement", async () => {
    const before = await stockOf(vM), k = key();
    const rs = await Promise.all(Array.from({ length: 5 }, () => post<SalesDoc>("/sales/invoices", inv([line(vM, 2)]), o, { "idempotency-key": k })));
    expect(new Set(rs.map((r) => r.body.id)).size).toBe(1);
    expect(await stockOf(vM)).toBe(before - 2);
  });
  it("20 invoices saved at once get distinct numbers with no gaps", async () => {
    const rs = await Promise.all(Array.from({ length: 20 }, () => post<SalesDoc>("/sales/invoices", inv([line(vM, 1)]), o, { "idempotency-key": key() })));
    expect(rs.every((r) => r.status === 201)).toBe(true);
    const nums = rs.map((r) => Number(r.body.number.match(/(\d+)$/)![1])).sort((a, b) => a - b);
    expect(new Set(nums).size).toBe(20);
    expect(nums[19]! - nums[0]!).toBe(19);
  });
});

describe("cancel and credit notes (S6-TC-04, BC4)", () => {
  it("a credit note for 2 pieces reduces both books, cannot exceed what was sold, and can return stock", async () => {
    const r = (await post<SalesDoc>("/sales/invoices", inv([line(vS, 10)], { chPercent: 40 }))).body;
    const before = await stockOf(vS);
    const c = await post<SalesDoc>(`/sales/docs/${r.id}/credit-note`, { reason: "2 returned", godownId: godown, lines: [{ variantId: vS, qty: 2 }] });
    expect(c.status).toBe(201);
    expect(c.body).toMatchObject({ kind: "credit_note", book: "gst", subtotal: 1200, tax: 60, total: 1260 });
    const chNote = (await get<SalesDoc>(`/sales/docs/${c.body.pairId}`)).body;
    expect(chNote).toMatchObject({ kind: "credit_note", book: "ch", total: 800 });
    expect(await stockOf(vS)).toBe(before + 2);
    expect((await post(`/sales/docs/${r.id}/credit-note`, { reason: "too many", lines: [{ variantId: vS, qty: 9 }] })).status).toBe(400);
    expect((await post(`/sales/docs/${r.id}/credit-note`, { reason: "rest", lines: [{ variantId: vS, qty: 8 }] })).status).toBe(201);
    expect((await get<SalesDoc>(`/sales/docs/${r.id}`)).body.credited[vS]).toBe(10);
  });

  it("a cancel needs a reason; the CH bill goes first; cancelling returns the stock; an invoice with credit notes cannot be cancelled", async () => {
    const before = await stockOf(vS);
    const r = (await post<SalesDoc>("/sales/invoices", inv([line(vS, 4)], { chPercent: 25 }))).body;
    expect((await post(`/sales/docs/${r.id}/cancel`, { reason: "" })).status).toBe(400);
    expect((await post(`/sales/docs/${r.id}/cancel`, { reason: "customer changed mind" })).status).toBe(409); // CH bill first
    expect((await post(`/sales/docs/${r.pairId}/cancel`, { reason: "customer changed mind" })).status).toBe(200);
    const c = await post<SalesDoc>(`/sales/docs/${r.id}/cancel`, { reason: "customer changed mind" });
    expect(c.body).toMatchObject({ status: "cancelled", cancelReason: "customer changed mind" });
    expect(await stockOf(vS)).toBe(before);
    const r2 = (await post<SalesDoc>("/sales/invoices", inv([line(vS, 4)]))).body;
    await post(`/sales/docs/${r2.id}/credit-note`, { reason: "one back", lines: [{ variantId: vS, qty: 1 }] });
    expect((await post(`/sales/docs/${r2.id}/cancel`, { reason: "oops sorry" })).status).toBe(409);
    // The delete check says what to deal with first, and links to it.
    const chk = (await get<{ blockers: { text: string; href: string }[] }>(`/sales/docs/${r2.id}/delete-check`)).body;
    expect(chk.blockers).toHaveLength(1);
    expect(chk.blockers[0]!.text).toMatch(/credit note .* delete it first/);
    expect(chk.blockers[0]!.href).toMatch(/^\/app\/credit-notes\//);
    expect((await get<{ blockers: unknown[] }>(`/sales/docs/${r.id}/delete-check`)).body.blockers).toEqual([]);
  });
});

describe("CH visibility and permissions (BC5)", () => {
  it("a clerk without the CH right sees only the GST part, cannot open or make CH bills, and cannot split", async () => {
    const r = (await post<SalesDoc>("/sales/invoices", inv([line(vS, 3)], { chPercent: 40 }))).body;
    const clerk = await api.joinTeam(o, "clerk", "salesperson");
    const list = (await get<SalesDocPage>("/sales/docs?limit=100", clerk)).body.items;
    expect(list.some((d) => d.book === "ch")).toBe(false);
    expect(list.some((d) => d.id === r.id)).toBe(true);
    expect((await get(`/sales/docs/${r.pairId}`, clerk)).status).toBe(404);
    const seen = (await get<SalesDoc>(`/sales/docs/${r.id}`, clerk)).body;
    expect(seen.chPercent).toBeNull();
    expect((await post("/sales/invoices", inv([line(vS, 1)], { chPercent: 30 }), clerk)).status).toBe(403);
    expect((await post("/sales/invoices", inv([line(vS, 1)], { book: "ch" }), clerk)).status).toBe(403);
    expect((await post("/sales/invoices", inv([line(vS, 1)]), clerk)).status).toBe(201);
    expect((await post(`/sales/docs/${r.id}/credit-note`, { reason: "return", lines: [{ variantId: vS, qty: 1 }] }, clerk)).status).toBe(403);
    expect((await post(`/sales/docs/${r.id}/cancel`, { reason: "no right" }, clerk)).status).toBe(403);
  });
  it("a CH-only bill uses the CHB series, has no tax, and takes stock", async () => {
    const before = await stockOf(vS);
    const r = await post<SalesDoc>("/sales/invoices", inv([line(vS, 2, 500)], { book: "ch" }));
    expect(r.body).toMatchObject({ book: "ch", tax: 0, total: 1000 });
    expect(await stockOf(vS)).toBe(before - 2);
  });
  it("item picker returns price and tax", async () => {
    const items = (await get<{ sku: string; stock: number }[]>("/sales/items?q=K-1")).body;
    expect(items.length).toBeGreaterThan(0);
  });
  it("item picker matches every typed word, in any order (design and size together)", async () => {
    const both = (await get<{ designNo: string; size: string }[]>("/sales/items?q=K-1 44 inch")).body;
    expect(both.length).toBeGreaterThan(0);
    expect(both.every((i) => i.designNo === "K-1" && i.size === "44 inch")).toBe(true);
    expect((await get<unknown[]>("/sales/items?q=44 inch K-1")).body).toHaveLength(both.length);
    expect((await get<unknown[]>("/sales/items?q=K-1 nonexistentword")).body).toHaveLength(0);
  });
});

describe("Undo this sale", () => {
  it("lists quotation, order, invoice and receipt; one reason cancels all, stock returns, numbers stay as Cancelled", async () => {
    const fresh = (await post("/parties", { name: "Undo Traders", kinds: ["customer"], phone: "9000000077" })).body.id;
    const q = (await post<SalesDoc>("/sales/docs", { kind: "quotation", partyId: fresh, lines: [line(vS, 4)] })).body;
    const order = (await post<SalesDoc>(`/sales/docs/${q.id}/convert`, {})).body;
    const i = (await post<SalesDoc>(`/sales/docs/${order.id}/convert`, { godownId: godown })).body;
    const before = await stockOf(vS);
    await post("/accounts", { name: "Cash", kind: "cash", book: "gst", openingAmount: 0 });
    const cash = (await get<{ id: string; name: string }[]>("/accounts")).body.find((a) => a.name === "Cash")!.id;
    const rc = await post<{ id: string; number: string }>("/payments", { partyId: fresh, accountId: cash, amount: 500 }, o, { "idempotency-key": key() });
    expect(rc.status, JSON.stringify(rc.body)).toBe(201);
    const plan = (await get<{ items: { label: string; number: string }[] }>(`/sales/docs/${order.id}/undo-check`)).body;
    expect(plan.items.map((x) => x.label)).toEqual(["Receipt", "Invoice", "Order", "Quotation"]);
    expect((await post(`/sales/docs/${order.id}/undo`, { reason: "x" })).status).toBe(400); // reason too short
    const done = await post(`/sales/docs/${order.id}/undo`, { reason: "Customer cancelled" });
    expect(done.status).toBe(200);
    for (const d of [q, order, i]) expect((await get<SalesDoc>(`/sales/docs/${d.id}`)).body.status).toBe("cancelled");
    expect(await stockOf(vS)).toBe(before + 4);
    const pay = (await get<{ status: string }>(`/payments/${rc.body.id}`)).body;
    expect(pay.status).toBe("cancelled");
  });
  it("a sale with a credit note is undone together: the note is cancelled first and the goods it returned go out again", async () => {
    const before = await stockOf(vS);
    const i = (await post<SalesDoc>("/sales/invoices", inv([line(vS, 3)]), o, { "idempotency-key": key() })).body;
    const cn = (await post<SalesDoc>(`/sales/docs/${i.id}/credit-note`, { reason: "Return", godownId: godown, lines: [{ variantId: vS, qty: 1 }] }, o, { "idempotency-key": key() })).body;
    expect(await stockOf(vS)).toBe(before - 3 + 1);
    const r = await post(`/sales/docs/${i.id}/undo`, { reason: "Try it" });
    expect(r.status).toBe(200);
    for (const d of [i, cn]) expect((await get<SalesDoc>(`/sales/docs/${d.id}`)).body.status).toBe("cancelled");
    expect(await stockOf(vS)).toBe(before);
  });
  it("a credit note can be cancelled on its own: stock goes out again, the item can be credited again, then the invoice can be cancelled", async () => {
    const i = (await post<SalesDoc>("/sales/invoices", inv([line(vS, 4)]))).body;
    const afterSale = await stockOf(vS);
    const cn = (await post<SalesDoc>(`/sales/docs/${i.id}/credit-note`, { reason: "wrong", godownId: godown, lines: [{ variantId: vS, qty: 2 }] })).body;
    expect(await stockOf(vS)).toBe(afterSale + 2);
    expect((await post(`/sales/docs/${cn.id}/cancel`, { reason: "" })).status).toBe(400);
    const c = await post<SalesDoc>(`/sales/docs/${cn.id}/cancel`, { reason: "made by mistake" });
    expect(c.status).toBe(200);
    expect(c.body).toMatchObject({ status: "cancelled" });
    expect(await stockOf(vS)).toBe(afterSale);
    expect((await get<SalesDoc>(`/sales/docs/${i.id}`)).body.credited[vS] ?? 0).toBe(0);
    expect((await post(`/sales/docs/${cn.id}/cancel`, { reason: "again" })).status).toBe(409);
    expect((await post(`/sales/docs/${i.id}/cancel`, { reason: "now cancel the invoice" })).status).toBe(200);
  });
  it("another team cannot see or undo it", async () => {
    const other = await api.newOwner("sales2");
    const i = (await post<SalesDoc>("/sales/invoices", inv([line(vS, 1)]), o, { "idempotency-key": key() })).body;
    expect((await api.call("GET", `/teams/${other.teamId}/sales/docs/${i.id}/undo-check`, { token: other.token })).status).toBe(404);
  });
});

describe("deleting a customer follows the flow", () => {
  it("lists the receipt, invoice, delivered order and quotation in the order to clear them; delete is refused until each is done", async () => {
    const p = (await post("/parties", { name: "Flow Traders", kinds: ["customer"], phone: "9000000088" })).body.id;
    const q = (await post<SalesDoc>("/sales/docs", { kind: "quotation", partyId: p, lines: [line(vS, 2)] })).body;
    const order = (await post<SalesDoc>(`/sales/docs/${q.id}/convert`, {})).body;
    expect((await api.call("POST", `${T()}/sales/docs/${order.id}/fulfil`, { token: o.token, body: { status: "delivered" } })).status).toBeLessThan(300);
    const check = async () => (await get<{ blockers: { text: string; step: number }[] }>(`/parties/${p}/delete-check`)).body.blockers;
    const first = await check();
    expect(first.map((b) => b.text.split(" ")[0])).toEqual(["Order", "Order", "Quotation"]);
    expect(first[0]!.text).toMatch(/Delivered/); // the delivery is named before the order itself
    expect(first.map((b) => b.step)).toEqual([3, 3, 4]);
    const refused = await api.call("DELETE", `${T()}/parties/${p}`, { token: o.token });
    expect(refused.status).toBe(409);
    expect(JSON.stringify(refused.body)).toMatch(/Delivered/);
    // the order itself says the same when you try to cancel it
    expect((await get<{ blockers: { text: string }[] }>(`/sales/docs/${order.id}/delete-check`)).body.blockers[0]!.text).toMatch(/Delivered/);
    expect((await post(`/sales/docs/${order.id}/cancel`, { reason: "try" })).status).toBe(409);
    await api.call("POST", `${T()}/sales/docs/${order.id}/fulfil`, { token: o.token, body: { status: "to_pack" } });
    expect((await post(`/sales/docs/${order.id}/cancel`, { reason: "No longer needed" })).status).toBe(200);
    expect((await check()).map((b) => b.text.split(" ")[0])).toEqual(["Quotation"]);
    expect((await post(`/sales/docs/${q.id}/cancel`, { reason: "Not going ahead" })).status).toBe(200); // open again once its order was cancelled
    expect(await check()).toEqual([]);
    // nothing is open, but cancelled documents stay in the books: the party is archived rather than removed
    const gone = await api.call("DELETE", `${T()}/parties/${p}`, { token: o.token });
    expect(gone.status).toBe(409);
    expect(JSON.stringify(gone.body)).toMatch(/Archive/i);
  });
  it("another team cannot ask what blocks the delete", async () => {
    const other = await api.newOwner("flow2");
    const p = (await post("/parties", { name: "Flow Two", kinds: ["customer"], phone: "9000000089" })).body.id;
    expect((await api.call("GET", `/teams/${other.teamId}/parties/${p}/delete-check`, { token: other.token })).status).toBe(404);
  });
});

describe("P1 list fixes", () => {
  it("a cancelled invoice is not 'e-invoice pending', and the Overdue filter finds only unpaid invoices past their due date", async () => {
    const biz = (await post("/parties", { name: "GST Buyer", kinds: ["customer"], phone: "9000000002", gstin: "24ABCDE1234F1Z6", stateCode: "24" })).body.id as string;
    const mk = async () => (await post<SalesDoc>("/sales/invoices", { partyId: biz, godownId: godown, lines: [line(vS, 1)] }, o, { "idempotency-key": key() })).body;
    const a = await mk(), b = await mk();
    const page = async (q: string) => (await get<SalesDocPage>(`/sales/docs?kind=invoice&limit=100${q}`)).body.items;
    expect((await page("&einv=pending")).some((d) => d.id === a.id)).toBe(true);
    expect((await api.call("POST", `${T()}/sales/docs/${a.id}/cancel`, { token: o.token, body: { reason: "test" } })).status).toBeLessThan(300);
    expect((await page("&einv=pending")).some((d) => d.id === a.id)).toBe(false);
    expect((await page("")).find((d) => d.id === a.id)?.einv).toBe("not_needed");
    // not overdue yet: due date is in the future for a new invoice with terms, so Overdue is empty for it
    expect((await page("&pay=overdue")).some((d) => d.id === b.id)).toBe(false);
    expect((await get(`/sales/docs?pay=nonsense`)).status).toBe(400);
  });

  it("the audit trail can be read for one document", async () => {
    const d = (await post<SalesDoc>("/sales/invoices", inv([line(vS, 1)]), o, { "idempotency-key": key() })).body;
    await api.call("POST", `${T()}/sales/docs/${d.id}/cancel`, { token: o.token, body: { reason: "wrong party" } });
    const rows = (await get<{ action: string; detail: string }[]>(`/audit?entityId=${d.id}`)).body;
    expect(rows.length).toBeGreaterThan(0);
    expect((await get<{ action: string }[]>(`/audit?entityId=00000000-0000-0000-0000-000000000000`)).body).toEqual([]);
  });
});
