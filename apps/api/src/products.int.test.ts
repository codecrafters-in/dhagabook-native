import { afterAll, beforeAll, describe, expect, it } from "vitest";
import sharp from "sharp";
import { isValidEan13, type ImportResult, type ProductDetail, type ProductPage } from "@dhagabook/shared";
import { Db } from "./db/db.service";
import { bootApi, type TestApi } from "./testing/api";

let api: TestApi;
let o: Awaited<ReturnType<TestApi["newOwner"]>>;
let ids: { sizes: Record<string, string>; colours: Record<string, string>; cats: Record<string, string> };
const T = (t = o) => `/teams/${t.teamId}`;
type Named = { id: string; name: string };
const idsOf = async (t: typeof o, kind: string) => Object.fromEntries((await api.call<Named[]>("GET", `${T(t)}/masters/${kind}`, { token: t.token })).body.map((x) => [x.name, x.id]));
const png = (w = 40, h = 30) => sharp({ create: { width: w, height: h, channels: 3, background: "#c33" } }).png().toBuffer();

beforeAll(async () => {
  api = await bootApi();
  o = await api.newOwner("prod");
  ids = { sizes: await idsOf(o, "sizes"), colours: await idsOf(o, "colours"), cats: await idsOf(o, "categories") };
});
afterAll(async () => { await api.app.close(); });

describe("products and variants (S3-AT-01, S3-TC-01, S3-TC-02)", () => {
  it("creates a design with a 3 sizes x 4 colours matrix, each variant with a valid unique EAN-13 and SKU", async () => {
    const r = await api.call<ProductDetail>("POST", `${T()}/products`, { token: o.token, body: { designNo: "K-100", name: "Cotton Kurta", categoryId: ids.cats.Female, mrp: 799, hsn: "6204", sizeIds: [ids.sizes.S, ids.sizes.M, ids.sizes.L], colourIds: [ids.colours.Red, ids.colours.Blue, ids.colours.Black, ids.colours.White] } });
    expect(r.status).toBe(201);
    expect(r.body.variants).toHaveLength(12);
    expect(new Set(r.body.variants.map((v) => v.ean13)).size).toBe(12);
    expect(r.body.variants.every((v) => isValidEan13(v.ean13))).toBe(true);
    expect(r.body.variants.map((v) => v.sku)).toContain("K100-M-BLUE");
    expect(r.body.mrp).toBe(799);
  });

  it("refuses a duplicate design number or SKU in one team but allows it in another", async () => {
    expect((await api.call("POST", `${T()}/products`, { token: o.token, body: { designNo: "k-100", name: "Dup", sizeIds: [ids.sizes.S] } })).status).toBe(409);
    const p = (await api.call<ProductDetail>("POST", `${T()}/products`, { token: o.token, body: { designNo: "K-200", name: "Other", sizeIds: [ids.sizes.S] } })).body;
    expect((await api.call("PATCH", `/teams/${o.teamId}/variants/${p.variants[0]!.id}`, { token: o.token, body: { sku: "k100-m-blue" } })).status).toBe(409);
    const other = await api.newOwner("prod2");
    const os = await idsOf(other, "sizes");
    expect((await api.call("POST", `${T(other)}/products`, { token: other.token, body: { designNo: "K-100", name: "Same number, other team", sizeIds: [os.S] } })).status).toBe(201);
  });

  it("rejects another team's size or category", async () => {
    const other = await api.newOwner("prod3");
    const os = await idsOf(other, "sizes");
    expect((await api.call("POST", `${T()}/products`, { token: o.token, body: { designNo: "X-1", name: "x", sizeIds: [os.S] } })).status).toBe(400);
  });

  it("edits a product, adds a variant, archives and deletes", async () => {
    const p = (await api.call<ProductDetail>("POST", `${T()}/products`, { token: o.token, body: { designNo: "E-1", name: "Edit me", sizeIds: [ids.sizes.S] } })).body;
    expect((await api.call<ProductDetail>("PATCH", `${T()}/products/${p.id}`, { token: o.token, body: { name: "Edited", mrp: 100 } })).body).toMatchObject({ name: "Edited", mrp: 100 });
    const withV = await api.call<ProductDetail>("POST", `${T()}/products/${p.id}/variants`, { token: o.token, body: { sizeId: ids.sizes.XL, colourId: ids.colours.Green } });
    expect(withV.body.variants).toHaveLength(2);
    expect((await api.call("POST", `${T()}/products/${p.id}/variants`, { token: o.token, body: { sizeId: ids.sizes.XL, colourId: ids.colours.Green } })).status).toBe(409);
    expect((await api.call("DELETE", `${T()}/products/${p.id}`, { token: o.token })).status).toBe(204);
    expect((await api.call("GET", `${T()}/products/${p.id}`, { token: o.token })).status).toBe(404);
  });

  it("a size used by a product can no longer be deleted (found by the catalog, not by a hand-kept list)", async () => {
    const del = await api.call<{ message: string }>("DELETE", `${T()}/masters/sizes/${ids.sizes.M}`, { token: o.token });
    expect(del.status).toBe(409);
    expect(del.body.message).toMatch(/product variants/);
  });
});

