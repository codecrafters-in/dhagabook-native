import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { Client } from "pg";
import sharp from "sharp";
import type { BundleInfo, StockDoc, StockLevelPage, StockSummaryRow } from "@dhagabook/shared";
import { bootApi, type TestApi } from "./testing/api";

let api: TestApi;
let o: Awaited<ReturnType<TestApi["newOwner"]>>;
const T = () => `/teams/${o.teamId}`;
type Named = { id: string; name: string };
let sizes: Record<string, string>, colours: Record<string, string>;
let main: string, shop: string;
let v: Record<string, string>; // size name -> variant id (design K-1, colour Red)
let productId: string;
const post = <R = any>(path: string, body: unknown, t = o) => api.call<R>("POST", `/teams/${t.teamId}${path}`, { token: t.token, body }); // eslint-disable-line @typescript-eslint/no-explicit-any
const level = async (variant: string, godown: string) => (await api.call<StockLevelPage>("GET", `${T()}/stock/levels?godownId=${godown}&limit=200`, { token: o.token })).body.items.find((i) => i.variantId === variant)?.qty ?? 0;
const idsOf = async (kind: string) => Object.fromEntries((await api.call<Named[]>("GET", `${T()}/masters/${kind}`, { token: o.token })).body.map((x) => [x.name, x.id]));

beforeAll(async () => {
  api = await bootApi();
  o = await api.newOwner("stock");
  sizes = await idsOf("sizes"); colours = await idsOf("colours");
  const g = await post<Named>("/masters/godowns", { name: "Shop", kind: "shop" });
  shop = g.body.id;
  main = (await idsOf("godowns"))["Main godown"]!;
  const p = await post<{ id: string; variants: { id: string; sku: string }[] }>("/products", { designNo: "K-1", name: "Kurta", sizeIds: [sizes["36 inch"], sizes["44 inch"], sizes["58 inch"]], colourIds: [colours["Indigo"]] });
  productId = p.body.id;
  v = { S: p.body.variants.find((x) => x.sku.includes("-36INCH-"))!.id, M: p.body.variants.find((x) => x.sku.includes("-44INCH-"))!.id, L: p.body.variants.find((x) => x.sku.includes("-58INCH-"))!.id };
});
afterAll(async () => { await api.app.close(); });

