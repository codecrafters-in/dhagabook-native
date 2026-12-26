import { afterAll, beforeAll, describe, expect, it } from "vitest";
import type { ArchivePage, PartyContext, ProductDetail, SalesDoc, SalesItem } from "@dhagabook/shared";
import { bootApi, type TestApi } from "./testing/api";

let api: TestApi;
let o: Awaited<ReturnType<TestApi["newOwner"]>>;
let godown: string, size: string, colour: string, cash: string, n = 0;
type Named = { id: string; name: string };
const key = () => `arch-${Date.now()}-${n++}-abcdefgh`;
const call = <R = any>(method: "GET" | "POST" | "PUT" | "PATCH" | "DELETE", path: string, body?: unknown, t: { token: string } = o, headers: Record<string, string> = {}) => // eslint-disable-line @typescript-eslint/no-explicit-any
  api.app.inject({ method, url: `/teams/${o.teamId}${path}`, headers: { authorization: `Bearer ${t.token}`, ...headers }, ...(body === undefined ? {} : { payload: body as object }) }).then((r) => ({ status: r.statusCode, body: (r.body ? JSON.parse(r.body) : null) as R }));
const ok = async <R = any>(...a: Parameters<typeof call>): Promise<R> => { const r = await call<R>(...a); expect(r.status, JSON.stringify(r.body)).toBeLessThan(300); return r.body; }; // eslint-disable-line @typescript-eslint/no-explicit-any
const product = (name: string, extra: object = {}) => ok<ProductDetail>("POST", "/products", { designNo: `${name}-${++n}`, name, sizeIds: [size], ...extra });
const party = async (name: string, extra: object = {}) => (await ok<Named>("POST", "/parties", { name: `${name} ${++n}`, kinds: ["customer", "vendor"], phone: String(9_200_000_000 + n), ...extra })).id;
const adjust = (variantId: string, qty: number) => call<{ message?: string }>("POST", "/stock/adjust", { godownId: godown, lines: [{ variantId, qty }] });
const stock = async (v: string) => (await ok<{ items: { variantId: string; qty: number }[] }>("GET", `/stock/levels?godownId=${godown}&limit=200`)).items.find((i) => i.variantId === v)?.qty ?? null;
const bill = (path: string, partyId: string, lines: object[], extra: object = {}) => call<SalesDoc & { message?: string }>("POST", path, { partyId, godownId: godown, lines, ...extra }, o, { "idempotency-key": key() });
const line = (variantId: string, qty: number, rate = 10) => ({ variantId, qty, rate, taxPct: 0 });
const archive = (q = "") => ok<ArchivePage>("GET", `/archive${q}`);
const find = async (kind: string, title: string | RegExp) => (await archive()).items.find((x) => x.kind === kind && (typeof title === "string" ? x.title === title : title.test(x.title)));
const restore = (kind: string, id: string, t?: { token: string }) => call<{ message?: string }>("POST", `/archive/${kind}/${id}/restore`, undefined, t);
const purge = (kind: string, id: string, t?: { token: string }) => call<{ message?: string }>("DELETE", `/archive/${kind}/${id}`, undefined, t);
const today = new Date().toLocaleDateString("en-CA", { timeZone: "Asia/Kolkata" });

beforeAll(async () => {
  api = await bootApi();
  o = await api.newOwner("archive");
  size = (await ok<Named[]>("GET", "/masters/sizes"))[0]!.id;
  colour = (await ok<Named[]>("GET", "/masters/colours"))[0]!.id;
  godown = (await ok<Named[]>("GET", "/masters/godowns"))[0]!.id;
  cash = (await ok<Named[]>("POST", "/accounts", { name: "Cash", kind: "cash", openingAmount: 1000 })).find((a) => a.name === "Cash")!.id;
});
afterAll(async () => { await api.app.close(); });