describe("import, list, search, pagination (S3-AT-06, S3-TC-04, S3-TC-05, S3-AT-02)", () => {
  const ROWS = 5000;
  const rows = Array.from({ length: ROWS }, (_, i) => ({
    designNo: `IMP-${String(i + 1).padStart(5, "0")}`, name: i % 2 ? `Kurta ${i}` : `Saree ${i}`, category: ["Male", "Female", "Kids"][i % 3], hsn: "6104", unit: "Pcs", tax: "GST 5%",
    mrp: 500 + (i % 50), sizes: "S,M,L", colours: i % 4 === 0 ? "Red" : "Red,Blue",
    ...(i === 9 ? { colours: "Purple?" } : {}), ...(i === 19 ? { name: "" } : {}), ...(i === 29 ? { sizes: "" } : {}),
  }));

  it("imports 5,000 rows in chunks of 500; bad rows are reported by row number and the rest go in", async () => {
    const t0 = Date.now();
    const total: ImportResult = { created: 0, updated: 0, variants: 0, errors: [] };
    for (let i = 0; i < ROWS; i += 500) {
      const r = await api.call<ImportResult>("POST", `${T()}/products/import?offset=${i}`, { token: o.token, body: { rows: rows.slice(i, i + 500) } });
      expect(r.status).toBe(200);
      total.created += r.body.created; total.updated += r.body.updated; total.variants += r.body.variants; total.errors.push(...r.body.errors);
    }
    expect(Date.now() - t0).toBeLessThan(60_000);
    expect(total.errors.map((e) => e.row).sort((a, b) => a - b)).toEqual([10, 20, 30]);
    expect(total.errors.find((e) => e.row === 10)!.message).toMatch(/Unknown colour "Purple\?"/);
    expect(total.created).toBe(ROWS - 3);
    const again = await api.call<ImportResult>("POST", `${T()}/products/import`, { token: o.token, body: { rows: rows.slice(0, 500) } });
    expect(again.body.created).toBe(0); expect(again.body.variants).toBe(0); // same file again changes nothing
  });

  it("pages through every product with the cursor: no repeats, no gaps, 50 per page", async () => {
    const seen = new Set<string>();
    let cursor: string | null = null, pages = 0;
    do {
      const r: { body: ProductPage } = await api.call<ProductPage>("GET", `${T()}/products?limit=50${cursor ? `&cursor=${cursor}` : ""}`, { token: o.token });
      expect(r.body.items.length).toBeLessThanOrEqual(50);
      for (const it of r.body.items) { expect(seen.has(it.id)).toBe(false); seen.add(it.id); }
      cursor = r.body.nextCursor; pages++;
    } while (cursor);
    expect(seen.size).toBe(ROWS - 3 + 2); // imported + K-100 + K-200 (E-1 was deleted)
    expect(pages).toBe(Math.ceil(seen.size / 50));
    expect((await api.call("GET", `${T()}/products?cursor=garbage`, { token: o.token })).status).toBe(400);
  });

  it("searches by name or design number and filters by category and colour, quickly", async () => {
    const t0 = Date.now();
    const kur = await api.call<ProductPage>("GET", `${T()}/products?q=kur&limit=100`, { token: o.token });
    expect(Date.now() - t0).toBeLessThan(300);
    expect(kur.body.items.length).toBeGreaterThan(50);
    expect(kur.body.items.every((i) => /kur/i.test(i.name) || /kur/i.test(i.designNo))).toBe(true);
    expect((await api.call<ProductPage>("GET", `${T()}/products?q=IMP-00042`, { token: o.token })).body.items.map((i) => i.designNo)).toEqual(["IMP-00042"]);
    expect((await api.call<ProductPage>("GET", `${T()}/products?q=${encodeURIComponent("100%")}`, { token: o.token })).body.items).toHaveLength(0); // % is literal
    const female = await api.call<ProductPage>("GET", `${T()}/products?categoryId=${ids.cats.Female}&limit=100`, { token: o.token });
    expect(female.body.items.every((i) => i.categoryId === ids.cats.Female)).toBe(true);
    const blue = await api.call<ProductPage>("GET", `${T()}/products?colourId=${ids.colours.Blue}&limit=100`, { token: o.token });
    expect(blue.body.items.length).toBeGreaterThan(0);
    for (const it of blue.body.items.slice(0, 3)) expect((await api.call<ProductDetail>("GET", `${T()}/products/${it.id}`, { token: o.token })).body.variants.some((v) => v.colour === "Blue")).toBe(true);
  });

  it("the list endpoint runs at most 3 database queries however many rows it returns", async () => {
    const db = api.app.get(Db);
    const orig = db.q.bind(db);
    let n = 0;
    db.q = ((...a: Parameters<typeof orig>) => { n++; return orig(...a); }) as typeof db.q;
    try {
      await api.call("GET", `${T()}/products?limit=100`, { token: o.token });
    } finally { db.q = orig as typeof db.q; }
    expect(n).toBeLessThanOrEqual(3);
  });
});