describe("stock ledger, adjust, transfer (S5-TC-01, S5-TC-04, S5-UAT-02)", () => {
  it("adjusts stock in and out, records every move, and blocks negative stock by default", async () => {
    const r = await post<StockDoc>("/stock/adjust", { godownId: main, note: "opening", lines: [{ variantId: v.S, qty: 100 }, { variantId: v.M, qty: 50 }] });
    expect(r.status).toBe(201);
    expect(await level(v.S!, main)).toBe(100);
    const out = await post("/stock/adjust", { godownId: main, lines: [{ variantId: v.M, qty: -60 }] });
    expect(out.status).toBe(400);
    expect(JSON.stringify(out.body)).toMatch(/Not enough stock/);
    expect(await level(v.M!, main)).toBe(50); // the refused document left nothing behind
    expect((await post("/stock/adjust", { godownId: main, lines: [{ variantId: v.M, qty: 0 }] })).status).toBe(400);
    const docs = (await api.call<{ items: unknown[] }>("GET", `${T()}/stock/docs`, { token: o.token })).body.items;
    expect(docs).toHaveLength(1);
  });

  it("the negative-stock setting is owner-controlled and takes effect", async () => {
    expect((await api.call("PUT", `${T()}/stock/settings`, { token: o.token, body: { allowNegative: true } })).status).toBe(200);
    expect((await post("/stock/adjust", { godownId: main, lines: [{ variantId: v.L, qty: -5 }] })).status).toBe(201);
    expect(await level(v.L!, main)).toBe(-5);
    await api.call("PUT", `${T()}/stock/settings`, { token: o.token, body: { allowNegative: false } });
    await post("/stock/adjust", { godownId: main, lines: [{ variantId: v.L, qty: 5 }] });
  });

  it("moves 50 pieces from godown to shop as one document with two sides", async () => {
    const t = await post<StockDoc>("/stock/transfer", { fromGodownId: main, toGodownId: shop, note: "to shop", lines: [{ variantId: v.S, qty: 50 }] });
    expect(t.status).toBe(201);
    expect(t.body.moves.map((m) => m.qty).sort((a, b) => a - b)).toEqual([-50, 50]);
    expect(await level(v.S!, main)).toBe(50);
    expect(await level(v.S!, shop)).toBe(50);
    expect((await post("/stock/transfer", { fromGodownId: main, toGodownId: main, lines: [{ variantId: v.S, qty: 1 }] })).status).toBe(400);
    expect((await post("/stock/transfer", { fromGodownId: main, toGodownId: shop, lines: [{ variantId: v.S, qty: 500 }] })).status).toBe(400);
    expect(await level(v.S!, shop)).toBe(50);
  });

  it("the stock report equals the sum of the ledger (S5-TC-04)", async () => {
    const sum = (await api.call<StockSummaryRow[]>("GET", `${T()}/stock/summary`, { token: o.token })).body;
    const c = new Client({ connectionString: process.env.TEST_OWNER_URL }); await c.connect();
    try {
      const r = await c.query("SELECT godown_id, sum(qty)::int AS q FROM stock_moves WHERE team_id = $1 AND variant_id IS NOT NULL GROUP BY godown_id", [o.teamId]);
      for (const row of r.rows) expect(sum.find((s) => s.godownId === row.godown_id)?.pieces).toBe(row.q);
    } finally { await c.end(); }
    const led = (await api.call<{ qty: number; balance: number }[]>("GET", `${T()}/stock/ledger/${v.S}`, { token: o.token })).body;
    expect(led.reduce((a, m) => a + m.qty, 0)).toBe(100);
    expect(led[0]!.balance).toBe(100); // newest first: the balance after the latest movement is the total now
    expect(led[led.length - 1]!.balance).toBe(led[led.length - 1]!.qty);
  });

  it("50 parallel moves lose no update (S5-AT-01, S5-TC-02)", async () => {
    const before = await level(v.L!, main);
    const rs = await Promise.all(Array.from({ length: 50 }, (_, i) => post("/stock/adjust", { godownId: main, lines: [{ variantId: v.L, qty: i % 2 ? 3 : 2 }] })));
    expect(rs.every((r) => r.status === 201)).toBe(true);
    expect(await level(v.L!, main)).toBe(before + 25 * 3 + 25 * 2);
  });

  it("a transfer on the way can be cancelled and a received one reversed", async () => {
    await post("/stock/adjust", { godownId: main, lines: [{ variantId: v.S, qty: 20 }] });
    const before = await level(v.S!, main);
    const t = await post<StockDoc>("/stock/transfer", { fromGodownId: main, toGodownId: shop, inTransit: true, lines: [{ variantId: v.S, qty: 5 }] });
    expect(await level(v.S!, main)).toBe(before - 5);
    const c = await post<{ status: string }>(`/stock/transfers/${t.body.id}/cancel`, {});
    expect(c.body.status).toBe("cancelled");
    expect(await level(v.S!, main)).toBe(before);
    expect((await post(`/stock/transfers/${t.body.id}/cancel`, {})).status).toBe(400);
    const t2 = await post<StockDoc>("/stock/transfer", { fromGodownId: main, toGodownId: shop, lines: [{ variantId: v.S, qty: 4 }] });
    expect((await post(`/stock/transfers/${t2.body.id}/cancel`, {})).status).toBe(400);
    expect((await post(`/stock/transfers/${t2.body.id}/reverse`, {})).status).toBe(200);
    expect(await level(v.S!, main)).toBe(before);
  });

  it("two opposite transfers at once do not deadlock", async () => {
    await post("/stock/adjust", { godownId: shop, lines: [{ variantId: v.L, qty: 100 }, { variantId: v.M, qty: 100 }] });
    const rs = await Promise.all(Array.from({ length: 20 }, (_, i) => i % 2
      ? post("/stock/transfer", { fromGodownId: main, toGodownId: shop, lines: [{ variantId: v.L, qty: 1 }, { variantId: v.M, qty: 1 }] })
      : post("/stock/transfer", { fromGodownId: shop, toGodownId: main, lines: [{ variantId: v.M, qty: 1 }, { variantId: v.L, qty: 1 }] })));
    expect(rs.map((r) => r.status).every((s) => s === 201)).toBe(true);
  });

  it("the ledger cannot be edited or deleted, even by the API role", async () => {
    const c = new Client({ connectionString: process.env.TEST_USER_URL }); await c.connect();
    try {
      await c.query("BEGIN"); await c.query("SELECT set_config('app.team_id', $1, true)", [o.teamId]);
      await expect(c.query("UPDATE stock_moves SET qty = 999")).rejects.toThrow(/cannot be changed/);
      await c.query("ROLLBACK"); await c.query("BEGIN"); await c.query("SELECT set_config('app.team_id', $1, true)", [o.teamId]);
      await expect(c.query("DELETE FROM stock_moves")).rejects.toThrow(/cannot be changed/);
    } finally { await c.end(); }
  });
});