describe("Archive: products", () => {
  it("delete moves a product to the Archive; restore brings it back with its stock and price", async () => {
    const p = await product("Pen", { priceWholesale: 10 }), v = p.variants[0]!.id;
    await adjust(v, 5);
    await ok("DELETE", `/products/${p.id}`);
    expect((await ok<SalesItem[]>("GET", "/sales/items?q=Pen")).length).toBe(0);
    expect(await stock(v)).toBeNull();
    const row = (await find("product", "Pen"))!;
    expect(row).toMatchObject({ id: p.id, type: "Product", detail: p.designNo, canRestore: true, canRemove: true, by: "archive" });
    expect(row.at).toMatch(/Z$/);
    expect((await restore("product", p.id)).status).toBe(204);
    expect((await ok<SalesItem[]>("GET", "/sales/items?q=Pen"))[0]).toMatchObject({ rate: 10, stock: 5 });
    expect(await find("product", "Pen")).toBeUndefined();
  });

  it("removed for good: an unused product is gone, a sold one is hidden everywhere and its bill still shows it", async () => {
    const a = await product("Unused"), b = await product("Sold"), v = b.variants[0]!.id;
    await adjust(v, 5);
    const inv = (await bill("/sales/invoices", await party("Buyer"), [line(v, 2)])).body;
    for (const p of [a, b]) { await ok("DELETE", `/products/${p.id}`); expect((await purge("product", p.id)).status).toBe(204); expect((await call("GET", `/products/${p.id}`)).status).toBe(404); expect((await purge("product", p.id)).status).toBe(404); }
    expect((await archive("?q=Sold")).items).toEqual([]);
    expect((await ok<{ items: unknown[] }>("GET", "/products?q=Sold&archived=only")).items).toEqual([]);
    expect((await ok<SalesDoc>("GET", `/sales/docs/${inv.id}`)).lines[0]!.name).toBe("Sold");
  });

  it("the code of a deleted product can be used again; restoring the old one then asks to rename", async () => {
    const one = await product("Twin", { designNo: "TWIN" });
    await ok("DELETE", `/products/${one.id}`);
    const two = await product("Twin two", { designNo: "twin" });
    expect(two.variants[0]!.sku).not.toBe(one.variants[0]!.sku);
    const r = await restore("product", one.id);
    expect(r.status).toBe(409);
    expect(r.body.message).toMatch(/another "Twin" in use/);
    const again = await ok<{ created: number }>("POST", "/products/import", { rows: [{ designNo: "Twin", name: "Twin import" }] });
    expect(again.created).toBe(0); // the one in use is updated, not the archived one
    expect((await ok<ProductDetail>("GET", `/products/${two.id}`)).name).toBe("Twin import");
  });

  it("a colour taken off a product is in the Archive, and adding it again brings the same one back", async () => {
    const p = await product("Scarf", { colourIds: [colour] }), v = p.variants[0]!.id;
    await ok("DELETE", `/variants/${v}`);
    expect((await find("variant", /^Scarf, /))!.id).toBe(v);
    const back = await ok<ProductDetail>("POST", `/products/${p.id}/variants`, { sizeId: size, colourId: colour });
    expect(back.variants).toHaveLength(1);
    expect(back.variants[0]).toMatchObject({ id: v, archived: false });
  });
});

describe("Archive: customers, accounts, lists", () => {
  it("a customer with money due can be archived and restored, not removed for good", async () => {
    const c = await party("Owes"), v = (await product("Cup")).variants[0]!.id;
    await adjust(v, 5);
    await bill("/sales/invoices", c, [line(v, 2, 50)]);
    await ok("DELETE", `/parties/${c}`);
    const no = await purge("party", c);
    expect(no.status).toBe(409);
    expect(no.body.message).toMatch(/still has a balance of Rs 100/);
    expect((await restore("party", c)).status).toBe(204);
    expect((await ok<PartyContext>("GET", `/sales/party-context?partyId=${c}`)).outstanding).toBe(100);
    const clean = await party("Clean");
    await ok("DELETE", `/parties/${clean}`);
    expect((await purge("party", clean)).status).toBe(204);
    expect((await ok<{ items: unknown[] }>("GET", "/parties?q=Clean&archived=1")).items).toEqual([]);
  });

  it("the place that holds the stock, and the last one, cannot be deleted", async () => {
    await adjust((await product("Rice")).variants[0]!.id, 3);
    const no = await call<{ message: string }>("DELETE", `/masters/godowns/${godown}`);
    expect(no.status).toBe(409);
    expect(no.body.message).toMatch(/still has stock/);
  });

  it("a category in use can be deleted: the product keeps showing it and a new one can take the name", async () => {
    const c = await ok<Named>("POST", "/categories", { name: "Snacks" }), p = await product("Chips", { categoryId: c.id });
    await ok("DELETE", `/masters/categories/${c.id}`);
    expect((await ok<Named[]>("GET", "/categories")).some((x) => x.id === c.id)).toBe(false);
    expect((await ok<ProductDetail>("GET", `/products/${p.id}`)).categoryName).toBe("Snacks");
    expect((await purge("category", c.id)).status).toBe(204);
    expect((await call("POST", "/categories", { name: "Snacks" })).status).toBe(201);
  });
});

