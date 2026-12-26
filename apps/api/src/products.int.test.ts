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
    const r = await api.call<ProductDetail>("POST", `${T()}/products`, { token: o.token, body: { designNo: "K-100", name: "Cotton Kurta", categoryId: ids.cats["Silk"], mrp: 799, hsn: "6204", sizeIds: [ids.sizes["36 inch"], ids.sizes["44 inch"], ids.sizes["58 inch"]], colourIds: [ids.colours["Indigo"], ids.colours["Sky blue"], ids.colours["Wine"], ids.colours["Natural"]] } });
    expect(r.status).toBe(201);
    expect(r.body.variants).toHaveLength(12);
    expect(new Set(r.body.variants.map((v) => v.ean13)).size).toBe(12);
    expect(r.body.variants.every((v) => isValidEan13(v.ean13))).toBe(true);
    expect(r.body.variants.map((v) => v.sku)).toContain("K100-44INCH-SKYBLUE");
    expect(r.body.mrp).toBe(799);
  });

  it("refuses a duplicate design number or SKU in one team but allows it in another", async () => {
    expect((await api.call("POST", `${T()}/products`, { token: o.token, body: { designNo: "k-100", name: "Dup", sizeIds: [ids.sizes["36 inch"]] } })).status).toBe(409);
    const p = (await api.call<ProductDetail>("POST", `${T()}/products`, { token: o.token, body: { designNo: "K-200", name: "Other", sizeIds: [ids.sizes["36 inch"]] } })).body;
    expect((await api.call("PATCH", `/teams/${o.teamId}/variants/${p.variants[0]!.id}`, { token: o.token, body: { sku: "k100-44inch-skyblue" } })).status).toBe(409);
    const other = await api.newOwner("prod2");
    const os = await idsOf(other, "sizes");
    expect((await api.call("POST", `${T(other)}/products`, { token: other.token, body: { designNo: "K-100", name: "Same number, other team", sizeIds: [os["36 inch"]] } })).status).toBe(201);
  });

  it("a deleted product goes to Drafts and can be restored", async () => {
    const p = (await api.call<ProductDetail>("POST", `${T()}/products`, { token: o.token, body: { designNo: "D-1", name: "Draft me", sizeIds: [ids.sizes["36 inch"]] } })).body;
    const ids_ = async (q: string) => (await api.call<{ items: { id: string }[] }>("GET", `${T()}/products?${q}`, { token: o.token })).body.items.map((x) => x.id);
    expect((await api.call<ProductDetail>("PATCH", `${T()}/products/${p.id}`, { token: o.token, body: { archived: true } })).body.archived).toBe(true);
    expect(await ids_("")).not.toContain(p.id);
    expect(await ids_("archived=only")).toContain(p.id);
    await api.call("PATCH", `${T()}/products/${p.id}`, { token: o.token, body: { archived: false } });
    expect(await ids_("")).toContain(p.id);
    expect(await ids_("archived=only")).not.toContain(p.id);
    await api.call("DELETE", `${T()}/products/${p.id}`, { token: o.token });
  });

  it("rejects another team's size or category", async () => {
    const other = await api.newOwner("prod3");
    const os = await idsOf(other, "sizes");
    expect((await api.call("POST", `${T()}/products`, { token: o.token, body: { designNo: "X-1", name: "x", sizeIds: [os["36 inch"]] } })).status).toBe(400);
  });

  it("edits a product, adds a variant, archives and deletes", async () => {
    const p = (await api.call<ProductDetail>("POST", `${T()}/products`, { token: o.token, body: { designNo: "E-1", name: "Edit me", sizeIds: [ids.sizes["36 inch"]] } })).body;
    expect((await api.call<ProductDetail>("PATCH", `${T()}/products/${p.id}`, { token: o.token, body: { name: "Edited", mrp: 100 } })).body).toMatchObject({ name: "Edited", mrp: 100 });
    const withV = await api.call<ProductDetail>("POST", `${T()}/products/${p.id}/variants`, { token: o.token, body: { sizeId: ids.sizes["60 inch"], colourId: ids.colours["Teal"] } });
    expect(withV.body.variants).toHaveLength(2);
    expect((await api.call("POST", `${T()}/products/${p.id}/variants`, { token: o.token, body: { sizeId: ids.sizes["60 inch"], colourId: ids.colours["Teal"] } })).status).toBe(409);
    expect((await api.call("DELETE", `${T()}/products/${p.id}`, { token: o.token })).status).toBe(204);
    expect((await api.call<ProductDetail>("GET", `${T()}/products/${p.id}`, { token: o.token })).body.archived).toBe(true);
  });

  it("a size used by a product goes to the Archive: the product keeps it, new products cannot pick it", async () => {
    expect((await api.call("DELETE", `${T()}/masters/sizes/${ids.sizes["44 inch"]}`, { token: o.token })).status).toBe(204);
    expect((await idsOf(o, "sizes"))["44 inch"]).toBeUndefined();
    expect((await api.call<{ items: { variantCount: number }[] }>("GET", `${T()}/products?q=K-100`, { token: o.token })).body.items[0]!.variantCount).toBeGreaterThan(0);
    expect((await api.call("POST", `${T()}/archive/size/${ids.sizes["44 inch"]}/restore`, { token: o.token })).status).toBe(204);
    expect((await idsOf(o, "sizes"))["44 inch"]).toBe(ids.sizes["44 inch"]);
  });
});