describe("stock count (S5-TC / BC2)", () => {
  it("posts the variance between counted and book quantity", async () => {
    const book = await level(v.M!, shop);
    const r = await post<StockDoc>("/stock/count", { godownId: shop, lines: [{ variantId: v.M, counted: book - 4 }, { variantId: v.S, counted: 50 }] });
    expect(r.status).toBe(201);
    expect(r.body.moves.find((m) => m.variantId === v.M)).toMatchObject({ qty: -4, expected: book });
    expect(r.body.moves.find((m) => m.variantId === v.S)).toMatchObject({ qty: 0 });
    expect(await level(v.M!, shop)).toBe(book - 4);
  });
});

describe("bundles (S5-TC-03, BC3)", () => {
  let b: BundleInfo;
  it("a bundle needs real variants; make uses pieces, open gives them back", async () => {
    const bad = await post("/bundles", { productId, colourId: colours["Sky blue"], name: "Bad", items: [{ sizeId: sizes["36 inch"], qty: 1 }] });
    expect(bad.status).toBe(400);
    const made = await post<BundleInfo[]>("/bundles", { productId, colourId: colours["Indigo"], name: "Kurta Red set of 3", items: [{ sizeId: sizes["36 inch"], qty: 1 }, { sizeId: sizes["44 inch"], qty: 1 }, { sizeId: sizes["58 inch"], qty: 1 }] });
    expect(made.status).toBe(201);
    b = made.body.find((x) => x.name === "Kurta Red set of 3")!;
    expect((await post("/bundles", { productId, colourId: colours["Indigo"], name: "kurta red SET of 3", items: [{ sizeId: sizes["36 inch"], qty: 1 }] })).status).toBe(400);
    // One size across colours: each piece names its own colour, and each must exist as a variant.
    expect((await post("/bundles", { productId, name: "Per colour bad", items: [{ sizeId: sizes["36 inch"], colourId: colours["Sky blue"], qty: 1 }] })).status).toBe(400);
    const perColour = await post<BundleInfo[]>("/bundles", { productId, name: "Per colour 36", items: [{ sizeId: sizes["36 inch"], colourId: colours["Indigo"], qty: 2 }] });
    expect(perColour.status).toBe(201);
    expect(perColour.body.find((x) => x.name === "Per colour 36")!.items[0]).toMatchObject({ colour: "Indigo", qty: 2 });

    const s0 = await level(v.S!, main), m0 = await level(v.M!, main), l0 = await level(v.L!, main);
    const n = Math.min(s0, m0, l0);
    expect((await post(`/bundles/${b.id}/make`, { godownId: main, count: n + 1 })).status).toBe(400); // not enough pieces
    expect(await level(v.S!, main)).toBe(s0);
    expect((await post(`/bundles/${b.id}/make`, { godownId: main, count: 10 })).status).toBe(201);
    expect(await level(v.S!, main)).toBe(s0 - 10);
    expect((await api.call<BundleInfo[]>("GET", `${T()}/bundles`, { token: o.token })).body[0]!.onHand).toEqual([{ godownId: main, qty: 10 }]);
    expect((await post(`/bundles/${b.id}/open`, { godownId: main, count: 1 })).status).toBe(201);
    expect(await level(v.S!, main)).toBe(s0 - 9);
    expect((await api.call<BundleInfo[]>("GET", `${T()}/bundles`, { token: o.token })).body[0]!.onHand).toEqual([{ godownId: main, qty: 9 }]);
    expect((await post(`/bundles/${b.id}/open`, { godownId: main, count: 10 })).status).toBe(400); // only 9 bundles exist
  });
});

