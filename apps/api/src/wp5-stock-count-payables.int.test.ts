import { afterAll, beforeAll, describe, expect, it } from "vitest";
import type { CountDetail, JobWorkRow, LedgerRow, ProductPage, StockOverview } from "@dhagabook/shared";
import { bootApi, type TestApi } from "./testing/api";

let api: TestApi;
let o: Awaited<ReturnType<TestApi["newOwner"]>>;
const call = <R = any>(method: string, path: string, body?: unknown) => api.call<R>(method, `/teams/${o.teamId}${path}`, { token: o.token, body }); // eslint-disable-line @typescript-eslint/no-explicit-any
let main: string, second: string, cloth: string, cloth2: string, vendor: string, productId: string;

beforeAll(async () => {
  api = await bootApi();
  o = await api.newOwner("wp5");
  const sizes = (await call("GET", "/masters/sizes")).body as { id: string }[];
  main = (await call("GET", "/masters/godowns")).body[0].id;
  second = (await call("POST", "/masters/godowns", { name: "Godown 2" })).body.id;
  const p = (await call("POST", "/products", { designNo: "AUD-1", name: "Cotton", cost: 100, alertBelow: 50, sizeIds: [sizes[0]!.id] })).body;
  productId = p.id; cloth = p.variants[0].id;
  cloth2 = (await call("POST", "/products", { designNo: "AUD-2", name: "Linen", cost: 10, sizeIds: [sizes[0]!.id] })).body.variants[0].id;
  vendor = (await call("POST", "/parties", { name: "Dyer", kinds: ["vendor"], phone: "9100000011" })).body.id;
  await call("POST", "/stock/adjust", { godownId: main, lines: [{ variantId: cloth, qty: 10 }, { variantId: cloth2, qty: 500 }] });
});
afterAll(async () => { await api.app.close(); });

describe("one alert level everywhere (stock-001)", () => {
  it("the level saved on the product drives Stock, its Below alert count, the Products badge and Home", async () => {
    const ov = (await call<StockOverview>("GET", "/stock/overview")).body;
    expect(ov.items.find((i) => i.variantId === cloth)).toMatchObject({ alertBelow: 50, low: true });
    expect(ov.kpis.belowAlert).toBe(1);
    expect((await call<StockOverview>("GET", "/stock/overview?below=1")).body.items.map((i) => i.variantId)).toEqual([cloth]);
    const prod = (await call<ProductPage>("GET", "/products")).body.items.find((i) => i.id === productId)!;
    expect(prod.lowCount).toBe(1);
    const home = (await call<{ low: { productId: string }[]; lowCount: number }>("GET", "/reports/dashboard?book=gst")).body;
    expect(home.lowCount).toBe(1);
    expect(home.low[0]!.productId).toBe(productId);
  });
  it("a per-colour level overrides the product's; 0 goes back to the product's level", async () => {
    await call("PUT", `/stock/alerts/${cloth}`, { below: 5 });
    expect((await call<StockOverview>("GET", "/stock/overview")).body.items.find((i) => i.variantId === cloth)).toMatchObject({ alertBelow: 5, low: false });
    await call("PUT", `/stock/alerts/${cloth}`, { below: 0 });
    expect((await call<StockOverview>("GET", "/stock/overview")).body.items.find((i) => i.variantId === cloth)).toMatchObject({ alertBelow: 50, low: true });
  });
});