describe("import, list, search, pagination (S3-AT-06, S3-TC-04, S3-TC-05, S3-AT-02)", () => {
  const ROWS = 5000;
  const rows = Array.from({ length: ROWS }, (_, i) => ({
    designNo: `IMP-${String(i + 1).padStart(5, "0")}`, name: i % 2 ? `Kurta ${i}` : `Saree ${i}`, category: ["Cotton", "Rayon", "Linen"][i % 3], hsn: "6104", unit: "Piece", tax: "GST 5%",
    mrp: 500 + (i % 50), sizes: "36 inch,44 inch,58 inch", colours: i % 4 === 0 ? "Indigo" : "Indigo,Sky blue",
    ...(i === 9 ? { colours: "Purple?" } : {}), ...(i === 19 ? { name: "" } : {}), ...(i === 29 ? { sizes: "" } : {}), ...(i === 39 ? { tax: "Exempt", unit: "Bolt", category: "Brocade" } : {}),
  }));

  it("imports 5,000 rows in chunks of 500; names the shop lacks are added, bad rows are reported once by row number and the rest go in", async () => {
    const t0 = Date.now();
    const total: ImportResult = { created: 0, updated: 0, variants: 0, errors: [] };
    const made: string[] = [];
    for (let i = 0; i < ROWS; i += 500) {
      const r = await api.call<ImportResult>("POST", `${T()}/products/import?offset=${i}`, { token: o.token, body: { rows: rows.slice(i, i + 500) } });
      expect(r.status).toBe(200);
      total.created += r.body.created; total.updated += r.body.updated; total.variants += r.body.variants; total.errors.push(...r.body.errors); made.push(...(r.body.madeMasters ?? []));
    }
    expect(Date.now() - t0).toBeLessThan(60_000);
    // Row 10 (a colour the shop lacks) and row 30 (no size, so "Free size") go in; row 20 has no name; row 40 has a tax name with no number.
    expect(total.errors.map((e) => e.row).sort((a, b) => a - b)).toEqual([20, 40]);
    expect(total.errors.find((e) => e.row === 40)!.message).toBe('Unknown tax rate "Exempt"');
    expect(made).toContain("1 colours"); expect(made).toContain("1 units"); expect(made).toContain("1 categories");
    expect((await api.call<{ name: string }[]>("GET", `${T()}/masters/colours`, { token: o.token })).body.map((c) => c.name)).toContain("Purple?");
    expect(total.created).toBe(ROWS - 2);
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
    expect(seen.size).toBe(ROWS - 2 + 2); // imported + K-100 + K-200 (E-1 was deleted)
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
    const female = await api.call<ProductPage>("GET", `${T()}/products?categoryId=${ids.cats["Silk"]}&limit=100`, { token: o.token });
    expect(female.body.items.every((i) => i.categoryId === ids.cats["Silk"])).toBe(true);
    const blue = await api.call<ProductPage>("GET", `${T()}/products?colourId=${ids.colours["Sky blue"]}&limit=100`, { token: o.token });
    expect(blue.body.items.length).toBeGreaterThan(0);
    for (const it of blue.body.items.slice(0, 3)) expect((await api.call<ProductDetail>("GET", `${T()}/products/${it.id}`, { token: o.token })).body.variants.some((v) => v.colour === "Sky blue")).toBe(true);
  });

  it("the list endpoint runs a fixed number of database queries however many rows it returns", async () => {
    const db = api.app.get(Db);
    const orig = db.q.bind(db);
    let n = 0;
    db.q = ((...a: Parameters<typeof orig>) => { n++; return orig(...a); }) as typeof db.q;
    const count = async (limit: number) => { n = 0; await api.call("GET", `${T()}/products?limit=${limit}`, { token: o.token }); return n; };
    let few: number, many: number;
    try { few = await count(2); many = await count(100); } finally { db.q = orig as typeof db.q; }
    expect(many).toBe(few); // no per-row queries
    expect(many).toBeLessThanOrEqual(6); // transaction set-up, the page, the total
  });
});