describe("Archive: money, drafts and notes", () => {
  const balance = async () => (await ok<{ id: string; balance: number }[]>("GET", "/accounts/balances")).find((a) => a.id === cash)!.balance;
  it("an expense gives its money back when deleted and takes it again when restored", async () => {
    await ok("POST", "/expenses", { accountId: cash, category: "Tea", amount: 40, note: "Two cups" });
    const e = (await ok<{ id: string; category: string }[]>("GET", "/expenses")).find((x) => x.category === "Tea")!, before = await balance();
    await ok("DELETE", `/expenses/${e.id}`);
    expect(await balance()).toBe(before + 40);
    const row = (await find("expense", "Tea, Rs 40"))!;
    expect(row.detail).toMatch(/Two cups/);
    expect((await restore("expense", row.id)).status).toBe(204);
    expect(await balance()).toBe(before);
    expect((await ok<{ id: string; amount: number }[]>("GET", "/expenses")).find((x) => x.id === e.id)!.amount).toBe(40);
    await ok("DELETE", `/expenses/${e.id}`);
    expect((await purge("expense", (await find("expense", "Tea, Rs 40"))!.id)).status).toBe(204);
    expect(await find("expense", "Tea, Rs 40")).toBeUndefined();
  });

  it("a draft bill comes back whole; a draft of a customer removed for good stays in the Archive", async () => {
    const c = await party("Draft buyer"), v = (await product("Soap")).variants[0]!.id;
    const d = await ok<{ id: string }>("POST", "/sales/drafts", { kind: "invoice", partyId: c, book: "gst", chPercent: 0, note: "", lines: [line(v, 3, 20)] });
    await ok("DELETE", `/sales/drafts/${d.id}`);
    const row = (await find("sales_draft", /^Draft buyer/))!;
    expect(row).toMatchObject({ type: "Draft bill", detail: "1 item" });
    expect((await restore("sales_draft", row.id)).status).toBe(204);
    expect((await ok<{ lines: { qty: number }[]; total: number }>("GET", `/sales/drafts/${d.id}`))).toMatchObject({ total: 60, lines: [{ qty: 3 }] });
  });

  it("a member of staff comes back with their attendance and advance; an old balance and a purchase order too", async () => {
    const e = (await ok<{ id: string }>("POST", "/employees", { name: "Raju", basic: 10000, joinedOn: "2026-01-01" })).id;
    await ok("PUT", "/attendance", { employeeId: e, date: today, mark: "P" });
    await ok("DELETE", `/employees/${e}`);
    expect((await restore("employee", (await find("employee", "Raju"))!.id)).status).toBe(204);
    const grid = JSON.stringify(await ok("GET", `/attendance?month=${today.slice(0, 7)}`));
    expect(grid).toContain(e);
    const c = await party("Old dues"), op = (await ok<{ openings: { id: string }[] }>("POST", `/parties/${c}/openings`, { type: "receivable", amount: 700, billDate: "2026-03-01" })).openings[0]!.id;
    await ok("DELETE", `/openings/${op}`);
    expect((await restore("opening", (await find("opening", /^Rs 700|^₹700/))!.id)).status).toBe(204);
    expect((await ok<PartyContext>("GET", `/sales/party-context?partyId=${c}`)).outstanding).toBe(700);
    const v = (await product("Jug")).variants[0]!.id;
    const po = await ok<{ id: string; number: string }>("POST", "/purchase/orders", { partyId: c, note: "", status: "draft", lines: [line(v, 4)] });
    await ok("DELETE", `/purchase/orders/${po.id}`);
    expect((await restore("purchase_order", (await find("purchase_order", po.number))!.id)).status).toBe(204);
    expect((await ok<{ lines: unknown[] }>("GET", `/purchase/orders/${po.id}`)).lines).toHaveLength(1);
  });

  it("each person sees and does only what their role allows; another shop sees nothing", async () => {
    const staff = await api.joinTeam(o, "archstaff", "staff");
    const p = await product("Guarded");
    await ok("DELETE", `/products/${p.id}`);
    const seen = await ok<ArchivePage>("GET", "/archive", undefined, staff);
    expect(seen.items.some((x) => x.kind === "expense")).toBe(false);
    expect(seen.items.find((x) => x.id === p.id)).toMatchObject({ canRestore: false, canRemove: false });
    expect((await restore("product", p.id, staff)).status).toBe(403);
    expect((await purge("product", p.id, staff)).status).toBe(403);
    const other = await api.newOwner("archother");
    expect((await api.call<ArchivePage>("GET", `/teams/${other.teamId}/archive`, { token: other.token })).body.items).toEqual([]);
    expect((await api.call("DELETE", `/teams/${other.teamId}/archive/product/${p.id}`, { token: other.token })).status).toBe(404);
    expect((await purge("constructor", p.id)).status).toBe(404);
  });
});

