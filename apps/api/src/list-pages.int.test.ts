import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { bootApi, type TestApi } from "./testing/api";

/** Lists asked by page number: every row once, how many there are in all, and the order holds across the pages. */
let api: TestApi;
let o: Awaited<ReturnType<TestApi["newOwner"]>>;
type Row = { id: string; total: number; amount: number; name: string; owes: number; status: string; partyName: string };
type Page = { items: Row[]; found?: number; nextCursor: string | null };
let n = 0, variantId = "";
const T = () => `/teams/${o.teamId}`;
const post = async (path: string, payload: object) => {
  const r = await api.app.inject({ method: "POST", url: `${T()}${path}`, headers: { authorization: `Bearer ${o.token}`, "idempotency-key": `lp-${Date.now()}-${n++}-abcdefgh` }, payload });
  expect([200, 201], r.body).toContain(r.statusCode);
  return r.json();
};
const get = async (path: string) => { const r = await api.call<Page>("GET", `${T()}${path}`, { token: o.token }); expect(r.status, path).toBe(200); return r.body; };
const all = async (path: string) => {
  const rows: Row[] = [];
  for (let page = 1; page < 9; page++) { const p = await get(`${path}&page=${page}&limit=2`); rows.push(...p.items); expect(p.found, path).toBe(5); if (!p.items.length) break; }
  expect(new Set(rows.map((r) => r.id)).size, path).toBe(5);
  expect(rows, path).toHaveLength(5);
  return rows;
};
const QTY = [3, 1, 5, 2, 4];

beforeAll(async () => {
  api = await bootApi();
  o = await api.newOwner("pages");
  const first = async (k: string) => (await api.call<{ id: string }[]>("GET", `${T()}/masters/${k}`, { token: o.token })).body[0]!.id;
  const godownId = await first("godowns");
  variantId = (await post("/products", { designNo: "LP-1", name: "Cloth", sizeIds: [await first("sizes")] })).variants[0].id;
  await post("/stock/adjust", { godownId, lines: [{ variantId, qty: 100 }] });
  await post("/accounts", { name: "Till", kind: "cash", book: "gst", openingAmount: 0 });
  const accountId = (await api.call<{ id: string; name: string }[]>("GET", `${T()}/accounts`, { token: o.token })).body.find((a) => a.name === "Till")!.id;
  for (const [i, qty] of QTY.entries()) {
    const partyId = (await post("/parties", { name: `Page ${"EBADC"[i]}`, kinds: ["customer", "vendor"], phone: `98765000${10 + i}` })).id;
    const lines = [{ variantId, qty, rate: 100 }];
    await post("/sales/invoices", { partyId, godownId, lines });
    await post("/purchase/orders", { partyId, lines });
    await post("/payments", { partyId, accountId, amount: qty * 10 });
  }
});
afterAll(async () => { await api.app.close(); });

describe("lists by page number", () => {
  const desc = (xs: number[]) => expect(xs).toEqual([...xs].sort((a, b) => b - a));
  it("invoices", async () => {
    desc((await all("/sales/docs?kind=invoice&sort=high")).map((r) => r.total));
    desc((await all("/sales/docs?kind=invoice&sort=low")).map((r) => -r.total));
    expect((await all("/sales/docs?kind=invoice&sort=party")).map((r) => r.partyName)).toEqual(["Page A", "Page B", "Page C", "Page D", "Page E"]);
    for (const s of ["old", "due", "number", "new"]) await all(`/sales/docs?kind=invoice&sort=${s}`);
  });
  it("active leaves cancelled ones out", async () => {
    const { id: partyId } = (await get("/parties?q=Page&page=1")).items[0]!, lines = [{ variantId, qty: 1, rate: 100 }];
    const [a, b] = [await post("/sales/docs", { kind: "quotation", partyId, lines }), await post("/sales/docs", { kind: "quotation", partyId, lines })];
    await post(`/sales/docs/${a.id}/cancel`, { reason: "Test" });
    const ids = async (status: string) => (await get(`/sales/docs?kind=quotation&status=${status}&page=1`)).items.map((r) => r.id);
    expect(await ids("active")).toEqual([b.id]);
    expect(await ids("cancelled")).toEqual([a.id]);
  });
  it("purchase orders, payments and parties", async () => {
    desc((await all("/purchase/orders?sort=high")).map((r) => r.total));
    for (const s of ["old", "due", "new"]) await all(`/purchase/orders?sort=${s}`);
    desc((await all("/payments?kind=receipt&sort=high")).map((r) => r.amount));
    for (const s of ["old", "low", "new"]) await all(`/payments?kind=receipt&sort=${s}`);
    expect((await all("/parties?q=Page&sort=name")).map((r) => r.name)).toEqual(["Page A", "Page B", "Page C", "Page D", "Page E"]);
    desc((await all("/parties?q=Page&sort=balance")).map((r) => r.owes));
  });
  it("without a page number the cursor still works and nothing is counted", async () => {
    const a = await get("/parties?q=Page&limit=3"), b = await get(`/parties?q=Page&limit=3&cursor=${a.nextCursor}`);
    expect(a.found).toBeUndefined();
    expect(new Set([...a.items, ...b.items].map((r) => r.id)).size).toBe(5);
  });
});