describe("bundle photos", () => {
  it("a bundle takes one photo, served through a signed link; a second upload replaces it; other teams cannot touch it", async () => {
    const made = await post<BundleInfo[]>("/bundles", { productId, colourId: colours["Indigo"], name: "Photo set", items: [{ sizeId: sizes["36 inch"], qty: 1 }] });
    const bundle = made.body.find((x) => x.name === "Photo set")!;
    expect(bundle.imageUrl).toBeNull();
    const img = await sharp({ create: { width: 800, height: 600, channels: 3, background: "#369" } }).png().toBuffer();
    const up = await api.call<{ imageUrl: string; thumbUrl: string }>("POST", `${T()}/bundles/${bundle.id}/image`, { token: o.token, raw: { type: "image/png", data: img } });
    expect(up.status).toBe(201);
    const served = await api.app.inject({ method: "GET", url: up.body.thumbUrl });
    expect(served.statusCode).toBe(200);
    expect(served.headers["content-type"]).toBe("image/webp");
    const listed = (await api.call<BundleInfo[]>("GET", `${T()}/bundles`, { token: o.token })).body.find((x) => x.id === bundle.id)!;
    expect(listed.imageUrl).toBe(up.body.imageUrl);
    const again = await api.call<{ imageUrl: string }>("POST", `${T()}/bundles/${bundle.id}/image`, { token: o.token, raw: { type: "image/png", data: img } });
    expect(again.status).toBe(201);
    expect((await api.app.inject({ method: "GET", url: up.body.imageUrl })).statusCode).toBe(404); // the old photo is gone
    expect((await api.call("POST", `${T()}/bundles/${bundle.id}/image`, { token: o.token, raw: { type: "image/png", data: Buffer.from("not an image") } })).status).toBe(400);
    const other = await api.newOwner("bphoto");
    expect((await api.call("POST", `/teams/${other.teamId}/bundles/${bundle.id}/image`, { token: other.token, raw: { type: "image/png", data: img } })).status).toBe(404);
  });
});

describe("permissions and isolation", () => {
  it("a salesperson can view but not change stock; staff can count; cross-team ids are not found", async () => {
    const sp = await api.joinTeam(o, "sp", "salesperson");
    const st = await api.joinTeam(o, "st", "staff");
    expect((await api.call("GET", `${T()}/stock/summary`, { token: sp.token })).status).toBe(200);
    expect((await post("/stock/adjust", { godownId: main, lines: [{ variantId: v.S, qty: 1 }] }, { ...o, token: sp.token })).status).toBe(403);
    expect((await post("/stock/count", { godownId: main, lines: [{ variantId: v.S, counted: await level(v.S!, main) }] }, { ...o, token: st.token })).status).toBe(201);
    expect((await api.call("PUT", `${T()}/stock/settings`, { token: st.token, body: { allowNegative: true } })).status).toBe(403);
    const other = await api.newOwner("stock-b");
    expect((await post("/stock/adjust", { godownId: main, lines: [{ variantId: v.S, qty: 1 }] }, other)).status).toBe(400); // B's own team, A's godown: unknown
    expect((await post("/stock/adjust", { godownId: other.teamId, lines: [{ variantId: v.S, qty: 1 }] }, { ...other })).status).toBe(400);
  });
});
describe("count sessions use live stock", () => {
  it("shows and posts against the stock held now, and an equal count posts nothing", async () => {
    await post("/stock/adjust", { godownId: shop, lines: [{ variantId: v.S, qty: 10 }, { variantId: v.M, qty: 20 }] });
    const s0 = await level(v.S!, shop), m0 = await level(v.M!, shop);
    const c = (await post<{ id: string; lines: { variantId: string; system: number; unit: string }[] }>("/stock/counts", { godownId: shop })).body;
    expect(c.lines.find((l) => l.variantId === v.S)!.system).toBe(s0);
    await post("/stock/adjust", { godownId: shop, lines: [{ variantId: v.S, qty: -3 }] }); // a sale since the count opened
    const live = (await api.call<{ lines: { variantId: string; system: number }[] }>("GET", `${T()}/stock/counts/${c.id}`, { token: o.token })).body;
    expect(live.lines.find((l) => l.variantId === v.S)!.system).toBe(s0 - 3); // not the frozen figure
    await api.call("PUT", `${T()}/stock/counts/${c.id}/line`, { token: o.token, body: { variantId: v.S, counted: s0 } }); // staff counted the old figure
    await api.call("PUT", `${T()}/stock/counts/${c.id}/line`, { token: o.token, body: { variantId: v.M, counted: m0 } }); // equal to live
    expect((await post(`/stock/counts/${c.id}/post`, {})).status).toBe(200);
    expect(await level(v.S!, shop)).toBe(s0); // the 3-piece difference against live stock was posted
    expect(await level(v.M!, shop)).toBe(m0);
    const c2 = (await post<{ id: string }>("/stock/counts", { godownId: shop })).body;
    await api.call("PUT", `${T()}/stock/counts/${c2.id}/line`, { token: o.token, body: { variantId: v.S, counted: s0 } });
    const newest = async () => (await api.call<{ items: { id: string }[] }>("GET", `${T()}/stock/docs`, { token: o.token })).body.items[0]!.id;
    const docsBefore = await newest();
    expect((await post(`/stock/counts/${c2.id}/post`, {})).status).toBe(200);
    expect(await newest()).toBe(docsBefore); // no stock document was made
    expect(await level(v.S!, shop)).toBe(s0);
  });
});