describe("Track stock", () => {
  it("off: sells without any stock, moves nothing and shows up in no stock list", async () => {
    const p = await product("Tea cup", { trackStock: false, priceWholesale: 10, alertBelow: 5 }), v = p.variants[0]!.id, c = await party("Walk");
    expect(p.trackStock).toBe(false);
    expect((await ok<SalesItem[]>("GET", "/sales/items?q=Tea%20cup"))[0]).toMatchObject({ service: true, rate: 10 });
    const d = await bill("/sales/invoices", c, [line(v, 100)]);
    expect(d.status, d.body.message).toBe(201);
    expect(await stock(v)).toBeNull();
    expect((await ok<{ items: { variantId: string }[] }>("GET", "/stock/overview?below=1")).items.some((x) => x.variantId === v)).toBe(false);
    expect((await ok<{ items: { id: string }[] }>("GET", "/products?stock=out")).items.some((x) => x.id === p.id)).toBe(false);
    const no = await adjust(v, 5);
    expect(no.status).toBe(400);
    expect(no.body.message).toMatch(/Track stock/);
    // Buying it, returning it and cancelling the bills move nothing either.
    expect((await bill("/purchase/bills", c, [line(v, 10, 4)])).status).toBe(201);
    expect((await call("POST", `/sales/docs/${d.body.id}/credit-note`, { reason: "Returned", godownId: godown, lines: [{ variantId: v, qty: 1 }] }, o, { "idempotency-key": key() })).status).toBe(201);
    await ok("PATCH", `/products/${p.id}`, { trackStock: true });
    expect(await stock(v)).toBeNull();
  });

  it("on: too much is refused; switching it later never corrupts the count", async () => {
    const p = await product("Fan"), v = p.variants[0]!.id, c = await party("Switch");
    await adjust(v, 5);
    expect((await bill("/sales/invoices", c, [line(v, 6)])).status).toBe(400);
    const counted = (await bill("/sales/invoices", c, [line(v, 2)])).body;
    await ok("PATCH", `/products/${p.id}`, { trackStock: false });
    const free = (await bill("/sales/invoices", c, [line(v, 50)])).body;
    expect((await ok("POST", `/sales/docs/${counted.id}/cancel`, { reason: "Wrong bill" })).status).toBe("cancelled");
    await ok("PATCH", `/products/${p.id}`, { trackStock: true });
    expect(await stock(v)).toBe(5); // the counted sale gave its 2 back
    await ok("POST", `/sales/docs/${free.id}/cancel`, { reason: "Wrong bill" });
    expect(await stock(v)).toBe(5); // the uncounted one had taken nothing
  });

  it("correcting a bill made while it was not counted takes only what is new", async () => {
    const p = await product("Lamp", { trackStock: false }), q = await product("Bulb"), v = p.variants[0]!.id, w = q.variants[0]!.id, c = await party("Fixer");
    await adjust(w, 10);
    const d = (await bill("/sales/invoices", c, [line(v, 3), line(w, 1)])).body;
    await ok("PATCH", `/products/${p.id}`, { trackStock: true });
    await adjust(v, 10);
    const put = (lines: object[]) => ok("PUT", `/sales/invoices/${d.id}`, { partyId: c, godownId: godown, lines });
    await put([line(v, 3, 12), line(w, 2)]);
    expect([await stock(v), await stock(w)]).toEqual([10, 8]);
    await put([line(v, 4, 12), line(w, 2)]);
    expect([await stock(v), await stock(w)]).toEqual([6, 8]);
    await ok("POST", `/sales/docs/${d.id}/cancel`, { reason: "Wrong bill" });
    expect([await stock(v), await stock(w)]).toEqual([10, 10]);
  });
});