describe("images (S3-AT-03, S3-TC-03)", () => {
  it("converts an upload to WebP, serves it through a signed cached URL, and refuses bad links", async () => {
    const p = (await api.call<ProductDetail>("POST", `${T()}/products`, { token: o.token, body: { designNo: "IMG-1", name: "Photo", sizeIds: [ids.sizes["36 inch"]] } })).body;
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
    const p = (await api.call<ProductDetail>("POST", `${T()}/products`, { token: o.token, body: { designNo: "IMG-2", name: "Photo 2", sizeIds: [ids.sizes["36 inch"]] } })).body;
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
    const p = (await api.call<ProductDetail>("POST", `${T()}/products`, { token: o.token, body: { designNo: "PL-1", name: "Priced", mrp: 900, sizeIds: [ids.sizes["36 inch"], ids.sizes["44 inch"]] } })).body;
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

describe("catalogue UI fields (migration 020)", () => {
  it("stores bigger unit, supplier, four prices, alerts and extra details, and returns stock per variant", async () => {
    const vendor = (await api.call<{ id: string; name: string }>("POST", `${T()}/parties`, { token: o.token, body: { name: "Navkar Mills", kinds: ["vendor"], phone: "9876500011" } })).body;
    const made = await api.call<ProductDetail>("POST", `${T()}/products`, { token: o.token, body: {
      designNo: "CP-1042", name: "Cotton Poplin Dobby", hsn: "5208", mrp: 165, cost: 118, priceWholesale: 148, priceLowest: 130,
      biggerUnitName: "thaan", biggerUnitQty: 90, vendorId: vendor.id, alertBelow: 45, reorderTo: 300,
      extra: [{ name: "Composition", value: "100% cotton" }, { name: "Weave", value: "Dobby" }], sizeIds: [ids.sizes["36 inch"], ids.sizes["44 inch"]], colourIds: [ids.colours["Indigo"]] } });
    expect(made.status).toBe(201);
    expect(made.body).toMatchObject({ priceWholesale: 148, priceLowest: 130, mrp: 165, cost: 118, biggerUnitName: "thaan", biggerUnitQty: 90, vendorId: vendor.id, vendorName: "Navkar Mills", alertBelow: 45, reorderTo: 300, stock: 0 });
    expect(made.body.extra).toEqual([{ name: "Composition", value: "100% cotton" }, { name: "Weave", value: "Dobby" }]);
    expect(made.body.variants.every((v) => v.stock === 0 && v.colourHex !== undefined)).toBe(true);
    const patched = await api.call<ProductDetail>("PATCH", `${T()}/products/${made.body.id}`, { token: o.token, body: { extra: [{ name: "GSM", value: "120" }], alertBelow: 50 } });
    expect(patched.body).toMatchObject({ alertBelow: 50, extra: [{ name: "GSM", value: "120" }] });
    expect((await api.call("PATCH", `${T()}/products/${made.body.id}`, { token: o.token, body: { priceWholesale: -1 } })).status).toBe(400);
    const other = await api.newOwner("catvend");
    expect((await api.call("POST", `${T(other)}/products`, { token: other.token, body: { designNo: "X", name: "x", vendorId: vendor.id, sizeIds: [(await idsOf(other, "sizes"))["36 inch"]] } })).status).toBe(400);
  });

  it("list shows stock, counts and the Low colour, and filters by stock level, supplier, colour list and sort", async () => {
    const godown = (await api.call<Named[]>("GET", `${T()}/masters/godowns`, { token: o.token })).body[0]!;
    const p = (await api.call<ProductDetail>("POST", `${T()}/products`, { token: o.token, body: { designNo: "LOW-1", name: "Low stock design", alertBelow: 45, sizeIds: [ids.sizes["36 inch"], ids.sizes["44 inch"]], colourIds: [ids.colours["Indigo"], ids.colours["Sky blue"]] } })).body;
    const qty: Record<string, number> = { "Indigo|36 inch": 120, "Indigo|44 inch": 42, "Sky blue|36 inch": 80, "Sky blue|44 inch": 110 };
    const adj = await api.call("POST", `${T()}/stock/adjust`, { token: o.token, body: { godownId: godown.id, note: "opening", lines: p.variants.map((v) => ({ variantId: v.id, qty: qty[`${v.colour}|${v.size}`]! })) } });
    expect(adj.status).toBe(201);
    const row = (await api.call<ProductPage>("GET", `${T()}/products?q=LOW-1`, { token: o.token })).body.items[0]!;
    expect(row).toMatchObject({ stock: 352, colourCount: 2, widthCount: 2, lowColour: "Indigo", lowCount: 1 });
    const get = (await api.call<ProductDetail>("GET", `${T()}/products/${p.id}`, { token: o.token })).body;
    expect(get.stock).toBe(352);
    expect(get.godowns).toEqual([godown.name]);
    const low = (await api.call<ProductPage>("GET", `${T()}/products?stock=low`, { token: o.token })).body.items;
    expect(low.map((x) => x.designNo)).toContain("LOW-1");
    expect((await api.call<ProductPage>("GET", `${T()}/products?stock=out&q=LOW-1`, { token: o.token })).body.items).toHaveLength(0);
    expect((await api.call<ProductPage>("GET", `${T()}/products?colourId=${ids.colours["Indigo"]},${ids.colours["Sky blue"]}&q=LOW-1`, { token: o.token })).body.items).toHaveLength(1);
    expect((await api.call<ProductPage>("GET", `${T()}/products?colourId=${ids.colours["Teal"]}&q=LOW-1`, { token: o.token })).body.items).toHaveLength(0);
    const byName = (await api.call<ProductPage>("GET", `${T()}/products?sort=name&limit=2`, { token: o.token })).body;
    expect(byName.items).toHaveLength(2);
    expect(byName.items[0]!.name.toLowerCase() <= byName.items[1]!.name.toLowerCase()).toBe(true);
    const page2 = (await api.call<ProductPage>("GET", `${T()}/products?sort=name&limit=2&cursor=${byName.nextCursor}`, { token: o.token })).body;
    expect(page2.items[0]!.id).not.toBe(byName.items[0]!.id);
  });

  it("add color gives every width a variant, add width gives every color one, and repeating changes nothing", async () => {
    const p = (await api.call<ProductDetail>("POST", `${T()}/products`, { token: o.token, body: { designNo: "MX-1", name: "Matrix", sizeIds: [ids.sizes["36 inch"], ids.sizes["44 inch"]], colourIds: [ids.colours["Indigo"]] } })).body;
    const a = await api.call<ProductDetail>("POST", `${T()}/products/${p.id}/matrix`, { token: o.token, body: { colourIds: [ids.colours["Sky blue"]], colourCode: "bl" } });
    expect(a.status).toBe(201);
    expect(a.body.variants).toHaveLength(4);
    expect(a.body.variants.map((v) => v.sku)).toContain("MX1-36INCH-BL");
    const w = await api.call<ProductDetail>("POST", `${T()}/products/${p.id}/matrix`, { token: o.token, body: { sizeIds: [ids.sizes["58 inch"]] } });
    expect(w.body.variants).toHaveLength(6);
    expect(new Set(w.body.variants.map((v) => v.ean13)).size).toBe(6);
    expect((await api.call<ProductDetail>("POST", `${T()}/products/${p.id}/matrix`, { token: o.token, body: { sizeIds: [ids.sizes["58 inch"]] } })).body.variants).toHaveLength(6);
    expect((await api.call("POST", `${T()}/products/${p.id}/matrix`, { token: o.token, body: {} })).status).toBe(400);
    const other = await api.newOwner("catmx");
    expect((await api.call("POST", `${T(other)}/products/${p.id}/matrix`, { token: other.token, body: { sizeIds: [(await idsOf(other, "sizes"))["36 inch"]] } })).status).toBe(404);
  });

  it("photo slots hold one photo each: a new Front replaces the old one and the Front photo leads the list", async () => {
    const p = (await api.call<ProductDetail>("POST", `${T()}/products`, { token: o.token, body: { designNo: "SL-1", name: "Slots", sizeIds: [ids.sizes["36 inch"]] } })).body;
    const img = await png();
    const up = (slot: string) => api.call<{ id: string; slot: string }>("POST", `${T()}/products/${p.id}/images?slot=${slot}`, { token: o.token, raw: { type: "image/png", data: img } });
    const back = (await up("back")).body, front1 = (await up("front")).body, front2 = (await up("front")).body;
    expect(front2.slot).toBe("front");
    const d = (await api.call<ProductDetail>("GET", `${T()}/products/${p.id}`, { token: o.token })).body;
    expect(d.images.map((i) => i.slot)).toEqual(["front", "back"]);
    expect(d.images.map((i) => i.id)).not.toContain(front1.id);
    expect(d.images[1]!.id).toBe(back.id);
    expect((await up("sideways")).status).toBe(400);
  });

  it("categories list with counts (children roll up) and defaults; create, move and archive", async () => {
    const taxes = (await api.call<Named[]>("GET", `${T()}/masters/taxes`, { token: o.token })).body;
    const parent = (await api.call<{ id: string }>("POST", `${T()}/categories`, { token: o.token, body: { name: "Cotton Prints", defaultHsn: "5208", defaultTaxRateId: taxes[0]!.id } })).body;
    const child = await api.call<{ id: string; parentId: string; showOnline: boolean }>("POST", `${T()}/categories`, { token: o.token, body: { name: "Cotton Cambric", parentId: parent.id, showOnline: false } });
    expect(child.status).toBe(201);
    expect(child.body).toMatchObject({ parentId: parent.id, showOnline: false });
    await api.call("POST", `${T()}/products`, { token: o.token, body: { designNo: "CAT-1", name: "In child", categoryId: child.body.id, sizeIds: [ids.sizes["36 inch"]] } });
    const list = (await api.call<{ id: string; products: number; defaultHsn: string }[]>("GET", `${T()}/categories`, { token: o.token })).body;
    expect(list.find((c) => c.id === child.body.id)!.products).toBe(1);
    expect(list.find((c) => c.id === parent.id)).toMatchObject({ products: 1, defaultHsn: "5208" });
    const filtered = (await api.call<ProductPage>("GET", `${T()}/products?categoryId=${parent.id}`, { token: o.token })).body.items;
    expect(filtered.map((x) => x.designNo)).toContain("CAT-1");
    expect((await api.call("POST", `${T()}/categories`, { token: o.token, body: { name: "cotton prints" } })).status).toBe(409);
    expect((await api.call("PATCH", `${T()}/categories/${parent.id}`, { token: o.token, body: { parentId: parent.id } })).status).toBe(400);
    await api.call("PATCH", `${T()}/categories/${child.body.id}`, { token: o.token, body: { archived: true } });
    expect((await api.call<{ id: string }[]>("GET", `${T()}/categories`, { token: o.token })).body.map((c) => c.id)).not.toContain(child.body.id);
    const other = await api.newOwner("catcat");
    expect((await api.call<{ id: string }[]>("GET", `${T(other)}/categories`, { token: other.token })).body.map((c) => c.id)).not.toContain(parent.id);
  });

  it("option groups start with Weave and Weight (GSM), take new groups and values, and stay per team", async () => {
    const first = (await api.call<{ id: string; name: string; values: { id: string; name: string }[] }[]>("GET", `${T()}/option-groups`, { token: o.token })).body;
    expect(first.map((g) => g.name)).toEqual(["Weave", "Weight (GSM)"]);
    expect(first[0]!.values.map((v) => v.name)).toEqual(["Plain", "Twill", "Dobby", "Satin", "Slub"]);
    const added = (await api.call<typeof first>("POST", `${T()}/option-groups/${first[0]!.id}/values`, { token: o.token, body: { name: "Jacquard" } })).body;
    expect(added[0]!.values.map((v) => v.name)).toContain("Jacquard");
    expect((await api.call("POST", `${T()}/option-groups/${first[0]!.id}/values`, { token: o.token, body: { name: "jacquard" } })).status).toBe(409);
    const made = (await api.call<typeof first>("POST", `${T()}/option-groups`, { token: o.token, body: { name: "Shrinkage" } })).body;
    expect(made.map((g) => g.name)).toContain("Shrinkage");
    const gone = (await api.call<typeof first>("DELETE", `${T()}/option-values/${added[0]!.values.find((v) => v.name === "Jacquard")!.id}`, { token: o.token })).body;
    expect(gone[0]!.values.map((v) => v.name)).not.toContain("Jacquard");
    const staff = await api.joinTeam(o, "ogstaff", "staff");
    expect((await api.call("GET", `${T()}/option-groups`, { token: staff.token })).status).toBe(200);
    expect((await api.call("POST", `${T()}/option-groups`, { token: staff.token, body: { name: "Nope" } })).status).toBe(403);
    const other = await api.newOwner("ogother");
    expect((await api.call<typeof first>("GET", `${T(other)}/option-groups`, { token: other.token })).body.map((g) => g.name)).not.toContain("Shrinkage");
  });

  it("import keeps wholesale and lowest prices", async () => {
    const r = await api.call<ImportResult>("POST", `${T()}/products/import`, { token: o.token, body: { rows: [{ designNo: "IMP-W1", name: "Imported", mrp: 165, wholesale: 148, lowest: 130, sizes: "36 inch" }] } });
    expect(r.body).toMatchObject({ created: 1, errors: [] });
    const row = (await api.call<ProductPage>("GET", `${T()}/products?q=IMP-W1`, { token: o.token })).body.items[0]!;
    expect(row).toMatchObject({ mrp: 165, priceWholesale: 148 });
    expect((await api.call<ProductDetail>("GET", `${T()}/products/${row.id}`, { token: o.token })).body.priceLowest).toBe(130);
  });

  it("tells how many match the filters on every page, and the pages do not overlap", async () => {
    await api.call<ImportResult>("POST", `${T()}/products/import`, { token: o.token, body: { rows: [1, 2, 3, 4, 5].map((n) => ({ designNo: `ZPG-${n}`, name: `Paged ${n}`, mrp: 100 * n, sizes: "36 inch" })) } });
    const res = async (q: string) => (await api.call<ProductPage>("GET", `${T()}/products?${q}`, { token: o.token })).body;
    for (const q of ["q=ZPG", "q=ZPG&sort=name", "q=ZPG&stock=out", "q=ZPG&stock=out&sort=stock", "q=ZPG&minPrice=200"]) {
      const all = await res(`${q}&limit=100`);
      expect(all.items.length).toBeGreaterThan(2); expect(all.found).toBe(all.items.length);
      const seen: string[] = []; let cursor: string | null = null;
      do { const p: ProductPage = await res(`${q}&limit=2${cursor ? `&cursor=${cursor}` : ""}`); expect(p.found).toBe(all.found); seen.push(...p.items.map((x) => x.id)); cursor = p.nextCursor; } while (cursor);
      expect(seen).toEqual(all.items.map((x) => x.id));
    }
  });

  it("lists can be narrowed by price range (the sale price shown on the list, else the MRP) and GST rate", async () => {
    const res = (q: string) => api.call<ProductPage>("GET", `${T()}/products?${q}`, { token: o.token });
    const cheap = (await res("q=IMP-W1&minPrice=140&maxPrice=150")).body.items.map((x) => x.designNo);
    expect(cheap).toEqual(["IMP-W1"]);
    expect((await res("q=IMP-W1&minPrice=150")).body.items).toHaveLength(0);
    expect((await res("q=IMP-W1&maxPrice=140")).body.items).toHaveLength(0);
    const tax = (await api.call<{ id: string }[]>("GET", `${T()}/masters/taxes`, { token: o.token })).body[0]!.id;
    expect((await res(`taxRateId=${tax}&limit=1`)).status).toBe(200);
  });

  it("each product shows its price in every active price list", async () => {
    const p = (await api.call<ProductDetail>("POST", `${T()}/products`, { token: o.token, body: { designNo: "PP-1", name: "Per list", sizeIds: [ids.sizes["36 inch"]] } })).body;
    const pl = (await api.call<{ id: string }>("POST", `${T()}/pricelists`, { token: o.token, body: { name: "Dealer", priceCode: "DL" } })).body;
    await api.call("PUT", `${T()}/pricelists/${pl.id}/items`, { token: o.token, body: { items: [{ productId: p.id, price: 99 }] } });
    const r = (await api.call<{ id: string; name: string; price: number | null }[]>("GET", `${T()}/products/${p.id}/pricelists`, { token: o.token })).body;
    expect(r.find((x) => x.id === pl.id)).toMatchObject({ name: "Dealer", price: 99 });
    const p2 = (await api.call<ProductDetail>("POST", `${T()}/products`, { token: o.token, body: { designNo: "PP-2", name: "No price", sizeIds: [ids.sizes["36 inch"]] } })).body;
    expect((await api.call<{ id: string; price: number | null }[]>("GET", `${T()}/products/${p2.id}/pricelists`, { token: o.token })).body.find((x) => x.id === pl.id)!.price).toBeNull();
  });
});

describe("who may do what", () => {
  it("staff reads the catalogue but cannot change it; a salesperson can add designs but not delete them", async () => {
    const staff = await api.joinTeam(o, "pstaff", "staff"), sales = await api.joinTeam(o, "psales", "salesperson");
    expect((await api.call("GET", `${T()}/products?limit=5`, { token: staff.token })).status).toBe(200);
    expect((await api.call("POST", `${T()}/products`, { token: staff.token, body: { designNo: "S-1", name: "x", sizeIds: [ids.sizes["36 inch"]] } })).status).toBe(403);
    const made = await api.call<ProductDetail>("POST", `${T()}/products`, { token: sales.token, body: { designNo: "S-2", name: "By clerk", sizeIds: [ids.sizes["36 inch"]] } });
    expect(made.status).toBe(201);
    expect((await api.call("DELETE", `${T()}/products/${made.body.id}`, { token: sales.token })).status).toBe(403);
  });

  it("import reuses a list entry spelt another way (Meter/Metre, 44 inch/44) and explains a bad number in plain words", async () => {
    const T2 = () => `/teams/${o.teamId}`;
    const sizes = (await api.call<{ name: string }[]>("GET", `${T2()}/masters/sizes`, { token: o.token })).body.length;
    const units = (await api.call<{ name: string }[]>("GET", `${T2()}/masters/units`, { token: o.token })).body.length;
    const r = await api.call<ImportResult>("POST", `${T2()}/products/import`, { token: o.token, body: { rows: [
      { designNo: "KEY-1", name: "Keyed", unit: "Metre", sizes: "44" },
      { designNo: "KEY-2", name: "Keyed too", unit: "Meter", sizes: "44 inch", mrp: "abc" },
    ] } });
    expect(r.status).toBe(200);
    expect(r.body.errors.find((e) => e.row === 2)?.message ?? "").toMatch(/Retail rate must be a number/);
    expect((await api.call<{ name: string }[]>("GET", `${T2()}/masters/units`, { token: o.token })).body.length).toBeLessThanOrEqual(units + 1);
    expect((await api.call<{ name: string }[]>("GET", `${T2()}/masters/sizes`, { token: o.token })).body.length).toBeLessThanOrEqual(sizes + 1);
  });
});

describe("the price a bill starts with", () => {
  it("is Retail when it is set, else the Sale price, and never 0 while one of them is there", async () => {
    const make = (designNo: string, prices: object) => api.call("POST", `${T()}/products`, { token: o.token, body: { designNo, name: designNo, sizeIds: [ids.sizes["36 inch"]], ...prices } });
    await make("PR-SALE", { priceWholesale: 10 });
    await make("PR-ZERO", { priceWholesale: 12, mrp: 0 });
    await make("PR-BOTH", { priceWholesale: 10, mrp: 15 });
    await make("PR-MRP", { mrp: 20 });
    await make("PR-NONE", {});
    const rows = (await api.call<{ designNo: string; variantId: string; rate: number }[]>("GET", `${T()}/sales/items?q=PR-`, { token: o.token })).body;
    expect(Object.fromEntries(rows.map((r) => [r.designNo, r.rate]))).toEqual({ "PR-SALE": 10, "PR-ZERO": 12, "PR-BOTH": 15, "PR-MRP": 20, "PR-NONE": 0 });
    // Printed labels follow the same rule.
    const sale = rows.find((r) => r.designNo === "PR-SALE")!.variantId;
    expect((await api.call<{ price: number }[]>("GET", `${T()}/labels?variantIds=${sale}`, { token: o.token })).body[0]!.price).toBe(10);
    // A customer's own price list still comes first.
    const pl = (await api.call<{ id: string }>("POST", `${T()}/pricelists`, { token: o.token, body: { name: "Friends" } })).body.id;
    const product = (await api.call<{ items: { id: string }[] }>("GET", `${T()}/products?q=PR-SALE`, { token: o.token })).body.items[0]!.id;
    await api.call("PUT", `${T()}/pricelists/${pl}/items`, { token: o.token, body: { items: [{ productId: product, price: 8 }] } });
    const party = (await api.call<{ id: string }>("POST", `${T()}/parties`, { token: o.token, body: { name: "Friend", kinds: ["customer"], pricelistId: pl } })).body.id;
    expect((await api.call<{ rate: number }[]>("GET", `${T()}/sales/items?q=PR-SALE&partyId=${party}`, { token: o.token })).body[0]!.rate).toBe(8);
  });
});