describe("images (S3-AT-03, S3-TC-03)", () => {
  it("converts an upload to WebP, serves it through a signed cached URL, and refuses bad links", async () => {
    const p = (await api.call<ProductDetail>("POST", `${T()}/products`, { token: o.token, body: { designNo: "IMG-1", name: "Photo", sizeIds: [ids.sizes.S] } })).body;
    const up = await api.call<{ id: string; url: string; thumbUrl: string; lqip: string; width: number }>("POST", `${T()}/products/${p.id}/images`, { token: o.token, raw: { type: "image/png", data: await png(2400, 1600) } });
    expect(up.status).toBe(201);
    expect(up.body.width).toBe(1200); // shrunk to the large size
    expect(up.body.lqip).toMatch(/^data:image\/webp;base64,/);
    const big = await api.app.inject({ method: "GET", url: up.body.url });
    expect(big.statusCode).toBe(200);
    expect(big.headers["content-type"]).toBe("image/webp");
    expect(String(big.headers["cache-control"])).toContain("immutable");
    expect((await sharp(big.rawPayload).metadata()).format).toBe("webp");
    const thumb = await api.app.inject({ method: "GET", url: up.body.thumbUrl });
    expect((await sharp(thumb.rawPayload).metadata()).width).toBe(320);
    expect(thumb.rawPayload.length).toBeLessThan(big.rawPayload.length);
    expect((await api.app.inject({ method: "GET", url: up.body.url.replace(/s=\w+/, "s=bad") })).statusCode).toBe(404);
    expect((await api.app.inject({ method: "GET", url: up.body.url.split("?")[0]! })).statusCode).toBe(404);
    const list = (await api.call<ProductPage>("GET", `${T()}/products?q=IMG-1`, { token: o.token })).body.items[0]!;
    expect(list.thumbUrl).toBe(up.body.thumbUrl);
    expect(list.lqip).toBe(up.body.lqip);
  });

  it("refuses files that are not images, too many photos, and another team's product", async () => {
    const p = (await api.call<ProductDetail>("POST", `${T()}/products`, { token: o.token, body: { designNo: "IMG-2", name: "Photo 2", sizeIds: [ids.sizes.S] } })).body;
    expect((await api.call("POST", `${T()}/products/${p.id}/images`, { token: o.token, raw: { type: "image/png", data: Buffer.from("not an image") } })).status).toBe(400);
    expect((await api.call("POST", `${T()}/products/${p.id}/images`, { token: o.token, raw: { type: "text/plain", data: Buffer.from("hi") } })).status).toBe(400);
    const img = await png();
    for (let i = 0; i < 8; i++) expect((await api.call("POST", `${T()}/products/${p.id}/images`, { token: o.token, raw: { type: "image/png", data: img } })).status).toBe(201);
    expect((await api.call("POST", `${T()}/products/${p.id}/images`, { token: o.token, raw: { type: "image/png", data: img } })).status).toBe(413);
    const other = await api.newOwner("prodimg");
    expect((await api.call("POST", `${T(other)}/products/${p.id}/images`, { token: other.token, raw: { type: "image/png", data: img } })).status).toBe(404);
  });
});