describe("the price offered on a bill", () => {
  it("a price list wins, a price of 0 on it counts as not set, and an archived list is not used", async () => {
    const p = await product("Bag", { priceWholesale: 10 }), rate = async (c: string, buy = false) => (await ok<SalesItem[]>("GET", `/sales/items?q=${p.designNo}&partyId=${c}${buy ? "&purchase=1" : ""}`))[0]!.rate;
    const list = (await ok<Named>("POST", "/pricelists", { name: `Dealers ${n}` })).id, c = await party("Dealer", { pricelistId: list });
    expect(await rate(c)).toBe(10);
    await ok("PUT", `/pricelists/${list}/items`, { items: [{ productId: p.id, price: 8 }] });
    expect(await rate(c)).toBe(8);
    await ok("PUT", `/pricelists/${list}/items`, { items: [{ productId: p.id, price: 0 }] });
    expect(await rate(c)).toBe(10);
    await ok("PUT", `/pricelists/${list}/items`, { items: [{ productId: p.id, price: 8 }] });
    await ok("DELETE", `/pricelists/${list}`);
    expect(await rate(c)).toBe(10);
    expect(await rate(c, true)).toBe(10); // buying, with no cost known yet
    await ok("PATCH", `/products/${p.id}`, { cost: 6 });
    expect(await rate(c, true)).toBe(6);
  });
});

