import { BadRequestException, ConflictException, Inject, Injectable, NotFoundException, PayloadTooLargeException } from "@nestjs/common";
import { ImportRowSchema, makeEan13, type CategoryRow, type ImageInfo, type OptionGroup, type ImportResult, type ProductDetail, type ProductListItem, type ProductPage, type VariantInfo } from "@dhagabook/shared";
import { z } from "zod";
import { CONFIG, type AppConfig } from "../config";
import { ArchiveService } from "../archive/archive.service";
import { Db } from "../db/db.service";
import { processImage, signImage } from "./images";

type Row = Record<string, unknown>;
const slug = (s: string) => s.toUpperCase().replace(/[^A-Z0-9]+/g, "");
const like = (q: string) => `%${q.replace(/[\\%_]/g, (c) => `\\${c}`)}%`;
const MAX_IMAGES = 8;
const COUNTS = "p.track_stock AND NOT p.is_service";

/** "44 inch" and "44", "Meter" and "Metre" are the same list entry when a file is imported, so the lists do not fill with near-duplicates. */
const masterKey = (v: string): string => v.toLowerCase().replace(/\s+/g, "").replace(/(?<=\d)(inches|inch|in|")$/, "").replace(/^(meters?|metres?|mtrs?|mtr)$/, "metre");

@Injectable()
export class ProductsService {
  constructor(private readonly db: Db, private readonly archive: ArchiveService, @Inject(CONFIG) private readonly cfg: AppConfig) {}

  private url = (id: string, size: "large" | "thumb") => `/img/${id}/${size}?s=${signImage(this.cfg.jwtSecret, id)}`;

  /** Hand out `count` consecutive EAN-13 codes. The counter row is locked by the update, so two requests never share a code. */
  private async reserveEans(teamId: string, count: number): Promise<string[]> {
    const r = await this.db.one<{ n: string }>("INSERT INTO ean_counters (team_id, n) VALUES ($1, $2) ON CONFLICT (team_id) DO UPDATE SET n = ean_counters.n + $2 RETURNING n", [teamId, count]);
    const end = Number(r!.n);
    return Array.from({ length: count }, (_, i) => makeEan13(end - count + 1 + i));
  }

  private fail(e: unknown): never {
    const err = e as { code?: string; constraint?: string };
    if (err.code === "23505") {
      if (err.constraint === "products_design_uq") throw new ConflictException("That design number already exists");
      if (err.constraint === "variants_sku_uq") throw new ConflictException("That SKU already exists");
      throw new ConflictException("That combination already exists");
    }
    if (err.code === "23503") throw new BadRequestException("Unknown category, tax rate, unit, size or colour");
    throw e;
  }

  async list(f: { q?: string; categoryId?: string; colourId?: string; sizeId?: string; vendorId?: string; taxRateId?: string; minPrice?: number; maxPrice?: number; stock?: "low" | "in" | "out"; sort?: "newest" | "name" | "code" | "stock"; archived?: string; cursor?: string; page?: number; limit: number }): Promise<ProductPage> {
    const where: string[] = [f.archived === "1" ? "p.purged_at IS NULL" : f.archived === "only" ? "p.archived AND p.purged_at IS NULL" : "NOT p.archived"];
    const args: unknown[] = [];
    const arg = (v: unknown) => { args.push(v); return `$${args.length}`; };
    if (f.q) { const n = arg(like(f.q)); where.push(`(p.design_no ILIKE ${n} OR p.name ILIKE ${n} OR EXISTS (SELECT 1 FROM product_variants v WHERE v.team_id = p.team_id AND v.product_id = p.id AND (v.ean13 = ${arg(f.q)} OR v.sku ILIKE ${n})))`); }
    if (f.categoryId) where.push(`(p.category_id = ${arg(f.categoryId)} OR p.category_id IN (SELECT id FROM categories WHERE parent_id = $${args.length}))`);
    if (f.colourId) where.push(`EXISTS (SELECT 1 FROM product_variants v WHERE v.team_id = p.team_id AND v.product_id = p.id AND v.colour_id = ANY(${arg(f.colourId.split(","))}::uuid[]))`);
    if (f.sizeId) where.push(`EXISTS (SELECT 1 FROM product_variants v WHERE v.team_id = p.team_id AND v.product_id = p.id AND v.size_id = ANY(${arg(f.sizeId.split(","))}::uuid[]))`);
    if (f.vendorId) where.push(`p.vendor_id = ${arg(f.vendorId)}`);
    if (f.taxRateId) where.push(`p.tax_rate_id = ${arg(f.taxRateId)}`);
    // The price the lists show: the sale price, or the MRP when there is none.
    const price = "COALESCE(NULLIF(p.price_wholesale, 0), p.mrp)";
    if (f.minPrice != null) where.push(`${price} >= ${arg(f.minPrice)}`);
    if (f.maxPrice != null) where.push(`${price} <= ${arg(f.maxPrice)}`);
    if (f.stock === "low") where.push("s.low_count > 0", COUNTS);
    if (f.stock === "out") where.push("s.stock <= 0", COUNTS);
    if (f.stock === "in") where.push("s.stock > 0", COUNTS);
    const sort = f.sort ?? "newest";
    const order = { newest: "p.created_at DESC, p.id DESC", name: "lower(p.name), p.id", code: "lower(p.design_no), p.id", stock: "s.stock DESC, p.id" }[sort];
    const matching = where.join(" AND "), matchingArgs = args.length; // the filters alone, before the place in the list
    let offset = f.page ? (f.page - 1) * f.limit : 0;
    if (f.cursor && !f.page) {
      let c: { t?: string; id?: string; o?: number };
      try { c = z.object({ t: z.string().optional(), id: z.string().uuid().optional(), o: z.number().int().min(0).optional() }).parse(JSON.parse(Buffer.from(f.cursor, "base64url").toString())); } catch { throw new BadRequestException("Bad cursor"); }
      if (sort === "newest" && c.t && c.id) where.push(`(p.created_at, p.id) < (${arg(c.t)}::timestamptz, ${arg(c.id)}::uuid)`);
      else offset = c.o ?? 0;
    }
    const stockOf = `LEFT JOIN LATERAL (
         SELECT count(*)::int AS variants, count(DISTINCT v.colour_id)::int AS colours, count(DISTINCT v.size_id)::int AS widths,
                coalesce(sum(q.qty), 0)::float8 AS stock,
                count(*) FILTER (WHERE p.track_stock AND coalesce(nullif(al.below, 0), p.alert_below) > 0 AND q.qty < coalesce(nullif(al.below, 0), p.alert_below))::int AS low_count,
                (array_agg(coalesce(c.name, 'stock') ORDER BY c.sort NULLS FIRST, v.sku) FILTER (WHERE p.track_stock AND coalesce(nullif(al.below, 0), p.alert_below) > 0 AND q.qty < coalesce(nullif(al.below, 0), p.alert_below)))[1] AS low_colour
         FROM product_variants v
         LEFT JOIN colours c ON c.team_id = v.team_id AND c.id = v.colour_id
         LEFT JOIN stock_alerts al ON al.team_id = v.team_id AND al.variant_id = v.id
         LEFT JOIN LATERAL (SELECT coalesce(sum(l.qty), 0) AS qty FROM stock_levels l WHERE l.team_id = v.team_id AND l.variant_id = v.id) q ON TRUE
         WHERE v.team_id = p.team_id AND v.product_id = p.id AND NOT v.archived) s ON TRUE`;
    // One query for the whole page: stock, colour/width counts, low colours and the first photo come along as lateral joins.
    const rows = await this.db.q<{ id: string; designNo: string; name: string; categoryId: string | null; categoryName: string | null; mrp: string; priceWholesale: string; unitName: string | null; unitCode: string | null; stock: number; colourCount: number; widthCount: number; lowColour: string | null; lowCount: number; archived: boolean; trackStock: boolean; variantCount: number; imageId: string | null; lqip: string | null; createdAt: string }>(
      `SELECT p.id, p.design_no AS "designNo", p.name, p.category_id AS "categoryId", cat.name AS "categoryName", p.mrp, p.price_wholesale AS "priceWholesale",
              u.name AS "unitName", u.code AS "unitCode", s.stock, s.colours AS "colourCount", s.widths AS "widthCount", s.low_colour AS "lowColour", s.low_count AS "lowCount", p.archived, (p.track_stock AND NOT p.is_service) AS "trackStock", s.variants AS "variantCount",
              i.id AS "imageId", i.lqip, to_char(p.created_at AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.US"Z"') AS "createdAt"
       FROM products p
       LEFT JOIN categories cat ON cat.team_id = p.team_id AND cat.id = p.category_id
       LEFT JOIN units u ON u.team_id = p.team_id AND u.id = p.unit_id
       ${stockOf}
       LEFT JOIN LATERAL (SELECT id, lqip FROM product_images i WHERE i.team_id = p.team_id AND i.product_id = p.id ORDER BY (slot = 'front') DESC, position, created_at LIMIT 1) i ON TRUE
       WHERE ${where.join(" AND ")} ORDER BY ${order} OFFSET ${offset} LIMIT ${f.limit + 1}`, args);
    const page = rows.slice(0, f.limit);
    const last = page[page.length - 1];
    const items: ProductListItem[] = page.map((r) => ({
      id: r.id, designNo: r.designNo, name: r.name, categoryId: r.categoryId, categoryName: r.categoryName, mrp: Number(r.mrp), priceWholesale: Number(r.priceWholesale),
      unitName: r.unitName, unitCode: r.unitCode, stock: r.stock, colourCount: r.colourCount, widthCount: r.widthCount, lowColour: r.lowColour, lowCount: r.lowCount,
      archived: r.archived, trackStock: r.trackStock, variantCount: r.variantCount,
      imageId: r.imageId, imageUrl: r.imageId ? this.url(r.imageId, "large") : null, thumbUrl: r.imageId ? this.url(r.imageId, "thumb") : null, lqip: r.lqip,
    }));
    const nextCursor = rows.length > f.limit && last ? Buffer.from(JSON.stringify(sort === "newest" ? { t: last.createdAt, id: last.id } : { o: offset + f.limit })).toString("base64url") : null;
    const total = f.cursor ? 0 : (await this.db.one<{ n: number }>(`SELECT count(*)::int AS n FROM products WHERE ${f.archived === "only" ? "archived AND purged_at IS NULL" : "NOT archived"}`))!.n;
    const found = (await this.db.one<{ n: number }>(`SELECT count(*)::int AS n FROM products p ${f.stock ? stockOf : ""} WHERE ${matching}`, args.slice(0, matchingArgs)))!.n;
    return { items, nextCursor, total, found };
  }

  async get(id: string): Promise<ProductDetail> {
    const p = await this.db.one<Row>(
      `SELECT p.id, p.design_no AS "designNo", p.name, p.description, p.category_id AS "categoryId", p.tax_rate_id AS "taxRateId", p.unit_id AS "unitId", p.hsn, p.mrp, p.cost, p.archived,
              cat.name AS "categoryName", u.name AS "unitName", u.code AS "unitCode", t.rate AS "taxRate",
              p.bigger_unit_name AS "biggerUnitName", p.bigger_unit_qty AS "biggerUnitQty", p.vendor_id AS "vendorId", v.name AS "vendorName", p.is_service AS "isService", p.track_stock AS "trackStock", p.tax_kind AS "taxKind", p.slab_limit::float8 AS "slabLimit", p.slab_pct::float8 AS "slabPct",
              p.price_wholesale AS "priceWholesale", p.price_lowest AS "priceLowest", p.alert_below::float8 AS "alertBelow", p.reorder_to::float8 AS "reorderTo", p.extra
       FROM products p LEFT JOIN categories cat ON cat.team_id = p.team_id AND cat.id = p.category_id
       LEFT JOIN units u ON u.team_id = p.team_id AND u.id = p.unit_id LEFT JOIN tax_rates t ON t.team_id = p.team_id AND t.id = p.tax_rate_id
       LEFT JOIN parties v ON v.team_id = p.team_id AND v.id = p.vendor_id WHERE p.id = $1 AND p.purged_at IS NULL`, [id]);
    if (!p) throw new NotFoundException("Product not found");
    const variants = await this.db.q<VariantInfo & { mrp: string | null }>(
      `SELECT v.id, v.sku, v.ean13, v.size_id AS "sizeId", s.name AS size, v.colour_id AS "colourId", c.name AS colour, c.hex AS "colourHex", v.mrp, v.archived,
              (SELECT coalesce(sum(l.qty), 0)::float8 FROM stock_levels l WHERE l.team_id = v.team_id AND l.variant_id = v.id) AS stock
       FROM product_variants v JOIN sizes s ON s.team_id = v.team_id AND s.id = v.size_id LEFT JOIN colours c ON c.team_id = v.team_id AND c.id = v.colour_id
       WHERE v.product_id = $1 AND v.purged_at IS NULL ORDER BY s.sort, c.sort NULLS FIRST, v.sku`, [id]);
    const images = await this.db.q<{ id: string; lqip: string; width: number; height: number; slot: ImageInfo["slot"]; colourId: string | null }>("SELECT id, lqip, width, height, slot, colour_id AS \"colourId\" FROM product_images WHERE product_id = $1 ORDER BY (slot = 'front') DESC, position, created_at", [id]);
    const godowns = await this.db.q<{ name: string }>("SELECT DISTINCT g.name FROM stock_levels l JOIN product_variants v ON v.team_id = l.team_id AND v.id = l.variant_id JOIN godowns g ON g.team_id = l.team_id AND g.id = l.godown_id WHERE v.product_id = $1 AND l.qty > 0 ORDER BY g.name", [id]);
    return {
      ...(p as unknown as ProductDetail), mrp: Number(p.mrp), cost: Number(p.cost), priceWholesale: Number(p.priceWholesale), priceLowest: Number(p.priceLowest),
      biggerUnitQty: Number(p.biggerUnitQty), taxRate: p.taxRate === null ? null : Number(p.taxRate),
      stock: variants.filter((v) => !v.archived).reduce((n, v) => n + v.stock, 0), godowns: godowns.map((g) => g.name),
      variants: variants.map((v) => ({ ...v, mrp: v.mrp === null ? null : Number(v.mrp) })),
      images: images.map<ImageInfo>((i) => ({ id: i.id, slot: i.slot, url: this.url(i.id, "large"), thumbUrl: this.url(i.id, "thumb"), lqip: i.lqip, width: i.width, height: i.height, colourId: i.colourId })),
    };
  }

  async create(teamId: string, b: { designNo: string; name: string; description?: string; categoryId?: string | null; taxRateId?: string | null; unitId?: string | null; hsn?: string; mrp?: number; cost?: number; priceWholesale?: number; priceLowest?: number; isService?: boolean; taxKind?: string; slabLimit?: number | null; slabPct?: number | null; trackStock?: boolean; biggerUnitName?: string; biggerUnitQty?: number; vendorId?: string | null; alertBelow?: number; reorderTo?: number; extra?: { name: string; value: string }[]; sizeIds: string[]; colourIds: string[] }): Promise<ProductDetail> {
    const sizeIds = [...new Set(b.sizeIds)], colourIds = [...new Set(b.colourIds)];
    const sizes = await this.db.q<{ id: string; name: string }>("SELECT id, name FROM sizes WHERE id = ANY($1::uuid[])", [sizeIds]);
    const colours = colourIds.length ? await this.db.q<{ id: string; name: string }>("SELECT id, name FROM colours WHERE id = ANY($1::uuid[])", [colourIds]) : [];
    if (sizes.length !== sizeIds.length || colours.length !== colourIds.length) throw new BadRequestException("Unknown size or colour");
    let id: string;
    try {
      id = (await this.db.one<{ id: string }>(
        `INSERT INTO products (team_id, design_no, name, description, category_id, tax_rate_id, unit_id, hsn, mrp, cost, price_wholesale, price_lowest, bigger_unit_name, bigger_unit_qty, vendor_id, alert_below, reorder_to, extra, is_service, tax_kind, slab_limit, slab_pct, track_stock)
         VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16,$17,$18::jsonb,$19,$20,$21,$22,$23) RETURNING id`,
        [teamId, b.designNo, b.name, b.description ?? "", b.categoryId ?? null, b.taxRateId ?? null, b.unitId ?? null, b.hsn ?? "", b.mrp ?? 0, b.cost ?? 0,
         b.priceWholesale ?? 0, b.priceLowest ?? 0, b.biggerUnitName ?? "", b.biggerUnitQty ?? 0, b.vendorId ?? null, b.alertBelow ?? 0, b.reorderTo ?? 0, JSON.stringify(b.extra ?? []), b.isService ?? false, b.taxKind ?? "taxable", b.slabLimit ?? null, b.slabPct ?? null, b.trackStock ?? true]))!.id;
      const combos = sizes.flatMap((s) => (colours.length ? colours : [null]).map((c) => ({ s, c })));
      const eans = await this.reserveEans(teamId, combos.length);
      await this.db.q(
        `INSERT INTO product_variants (team_id, product_id, size_id, colour_id, sku, ean13) SELECT $1, $2, * FROM unnest($3::uuid[], $4::uuid[], $5::text[], $6::text[])`,
        [teamId, id, combos.map((x) => x.s.id), combos.map((x) => x.c?.id ?? null), await this.freeSkus(combos.map((x) => [slug(b.designNo), slug(x.s.name), x.c ? slug(x.c.name) : ""].filter(Boolean).join("-"))), eans]);
    } catch (e) { this.fail(e); }
    return this.get(id);
  }

  async update(id: string, b: Row): Promise<ProductDetail> {
    const map: Record<string, string> = { designNo: "design_no", name: "name", description: "description", categoryId: "category_id", taxRateId: "tax_rate_id", unitId: "unit_id", hsn: "hsn", mrp: "mrp", cost: "cost", archived: "archived",
      priceWholesale: "price_wholesale", priceLowest: "price_lowest", biggerUnitName: "bigger_unit_name", biggerUnitQty: "bigger_unit_qty", vendorId: "vendor_id", alertBelow: "alert_below", reorderTo: "reorder_to", extra: "extra", isService: "is_service", taxKind: "tax_kind", slabLimit: "slab_limit", slabPct: "slab_pct", trackStock: "track_stock" };
    const f = Object.keys(b).filter((k) => k in map && b[k] !== undefined);
    if (!f.length) throw new BadRequestException("Nothing to change");
    try {
      const r = await this.db.one(`UPDATE products SET ${f.map((k, i) => `${map[k]} = $${i + 2}${k === "extra" ? "::jsonb" : ""}`).join(", ")}, updated_at = now() WHERE id = $1 RETURNING id`, [id, ...f.map((k) => (k === "extra" ? JSON.stringify(b[k]) : b[k]))]);
      if (!r) throw new NotFoundException("Product not found");
    } catch (e) { if (e instanceof NotFoundException) throw e; this.fail(e); }
    return this.get(id);
  }

  /** Delete = move to the Archive: gone from lists, sales and scanning; old bills still show it. */
  async remove(id: string): Promise<void> { if (!(await this.archive.mark("products", id))) throw new NotFoundException("Product not found"); }

  /** SKUs for new variants. A deleted product or colour keeps its code, so the same one made again gets the next free number. */
  private async freeSkus(want: string[]): Promise<string[]> {
    const old = new Set((await this.db.q<{ s: string }>("SELECT lower(v.sku) AS s FROM product_variants v JOIN products p ON p.id = v.product_id WHERE (p.archived OR v.archived) AND lower(v.sku) LIKE ANY($1::text[])", [want.map((s) => `${s.toLowerCase().replace(/[\\%_]/g, (c) => `\\${c}`)}%`)])).map((r) => r.s));
    return want.map((s) => { let x = s, n = 2; while (old.has(x.toLowerCase())) x = `${s}-${n++}`; return x; });
  }
  /** Colours and sizes of this product that were taken off before come back as they were, instead of being made twice. */
  private async revive(productId: string, combos: { sid: string; cid: string | null }[]): Promise<Set<string>> {
    if (!combos.length) return new Set();
    const r = await this.db.q<{ s: string; c: string | null }>(`UPDATE product_variants v SET archived = false, deleted = false, purged_at = NULL FROM unnest($2::uuid[], $3::uuid[]) AS w(sid, cid)
      WHERE v.product_id = $1 AND v.archived AND v.size_id = w.sid AND v.colour_id IS NOT DISTINCT FROM w.cid RETURNING v.size_id AS s, v.colour_id AS c`, [productId, combos.map((x) => x.sid), combos.map((x) => x.cid)]);
    return new Set(r.map((x) => `${x.s}|${x.c ?? ""}`));
  }

  async addVariant(teamId: string, productId: string, b: { sizeId: string; colourId?: string | null; sku?: string; mrp?: number | null }): Promise<ProductDetail> {
    const p = await this.db.one<{ design_no: string }>("SELECT design_no FROM products WHERE id = $1", [productId]);
    if (!p) throw new NotFoundException("Product not found");
    const s = await this.db.one<{ name: string }>("SELECT name FROM sizes WHERE id = $1", [b.sizeId]);
    const c = b.colourId ? await this.db.one<{ name: string }>("SELECT name FROM colours WHERE id = $1", [b.colourId]) : null;
    if (!s || (b.colourId && !c)) throw new BadRequestException("Unknown size or colour");
    if ((await this.revive(productId, [{ sid: b.sizeId, cid: b.colourId ?? null }])).size) return this.get(productId);
    const [ean] = await this.reserveEans(teamId, 1);
    try {
      await this.db.q("INSERT INTO product_variants (team_id, product_id, size_id, colour_id, sku, ean13, mrp) VALUES ($1,$2,$3,$4,$5,$6,$7)",
        [teamId, productId, b.sizeId, b.colourId ?? null, b.sku ?? (await this.freeSkus([[slug(p.design_no), slug(s.name), c ? slug(c.name) : ""].filter(Boolean).join("-")]))[0], ean, b.mrp ?? null]);
    } catch (e) { this.fail(e); }
    return this.get(productId);
  }

  async updateVariant(id: string, b: { sku?: string; mrp?: number | null; archived?: boolean }): Promise<void> {
    const f = (["sku", "mrp", "archived"] as const).filter((k) => b[k] !== undefined);
    if (!f.length) throw new BadRequestException("Nothing to change");
    try { if (!(await this.db.one(`UPDATE product_variants SET ${f.map((k, i) => `${k} = $${i + 2}`).join(", ")} WHERE id = $1 RETURNING id`, [id, ...f.map((k) => b[k])]))) throw new NotFoundException("Variant not found"); }
    catch (e) { if (e instanceof NotFoundException) throw e; this.fail(e); }
  }

  /** Delete = move to the Archive. */
  async removeVariant(id: string): Promise<void> {
    if (!(await this.db.one("UPDATE product_variants SET archived = true, deleted = true WHERE id = $1 RETURNING id", [id]))) throw new NotFoundException("Variant not found");
  }

  async addImage(teamId: string, productId: string, raw: Buffer, slot: ImageInfo["slot"] = "", colourId: string | null = null): Promise<ImageInfo> {
    if (!Buffer.isBuffer(raw) || raw.length === 0) throw new BadRequestException("Send the image as the request body");
    if (!(await this.db.one("SELECT 1 FROM products WHERE id = $1", [productId]))) throw new NotFoundException("Product not found");
    // A named slot (front, back, draped, label) holds one photo: a new upload replaces the old one.
    if (slot) await this.db.q("DELETE FROM product_images WHERE product_id = $1 AND slot = $2", [productId, slot]);
    const n = (await this.db.one<{ n: number }>("SELECT count(*)::int AS n FROM product_images WHERE product_id = $1", [productId]))!.n;
    if (n >= MAX_IMAGES) throw new PayloadTooLargeException(`At most ${MAX_IMAGES} photos per product`);
    const p = await processImage(raw);
    const r = await this.db.one<{ id: string }>("INSERT INTO product_images (team_id, product_id, position, width, height, large, thumb, lqip, slot, colour_id) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10) RETURNING id", [teamId, productId, n, p.width, p.height, p.large, p.thumb, p.lqip, slot, colourId]);
    return { slot, id: r!.id, url: this.url(r!.id, "large"), thumbUrl: this.url(r!.id, "thumb"), lqip: p.lqip, width: p.width, height: p.height, colourId };
  }

  async removeImage(id: string): Promise<void> {
    const x = await this.db.one<{ name: string; code: string }>("SELECT p.name, p.design_no AS code FROM product_images i JOIN products p ON p.id = i.product_id WHERE i.id = $1", [id]);
    if (!x) throw new NotFoundException("Image not found");
    await this.archive.keep("photo", "product_images", id, "products", `Photo of ${x.name}`, x.code);
    await this.db.q("DELETE FROM product_images WHERE id = $1", [id]);
  }

  /** Public, signature-checked read of one image's bytes (no user, no team: the policy allows exactly this id). */
  readImage(id: string, size: "large" | "thumb"): Promise<Buffer | null> {
    return this.db.scoped({ "app.image_id": id }, async () => (await this.db.one<{ b: Buffer }>(`SELECT ${size} AS b FROM product_images WHERE id = $1`, [id]))?.b
      ?? (await this.db.one<{ b: Buffer }>(`SELECT ${size} AS b FROM bundle_images WHERE id = $1`, [id]))?.b ?? null);
  }

  async labels(ids: string[], pricelistId?: string) {
    if (!ids.length) return [];
    return this.db.q(
      `SELECT v.id AS "variantId", v.sku, v.ean13, p.design_no AS "designNo", p.name, s.name AS size, c.name AS colour,
              coalesce(NULLIF(pli.price, 0), NULLIF(v.mrp, 0), NULLIF(p.mrp, 0), p.price_wholesale)::float AS price, coalesce(pl.price_code, '') AS "priceCode"
       FROM product_variants v JOIN products p ON p.team_id = v.team_id AND p.id = v.product_id
       JOIN sizes s ON s.team_id = v.team_id AND s.id = v.size_id LEFT JOIN colours c ON c.team_id = v.team_id AND c.id = v.colour_id
       LEFT JOIN pricelists pl ON pl.id = $2::uuid LEFT JOIN pricelist_items pli ON pli.pricelist_id = pl.id AND pli.product_id = p.id
       WHERE v.id = ANY($1::uuid[]) ORDER BY p.design_no, s.sort, c.sort`, [ids, pricelistId ?? null]);
  }

  /**
   * Import up to 500 rows per call (the browser sends bigger files in chunks). Names are matched to the team's own
   * categories, sizes, colours, taxes and units. A bad row is reported with its row number and the rest still go in.
   * Existing design numbers are updated and get any missing variants. Everything is done with a handful of bulk statements.
   */
  async importRows(teamId: string, rawRows: unknown[], offset = 0): Promise<ImportResult> {
    if (rawRows.length > 500) throw new PayloadTooLargeException("At most 500 rows per request");
    const load = () => Promise.all(["categories", "sizes", "colours", "tax_rates", "units"].map((t) => this.db.q<{ id: string; name: string }>(`SELECT id, name FROM ${t} WHERE NOT archived`)));
    const names = (v: string | undefined) => (v ? v.split(/[,;|]/).map((x) => x.trim()).filter(Boolean) : []);
    // A file names its own categories, sizes, colours and units. Whatever the shop has not set up yet is added, instead of skipping every row.
    const madeMasters = await this.addMissingMasters(rawRows, await load(), names);
    const [cats, sizes, colours, taxes, units] = await load();
    const by = (l: { id: string; name: string }[]) => new Map(l.map((x) => [masterKey(x.name), x]));
    const M = { cat: by(cats!), size: by(sizes!), col: by(colours!), tax: by(taxes!), unit: by(units!) };
    const errors: ImportResult["errors"] = [];
    const seen = new Set<string>();
    const good: { row: number; d: z.infer<typeof ImportRowSchema>; categoryId: string | null; taxId: string | null; unitId: string | null; sizes: { id: string; name: string }[]; colours: { id: string; name: string }[] }[] = [];
    rawRows.forEach((raw, i) => {
      const row = offset + i + 1;
      const p = ImportRowSchema.safeParse(raw);
      if (!p.success) return void errors.push({ row, message: p.error.issues.map((x) => { const f = String(x.path[0] ?? ""); const nice: Record<string, string> = { mrp: "Retail rate", wholesale: "Wholesale rate", cost: "Cost", lowest: "Lowest rate", designNo: "Design code", name: "Name" }; return /number|NaN|Invalid input/i.test(x.message) && nice[f] ? `${nice[f]} must be a number` : `${nice[f] ?? f}: ${x.message}`; }).join("; ") });
      const d = p.data, key = d.designNo.toLowerCase();
      if (seen.has(key)) return void errors.push({ row, message: `Design ${d.designNo} appears twice in this upload` });
      const problems: string[] = [];
      const pick = <T,>(m: Map<string, T>, v: string | undefined, what: string): T | null | undefined => { if (!v) return null; const f = m.get(masterKey(v)); if (!f) problems.push(`Unknown ${what} "${v}"`); return f; };
      const list = (m: Map<string, { id: string; name: string }>, v: string | undefined, what: string) => names(v).map((n) => pick(m, n, what));
      const cat = pick(M.cat, d.category, "category"), tax = pick(M.tax, d.tax, "tax rate"), unit = pick(M.unit, d.unit, "unit");
      // No size column or an empty cell means a fabric sold as it is: it gets the "Free size" size.
      const sz = list(M.size, d.sizes || "Free size", "size"), co = list(M.col, d.colours, "colour");
      // One message per row, listing everything wrong with it.
      if (problems.length) return void errors.push({ row, message: problems.join("; ") });
      if (cat === undefined || tax === undefined || unit === undefined || sz.includes(undefined) || co.includes(undefined)) return;
      seen.add(key);
      good.push({ row, d, categoryId: cat?.id ?? null, taxId: tax?.id ?? null, unitId: unit?.id ?? null, sizes: sz as { id: string; name: string }[], colours: co as { id: string; name: string }[] });
    });
    if (!good.length) return { created: 0, updated: 0, variants: 0, errors, madeMasters };
    const prods = await this.db.q<{ id: string; design_no: string; inserted: boolean }>(
      `INSERT INTO products (team_id, design_no, name, category_id, hsn, tax_rate_id, unit_id, mrp, cost, price_wholesale, price_lowest)
       SELECT $1, * FROM unnest($2::text[], $3::text[], $4::uuid[], $5::text[], $6::uuid[], $7::uuid[], $8::numeric[], $9::numeric[], $10::numeric[], $11::numeric[])
       ON CONFLICT (team_id, lower(design_no)) WHERE NOT archived DO UPDATE SET name = EXCLUDED.name, category_id = EXCLUDED.category_id, hsn = EXCLUDED.hsn, tax_rate_id = EXCLUDED.tax_rate_id, unit_id = EXCLUDED.unit_id, mrp = EXCLUDED.mrp, cost = EXCLUDED.cost, price_wholesale = EXCLUDED.price_wholesale, price_lowest = EXCLUDED.price_lowest, updated_at = now()
       RETURNING id, design_no, (xmax = 0) AS inserted`,
      [teamId, good.map((g) => g.d.designNo), good.map((g) => g.d.name), good.map((g) => g.categoryId), good.map((g) => g.d.hsn ?? ""), good.map((g) => g.taxId), good.map((g) => g.unitId), good.map((g) => g.d.mrp ?? 0), good.map((g) => g.d.cost ?? 0), good.map((g) => g.d.wholesale ?? 0), good.map((g) => g.d.lowest ?? 0)]);
    const idOf = new Map(prods.map((p) => [p.design_no.toLowerCase(), p.id]));
    const combos = good.flatMap((g) => g.sizes.flatMap((s) => (g.colours.length ? g.colours : [null]).map((c) => ({ pid: idOf.get(g.d.designNo.toLowerCase())!, sid: s.id, cid: c?.id ?? null, sku: [slug(g.d.designNo), slug(s.name), c ? slug(c.name) : ""].filter(Boolean).join("-") }))));
    // Only combinations that do not exist yet get a variant (and an EAN), so re-importing the same file changes nothing.
    const have = await this.db.q<{ product_id: string; size_id: string; colour_id: string | null }>("SELECT product_id, size_id, colour_id FROM product_variants WHERE product_id = ANY($1::uuid[])", [[...idOf.values()]]);
    const haveKey = new Set(have.map((h) => `${h.product_id}|${h.size_id}|${h.colour_id ?? ""}`));
    const fresh = combos.filter((c) => !haveKey.has(`${c.pid}|${c.sid}|${c.cid ?? ""}`));
    let variants = 0;
    if (fresh.length) {
      const eans = await this.reserveEans(teamId, fresh.length);
      try {
        variants = (await this.db.q("INSERT INTO product_variants (team_id, product_id, size_id, colour_id, sku, ean13) SELECT $1, * FROM unnest($2::uuid[], $3::uuid[], $4::uuid[], $5::text[], $6::text[]) RETURNING id",
          [teamId, fresh.map((c) => c.pid), fresh.map((c) => c.sid), fresh.map((c) => c.cid), await this.freeSkus(fresh.map((c) => c.sku)), eans])).length;
      } catch (e) { this.fail(e); }
    }
    return { created: prods.filter((p) => p.inserted).length, updated: prods.filter((p) => !p.inserted).length, variants, errors, madeMasters };
  }

  /** Adds the categories, sizes, colours, units and tax rates a file mentions that do not exist (any letter case) yet. Returns what was added, in words. */
  private async addMissingMasters(rawRows: unknown[], have: { id: string; name: string }[][], names: (v: string | undefined) => string[]): Promise<string[]> {
    const [cats, sizes, colours, taxes, units] = have;
    const known = (l: { name: string }[] | undefined) => new Set((l ?? []).map((x) => masterKey(x.name)));
    const want = { cat: new Map<string, string>(), size: new Map<string, string>(), col: new Map<string, string>(), unit: new Map<string, string>(), tax: new Map<string, string>() };
    const add = (m: Map<string, string>, have: Set<string>, v: string) => { if (v && !have.has(masterKey(v)) && !m.has(masterKey(v))) m.set(masterKey(v), v); };
    const hc = known(cats), hs = known(sizes), hco = known(colours), hu = known(units), ht = known(taxes);
    for (const raw of rawRows) {
      const p = ImportRowSchema.safeParse(raw);
      if (!p.success) continue;
      const d = p.data;
      if (d.category) add(want.cat, hc, d.category);
      for (const s of names(d.sizes || "Free size")) add(want.size, hs, s);
      for (const c of names(d.colours)) add(want.col, hco, c);
      if (d.unit) add(want.unit, hu, d.unit);
      if (d.tax && /\d/.test(d.tax)) add(want.tax, ht, d.tax); // a tax name without a number cannot become a rate: that row is reported
    }
    const made: string[] = [];
    const ins = async (what: string, table: string, cols: string, m: Map<string, string>, extra: (v: string) => unknown[]) => {
      if (!m.size) return;
      for (const v of m.values()) await this.db.q(`INSERT INTO ${table} (team_id, name, ${cols}) VALUES (app_tid(), $1, ${extra(v).map((_, i) => `$${i + 2}`).join(", ")}) ON CONFLICT DO NOTHING`, [v, ...extra(v)]);
      made.push(`${m.size} ${what}`);
    };
    await ins("categories", "categories", "sort", want.cat, () => [0]);
    await ins("sizes", "sizes", "sort", want.size, () => [0]);
    await ins("colours", "colours", "sort", want.col, () => [0]);
    await ins("units", "units", "code", want.unit, (v) => [v.toLowerCase().slice(0, 4)]);
    await ins("tax rates", "tax_rates", "rate", want.tax, (v) => [Math.min(100, Number(/\d+(\.\d+)?/.exec(v)?.[0] ?? 0))]);
    return made;
  }

  /**
   * "Add color" / "Add width": new colours get every current width, new widths get every current colour, and a colour added
   * together with a width gets the full cross. Combinations that already exist are skipped, so repeating a call is harmless.
   */
  async addToMatrix(teamId: string, productId: string, b: { colourIds: string[]; sizeIds: string[]; colourCode?: string }): Promise<ProductDetail> {
    const p = await this.db.one<{ design_no: string }>("SELECT design_no FROM products WHERE id = $1", [productId]);
    if (!p) throw new NotFoundException("Product not found");
    const cur = await this.db.q<{ size_id: string; colour_id: string | null }>("SELECT size_id, colour_id FROM product_variants WHERE product_id = $1 AND NOT archived", [productId]);
    const sizeIds = [...new Set(b.sizeIds)], colourIds = [...new Set(b.colourIds)];
    const allSizes = [...new Set([...cur.map((v) => v.size_id), ...sizeIds])];
    const allColours = [...new Set([...cur.map((v) => v.colour_id).filter((x): x is string => !!x), ...colourIds])];
    const have = new Set(cur.map((v) => `${v.size_id}|${v.colour_id ?? ""}`));
    const want = new Map<string, { sid: string; cid: string | null }>();
    const put = (sid: string, cid: string | null) => { if (!have.has(`${sid}|${cid ?? ""}`)) want.set(`${sid}|${cid ?? ""}`, { sid, cid }); };
    for (const c of colourIds) for (const s of allSizes) put(s, c);
    for (const s of sizeIds) for (const c of allColours.length ? allColours : [null]) put(s, c);
    if (!want.size) return this.get(productId);
    const sizes = await this.db.q<{ id: string; name: string }>("SELECT id, name FROM sizes WHERE id = ANY($1::uuid[])", [allSizes]);
    const colours = allColours.length ? await this.db.q<{ id: string; name: string }>("SELECT id, name FROM colours WHERE id = ANY($1::uuid[])", [allColours]) : [];
    if (sizes.length !== allSizes.length || colours.length !== allColours.length) throw new BadRequestException("Unknown size or colour");
    const sn = new Map(sizes.map((x) => [x.id, x.name])), cn = new Map(colours.map((x) => [x.id, x.name]));
    const back = await this.revive(productId, [...want.values()]);
    const combos = [...want].filter(([k]) => !back.has(k)).map(([, x]) => x);
    if (!combos.length) return this.get(productId);
    const eans = await this.reserveEans(teamId, combos.length);
    const code = b.colourCode && colourIds.length === 1 ? slug(b.colourCode) : "";
    try {
      await this.db.q(
        `INSERT INTO product_variants (team_id, product_id, size_id, colour_id, sku, ean13) SELECT $1, $2, * FROM unnest($3::uuid[], $4::uuid[], $5::text[], $6::text[])`,
        [teamId, productId, combos.map((x) => x.sid), combos.map((x) => x.cid), await this.freeSkus(combos.map((x) => [slug(p.design_no), slug(sn.get(x.sid)!), x.cid ? code || slug(cn.get(x.cid)!) : ""].filter(Boolean).join("-"))), eans]);
    } catch (e) { this.fail(e); }
    return this.get(productId);
  }

  /** The price each active price list gives this product (null when the list has no price for it). */
  productPricelists(productId: string) {
    return this.db.q(`SELECT l.id, l.name, l.price_code AS "priceCode", i.price::float AS price FROM pricelists l LEFT JOIN pricelist_items i ON i.team_id = l.team_id AND i.pricelist_id = l.id AND i.product_id = $1 WHERE NOT l.archived ORDER BY lower(l.name)`, [productId]);
  }

  // ---- categories (with product counts and defaults) ----
  categories(): Promise<CategoryRow[]> {
    return this.db.q<CategoryRow>(
      `SELECT c.id, c.name, c.parent_id AS "parentId", c.default_tax_rate_id AS "defaultTaxRateId", c.default_hsn AS "defaultHsn", c.show_online AS "showOnline", c.archived,
              (SELECT count(*)::int FROM products p WHERE p.team_id = c.team_id AND NOT p.archived AND (p.category_id = c.id OR p.category_id IN (SELECT id FROM categories k WHERE k.parent_id = c.id))) AS products
       FROM categories c WHERE NOT c.archived ORDER BY c.sort, lower(c.name)`);
  }

  async createCategory(teamId: string, b: { name: string; parentId?: string | null; defaultTaxRateId?: string | null; defaultHsn?: string; showOnline?: boolean }): Promise<CategoryRow> {
    try {
      const r = await this.db.one<{ id: string }>(
        "INSERT INTO categories (team_id, name, parent_id, default_tax_rate_id, default_hsn, show_online, sort) VALUES ($1,$2,$3,$4,$5,$6, (SELECT coalesce(max(sort), 0) + 1 FROM categories)) RETURNING id",
        [teamId, b.name, b.parentId ?? null, b.defaultTaxRateId ?? null, b.defaultHsn ?? "", b.showOnline ?? true]);
      return (await this.categories()).find((c) => c.id === r!.id)!;
    } catch (e) { this.fail(e); }
  }

  async updateCategory(id: string, b: { name?: string; parentId?: string | null; defaultTaxRateId?: string | null; defaultHsn?: string; showOnline?: boolean; archived?: boolean }): Promise<CategoryRow> {
    if (b.parentId === id) throw new BadRequestException("A category cannot be inside itself");
    const map: Record<string, string> = { name: "name", parentId: "parent_id", defaultTaxRateId: "default_tax_rate_id", defaultHsn: "default_hsn", showOnline: "show_online", archived: "archived" };
    const f = Object.keys(b).filter((k) => k in map && (b as Row)[k] !== undefined);
    if (!f.length) throw new BadRequestException("Nothing to change");
    try {
      if (!(await this.db.one(`UPDATE categories SET ${f.map((k, i) => `${map[k]} = $${i + 2}`).join(", ")} WHERE id = $1 RETURNING id`, [id, ...f.map((k) => (b as Row)[k])]))) throw new NotFoundException("Category not found");
    } catch (e) { if (e instanceof NotFoundException) throw e; this.fail(e); }
    return (await this.categories()).find((c) => c.id === id) ?? ({ id, archived: true } as CategoryRow);
  }

  // ---- option groups: the choices behind extra-detail fields such as Weave and Weight (GSM) ----
  async optionGroups(teamId: string): Promise<OptionGroup[]> {
    // A new team starts with the two textile groups from the design. They are archived, never deleted, so this only runs once.
    if (!(await this.db.one("SELECT 1 FROM option_groups LIMIT 1"))) {
      const seed: [string, string, string[]][] = [["Weave", "Optional extra detail", ["Plain", "Twill", "Dobby", "Satin", "Slub"]], ["Weight (GSM)", "Optional extra detail", ["80", "100", "120", "150", "200"]]];
      for (const [i, [name, hint, vals]] of seed.entries()) {
        const g = await this.db.one<{ id: string }>("INSERT INTO option_groups (team_id, name, hint, sort) VALUES ($1,$2,$3,$4) ON CONFLICT DO NOTHING RETURNING id", [teamId, name, hint, i]);
        if (g) for (const [j, v] of vals.entries()) await this.db.q("INSERT INTO option_values (team_id, group_id, name, sort) VALUES ($1,$2,$3,$4) ON CONFLICT DO NOTHING", [teamId, g.id, v, j]);
      }
    }
    const groups = await this.db.q<{ id: string; name: string; hint: string }>("SELECT id, name, hint FROM option_groups WHERE NOT archived ORDER BY sort, lower(name)");
    const values = await this.db.q<{ id: string; group_id: string; name: string }>("SELECT id, group_id, name FROM option_values ORDER BY sort, lower(name)");
    return groups.map((g) => ({ ...g, values: values.filter((v) => v.group_id === g.id).map((v) => ({ id: v.id, name: v.name })) }));
  }

  async createOptionGroup(teamId: string, b: { name: string; hint?: string }): Promise<OptionGroup[]> {
    try { await this.db.q("INSERT INTO option_groups (team_id, name, hint, sort) VALUES ($1,$2,$3,(SELECT coalesce(max(sort), 0) + 1 FROM option_groups))", [teamId, b.name, b.hint ?? "Optional extra detail"]); }
    catch (e) { if ((e as { code?: string }).code === "23505") throw new ConflictException("An option group with that name exists"); throw e; }
    return this.optionGroups(teamId);
  }

  async updateOptionGroup(teamId: string, id: string, b: { name?: string; hint?: string; archived?: boolean }): Promise<OptionGroup[]> {
    try { if (!(await this.db.one("UPDATE option_groups SET name = coalesce($2, name), hint = coalesce($3, hint), archived = coalesce($4, archived) WHERE id = $1 RETURNING id", [id, b.name ?? null, b.hint ?? null, b.archived ?? null]))) throw new NotFoundException("Option group not found"); }
    catch (e) { if ((e as { code?: string }).code === "23505") throw new ConflictException("An option group with that name exists"); throw e; }
    return this.optionGroups(teamId);
  }

  async addOptionValue(teamId: string, groupId: string, name: string): Promise<OptionGroup[]> {
    if (!(await this.db.one("SELECT 1 FROM option_groups WHERE id = $1", [groupId]))) throw new NotFoundException("Option group not found");
    try { await this.db.q("INSERT INTO option_values (team_id, group_id, name, sort) VALUES ($1,$2,$3,(SELECT coalesce(max(sort), 0) + 1 FROM option_values WHERE group_id = $2))", [teamId, groupId, name]); }
    catch (e) { if ((e as { code?: string }).code === "23505") throw new ConflictException("That option already exists"); throw e; }
    return this.optionGroups(teamId);
  }

  async removeOptionValue(teamId: string, id: string): Promise<OptionGroup[]> {
    const x = await this.db.one<{ name: string; grp: string }>("SELECT v.name, g.name AS grp FROM option_values v JOIN option_groups g ON g.id = v.group_id WHERE v.id = $1", [id]);
    if (!x) throw new NotFoundException("Option not found");
    await this.archive.keep("option_value", "option_values", id, "products", x.name, x.grp);
    await this.db.q("DELETE FROM option_values WHERE id = $1", [id]);
    return this.optionGroups(teamId);
  }
}