describe("price lists and labels (S3.4, S3.5)", () => {
  it("keeps per-list prices and prints the price code on labels", async () => {
    const p = (await api.call<ProductDetail>("POST", `${T()}/products`, { token: o.token, body: { designNo: "PL-1", name: "Priced", mrp: 900, sizeIds: [ids.sizes.S, ids.sizes.M] } })).body;
    const pl = (await api.call<{ id: string }>("POST", `${T()}/pricelists`, { token: o.token, body: { name: "Wholesale", priceCode: "WS" } })).body;
    expect((await api.call("POST", `${T()}/pricelists`, { token: o.token, body: { name: "wholesale" } })).status).toBe(409);
    const items = await api.call<{ productId: string; price: number }[]>("PUT", `${T()}/pricelists/${pl.id}/items`, { token: o.token, body: { items: [{ productId: p.id, price: 650 }] } });
    expect(items.body).toMatchObject([{ productId: p.id, price: 650 }]);
    const ids2 = p.variants.map((v) => v.id).join(",");
    const plain = (await api.call<{ price: number; priceCode: string; ean13: string }[]>("GET", `${T()}/labels?variantIds=${ids2}`, { token: o.token })).body;
    expect(plain.map((l) => l.price)).toEqual([900, 900]);
    const wholesale = (await api.call<{ price: number; priceCode: string }[]>("GET", `${T()}/labels?variantIds=${ids2}&pricelistId=${pl.id}`, { token: o.token })).body;
    expect(wholesale.map((l) => [l.price, l.priceCode])).toEqual([[650, "WS"], [650, "WS"]]);
    expect((await api.call("GET", `${T()}/labels?variantIds=not-an-id`, { token: o.token })).status).toBe(404);
  });
});

describe("who may do what", () => {
  it("staff reads the catalogue but cannot change it; a salesperson can add designs but not delete them", async () => {
    const staff = await api.joinTeam(o, "pstaff", "staff"), sales = await api.joinTeam(o, "psales", "salesperson");
    expect((await api.call("GET", `${T()}/products?limit=5`, { token: staff.token })).status).toBe(200);
    expect((await api.call("POST", `${T()}/products`, { token: staff.token, body: { designNo: "S-1", name: "x", sizeIds: [ids.sizes.S] } })).status).toBe(403);
    const made = await api.call<ProductDetail>("POST", `${T()}/products`, { token: sales.token, body: { designNo: "S-2", name: "By clerk", sizeIds: [ids.sizes.S] } });
    expect(made.status).toBe(201);
    expect((await api.call("DELETE", `${T()}/products/${made.body.id}`, { token: sales.token })).status).toBe(403);
  });
});