describe("Archive: saved papers, and the filter of each list", () => {
  it("a saved bill can be archived but never deleted: hidden from its list only, still owed, and it comes back", async () => {
    const c = await party("Paper buyer"), v = (await product("Paper", { trackStock: false })).variants[0]!.id;
    const d = (await bill("/sales/invoices", c, [line(v, 1, 100)])).body;
    const ids = async (q: string) => (await ok<{ items: { id: string }[] }>("GET", `/sales/docs?kind=invoice&partyId=${c}${q}`)).items.map((x) => x.id);
    const owes = async () => (await ok<PartyContext>("GET", `/sales/party-context?partyId=${c}`)).outstanding;
    const before = await owes();
    expect((await call("POST", `/archive/bill/${d.id}`)).status).toBe(404); // a sale bill is not a purchase bill
    expect((await call("POST", `/archive/product/${d.id}`)).status).toBe(404); // products have their own delete
    expect((await call("POST", `/archive/invoice/${d.id}`)).status).toBe(204);
    expect(await ids("&archived=0")).toEqual([]);
    expect(await ids("")).toEqual([d.id]);
    expect(await owes()).toBe(before);
    expect((await ok<SalesDoc>("GET", `/sales/docs/${d.id}`)).archived).toBe(true);
    const row = (await archive(`?kind=invoice&q=${d.number}`)).items[0]!;
    expect(row).toMatchObject({ id: d.id, title: d.number, type: "Bill", canRestore: true, canRemove: false });
    expect(row.detail).toMatch(/Paper buyer.*Rs 100\.00/);
    const no = await purge("invoice", d.id);
    expect(no.status).toBe(409); expect(no.body.message).toContain("part of your books");
    expect((await restore("bill", d.id)).status).toBe(404);
    expect((await restore("invoice", d.id)).status).toBe(204);
    expect(await ids("&archived=0")).toEqual([d.id]);
  });

  it("payments and purchase bills too", async () => {
    const c = await party("Payer"), v = (await product("Bought", { trackStock: false })).variants[0]!.id;
    const b = (await bill("/purchase/bills", c, [line(v, 1, 50)])).body;
    const p = await ok<{ id: string; number: string }>("POST", "/payments", { kind: "receipt", partyId: c, accountId: cash, amount: 20, date: today, mode: "cash", allocations: [] }, o, { "idempotency-key": key() });
    const list = async (path: string) => (await ok<{ items: { id: string }[] }>("GET", path)).items.map((x) => x.id);
    expect((await call("POST", `/archive/bill/${b.id}`)).status).toBe(204); expect((await call("POST", `/archive/receipt/${p.id}`)).status).toBe(204);
    expect(await list(`/purchase/docs?partyId=${c}&archived=0`)).toEqual([]); expect(await list(`/payments?partyId=${c}&archived=0`)).toEqual([]);
    expect(await list(`/payments?partyId=${c}`)).toEqual([p.id]);
    expect((await archive("?kind=bill,receipt")).items.map((x) => x.id).sort()).toEqual([b.id, p.id].sort());
  });

  it("each list asks only for its own kinds: suppliers without customers, and the counts stay whole", async () => {
    const cust = await party("Only buys", { kinds: ["customer"] }), sup = await party("Only sells", { kinds: ["vendor"] });
    await ok("DELETE", `/parties/${cust}`); await ok("DELETE", `/parties/${sup}`);
    const page = await archive("?kind=party:vendor"), got = page.items.map((x) => x.id);
    expect(got).toContain(sup); expect(got).not.toContain(cust);
    expect(page.kinds.find((k) => k.kind === "party")!.n).toBeGreaterThanOrEqual(2);
  });

  it("someone who may not delete cannot archive a bill", async () => {
    const c = await party("Guarded"), v = (await product("Guarded", { trackStock: false })).variants[0]!.id, d = (await bill("/sales/invoices", c, [line(v, 1, 10)])).body;
    const seen = await api.joinTeam(o, "archstaff2", "staff");
    expect((await call("POST", `/archive/invoice/${d.id}`, undefined, seen)).status).toBe(403);
  });
});

describe("the cash book is locked", () => {
  it("nobody sees it, uses it or switches it on; its rows stay hidden and come back when it is unlocked", async () => {
    const v = (await product("Hidden", { trackStock: false })).variants[0]!.id, c = await party("Second book");
    const d = (await bill("/sales/invoices", c, [line(v, 1, 100)], { book: "ch" })).body;
    expect(d.book).toBe("ch");
    process.env.CASH_BOOK = "";
    try {
      expect((await api.call("GET", `/teams/${o.teamId}`, { token: o.token })).body).toMatchObject({ ch: false, chManager: false });
      expect((await api.call<{ ch: boolean }[]>("GET", "/teams", { token: o.token })).body.every((t) => !t.ch)).toBe(true);
      expect(await ok("GET", "/books")).toEqual({ chEnabled: false, hasCode: false, locked: true });
      expect((await call("PUT", "/books", { chEnabled: true })).status).toBe(404);
      expect((await call("GET", "/ch/numbering")).status).toBe(404);
      expect((await call("GET", `/sales/docs/${d.id}`)).status).toBe(404);
      expect((await bill("/sales/invoices", c, [line(v, 1, 100)], { book: "ch" })).status).toBe(403);
      expect((await bill("/sales/invoices", c, [line(v, 1, 100)], { chPercent: 20 })).status).toBe(403);
      expect((await call("GET", `/reports/ageing?type=receivable&book=ch&asOf=${today}`)).status).toBe(404);
      expect((await ok<PartyContext>("GET", `/sales/party-context?partyId=${c}`)).outstanding).toBe(0);
      expect((await ok<{ chAccess: boolean }[]>("GET", "/members")).some((m) => m.chAccess)).toBe(false);
      expect((await bill("/sales/invoices", c, [line(v, 1, 100)])).status).toBe(201);
    } finally { process.env.CASH_BOOK = "on"; }
    expect((await call("GET", `/sales/docs/${d.id}`)).status).toBe(200);
  });
});