describe("stock count (mnb-036, flow-029, stock-015)", () => {
  let id: string;
  it("an adjustment in one godown moves only that godown, the other is untouched", async () => {
    await call("POST", "/stock/adjust", { godownId: second, lines: [{ variantId: cloth2, qty: 40 }] });
    await call("POST", "/stock/adjust", { godownId: main, lines: [{ variantId: cloth2, qty: -7 }] });
    const lv = (await call<{ items: { variantId: string; godownId: string; qty: number }[] }>("GET", `/stock/levels?godownId=${main}&limit=200`)).body.items.find((i) => i.variantId === cloth2);
    expect(lv!.qty).toBe(493);
    const v = (await call<{ variantId: string; qty: number }[]>("GET", `/stock/variants?q=&godownId=${second}&variantId=${cloth2}`)).body.find((x) => x.variantId === cloth2);
    expect(v!.qty).toBe(40); // the dialog reads this per godown
  });
  it("scanning a roll counts its length once, never one unit against metres", async () => {
    await call("POST", "/rolls", { variantId: cloth, godownId: main, length: 90.5, number: "R-10001", addToStock: false });
    id = (await call<CountDetail>("POST", "/stock/counts", { godownId: main, note: "" })).body.id;
    const r = await call<{ detail: CountDetail; message: string }>("POST", `/stock/counts/${id}/scan`, { code: "r-10001" });
    expect(r.status).toBe(200);
    expect(r.body.detail.lines.find((l) => l.variantId === cloth)).toMatchObject({ counted: 90.5, scanned: ["R-10001"] });
    const again = await call("POST", `/stock/counts/${id}/scan`, { code: "R-10001" });
    expect(again.status).toBe(400); // the same roll is not counted twice
    expect((await call("POST", `/stock/counts/${id}/scan`, { code: "nothing" })).status).toBe(400);
    const sku = (await call<{ variantId: string; sku: string }[]>("GET", `/stock/variants?q=&godownId=${main}&variantId=${cloth}`)).body[0]!.sku;
    expect((await call("POST", `/stock/counts/${id}/scan`, { code: sku })).status).toBe(400); // kept in rolls: scan each roll
  });
  it("an open count can be refreshed with new stock and discarded without touching stock", async () => {
    await call("POST", "/stock/adjust", { godownId: main, lines: [{ variantId: (await call("POST", "/products", { designNo: "NEW-1", name: "New", sizeIds: [((await call("GET", "/masters/sizes")).body as { id: string }[])[0]!.id] })).body.variants[0].id, qty: 5 }] });
    const before = (await call<CountDetail>("GET", `/stock/counts/${id}`)).body.lines.length;
    expect((await call<CountDetail>("POST", `/stock/counts/${id}/refresh`)).body.lines.length).toBe(before + 1);
    const d = await call<CountDetail>("POST", `/stock/counts/${id}/discard`);
    expect(d.body.status).toBe("cancelled");
    expect((await call<{ items: { variantId: string; qty: number }[] }>("GET", `/stock/levels?godownId=${main}&limit=200`)).body.items.find((i) => i.variantId === cloth)!.qty).toBe(10);
    expect((await call("POST", `/stock/counts/${id}/post`)).status).toBe(400);
    expect((await call("POST", "/stock/counts", { godownId: main, note: "" })).status).toBe(201); // a new count can start
  });
});

describe("job charge and production cost reach the books (stock-005)", () => {
  it("receiving a job work with a charge puts a payable on the supplier ledger and costs the finished item", async () => {
    const out = (await call("POST", "/products", { designNo: "KUR-9", name: "Kurta", sizeIds: [((await call("GET", "/masters/sizes")).body as { id: string }[])[0]!.id] })).body;
    const jw = (await call("POST", "/job-works", { partyId: vendor, workType: "Stitching", sentM: 20, materialVariantId: cloth2, outputVariantId: out.variants[0].id, godownId: main })).body.id;
    expect((await call("POST", `/job-works/${jw}/receive`, { receivedM: 20, pieces: 10, jobCharge: 300 })).status).toBe(200);
    const led = (await call<{ rows: LedgerRow[]; closing: number }>("GET", `/parties/${vendor}/ledger?book=gst`)).body;
    expect(led.rows.find((r) => r.ref.includes("JW-"))).toMatchObject({ credit: 300 });
    expect(led.closing).toBe(-300); // we owe the vendor
    const cost = (await call<{ cost: number }>("GET", `/products/${out.id}`)).body.cost;
    expect(cost).toBe(50); // (20 m x 10 + 300) / 10 pieces
    // cancelling takes the payable back
    expect((await call("POST", `/job-works/${jw}/cancel`, { reason: "Wrong lot" })).status).toBe(200);
    expect((await call<{ closing: number }>("GET", `/parties/${vendor}/ledger?book=gst`)).body.closing).toBe(0);
    expect(((await call<JobWorkRow[]>("GET", "/job-works")).body.find((j) => j.id === jw))!.status).toBe("cancelled");
  });
  it("production Done costs the finished item from its components", async () => {
    const out = (await call("POST", "/products", { designNo: "KUR-10", name: "Shirt", sizeIds: [((await call("GET", "/masters/sizes")).body as { id: string }[])[0]!.id] })).body;
    const bom = (await call("POST", "/boms", { name: "Shirt batch", outputQty: 10, unit: "pcs", outputVariantId: out.variants[0].id, lines: [{ component: "Linen", qty: 30, unit: "m", rate: 10, variantId: cloth2 }] })).body.id;
    const pl = (await call("POST", "/production-plans", { item: "Shirt", bomId: bom, qty: 20 })).body.id;
    expect((await call("PATCH", `/production-plans/${pl}`, { status: "done" })).status).toBe(200);
    expect((await call<{ cost: number }>("GET", `/products/${out.id}`)).body.cost).toBe(30); // 60 m x 10 / 20 pcs
  });
});
