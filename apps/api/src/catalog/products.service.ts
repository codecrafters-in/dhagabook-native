import { BadRequestException, ConflictException, Inject, Injectable, NotFoundException, PayloadTooLargeException } from "@nestjs/common";
import { ImportRowSchema, makeEan13, type ImageInfo, type ImportResult, type ProductDetail, type ProductListItem, type ProductPage, type VariantInfo } from "@dhagabook/shared";
import { z } from "zod";
import { CONFIG, type AppConfig } from "../config";
import { Db } from "../db/db.service";
import { processImage, signImage } from "./images";

type Row = Record<string, unknown>;
const slug = (s: string) => s.toUpperCase().replace(/[^A-Z0-9]+/g, "");
const like = (q: string) => `%${q.replace(/[\\%_]/g, (c) => `\\${c}`)}%`;
const MAX_IMAGES = 8;

@Injectable()
export class ProductsService {
  constructor(private readonly db: Db, @Inject(CONFIG) private readonly cfg: AppConfig) {}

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

  async list(f: { q?: string; categoryId?: string; colourId?: string; sizeId?: string; archived?: string; cursor?: string; limit: number }): Promise<ProductPage> {
    const where: string[] = [f.archived === "1" ? "TRUE" : "NOT p.archived"];
    const args: unknown[] = [];
    const arg = (v: unknown) => { args.push(v); return `$${args.length}`; };
    if (f.q) { const n = arg(like(f.q)); where.push(`(p.design_no ILIKE ${n} OR p.name ILIKE ${n})`); }
    if (f.categoryId) where.push(`p.category_id = ${arg(f.categoryId)}`);
    if (f.colourId) where.push(`EXISTS (SELECT 1 FROM product_variants v WHERE v.team_id = p.team_id AND v.product_id = p.id AND v.colour_id = ${arg(f.colourId)})`);
    if (f.sizeId) where.push(`EXISTS (SELECT 1 FROM product_variants v WHERE v.team_id = p.team_id AND v.product_id = p.id AND v.size_id = ${arg(f.sizeId)})`);
    if (f.cursor) {
      let c: { t: string; id: string };
      try { c = z.object({ t: z.string(), id: z.string().uuid() }).parse(JSON.parse(Buffer.from(f.cursor, "base64url").toString())); } catch { throw new BadRequestException("Bad cursor"); }
      where.push(`(p.created_at, p.id) < (${arg(c.t)}::timestamptz, ${arg(c.id)}::uuid)`);
    }
    // One query for the whole page: variant count and the first photo come along as a subquery and a lateral join.
    const rows = await this.db.q<{ id: string; designNo: string; name: string; categoryId: string | null; mrp: string; archived: boolean; variantCount: number; imageId: string | null; lqip: string | null; createdAt: string }>(
      `SELECT p.id, p.design_no AS "designNo", p.name, p.category_id AS "categoryId", p.mrp, p.archived,
              (SELECT count(*)::int FROM product_variants v WHERE v.team_id = p.team_id AND v.product_id = p.id AND NOT v.archived) AS "variantCount",
              i.id AS "imageId", i.lqip, to_char(p.created_at AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.US"Z"') AS "createdAt"
       FROM products p
       LEFT JOIN LATERAL (SELECT id, lqip FROM product_images i WHERE i.team_id = p.team_id AND i.product_id = p.id ORDER BY position, created_at LIMIT 1) i ON TRUE
       WHERE ${where.join(" AND ")} ORDER BY p.created_at DESC, p.id DESC LIMIT ${f.limit + 1}`, args);
    const page = rows.slice(0, f.limit);
    const last = page[page.length - 1];
    const items: ProductListItem[] = page.map((r) => ({
      id: r.id, designNo: r.designNo, name: r.name, categoryId: r.categoryId, mrp: Number(r.mrp), archived: r.archived, variantCount: r.variantCount,
      imageId: r.imageId, imageUrl: r.imageId ? this.url(r.imageId, "large") : null, thumbUrl: r.imageId ? this.url(r.imageId, "thumb") : null, lqip: r.lqip,
    }));
    return { items, nextCursor: rows.length > f.limit && last ? Buffer.from(JSON.stringify({ t: last.createdAt, id: last.id })).toString("base64url") : null };
  }

  async get(id: string): Promise<ProductDetail> {
    const p = await this.db.one<Row>(
      `SELECT id, design_no AS "designNo", name, description, category_id AS "categoryId", tax_rate_id AS "taxRateId", unit_id AS "unitId", hsn, mrp, cost, archived FROM products WHERE id = $1`, [id]);
    if (!p) throw new NotFoundException("Product not found");
    const variants = await this.db.q<VariantInfo & { mrp: string | null }>(
      `SELECT v.id, v.sku, v.ean13, v.size_id AS "sizeId", s.name AS size, v.colour_id AS "colourId", c.name AS colour, v.mrp, v.archived
       FROM product_variants v JOIN sizes s ON s.team_id = v.team_id AND s.id = v.size_id LEFT JOIN colours c ON c.team_id = v.team_id AND c.id = v.colour_id
       WHERE v.product_id = $1 ORDER BY s.sort, c.sort NULLS FIRST, v.sku`, [id]);
    const images = await this.db.q<{ id: string; lqip: string; width: number; height: number }>("SELECT id, lqip, width, height FROM product_images WHERE product_id = $1 ORDER BY position, created_at", [id]);
    return {
      ...(p as unknown as ProductDetail), mrp: Number(p.mrp), cost: Number(p.cost),
      variants: variants.map((v) => ({ ...v, mrp: v.mrp === null ? null : Number(v.mrp) })),
      images: images.map<ImageInfo>((i) => ({ id: i.id, url: this.url(i.id, "large"), thumbUrl: this.url(i.id, "thumb"), lqip: i.lqip, width: i.width, height: i.height })),
    };
  }

  async create(teamId: string, b: { designNo: string; name: string; description?: string; categoryId?: string | null; taxRateId?: string | null; unitId?: string | null; hsn?: string; mrp?: number; cost?: number; sizeIds: string[]; colourIds: string[] }): Promise<ProductDetail> {
    const sizeIds = [...new Set(b.sizeIds)], colourIds = [...new Set(b.colourIds)];
    const sizes = await this.db.q<{ id: string; name: string }>("SELECT id, name FROM sizes WHERE id = ANY($1::uuid[])", [sizeIds]);
    const colours = colourIds.length ? await this.db.q<{ id: string; name: string }>("SELECT id, name FROM colours WHERE id = ANY($1::uuid[])", [colourIds]) : [];
    if (sizes.length !== sizeIds.length || colours.length !== colourIds.length) throw new BadRequestException("Unknown size or colour");
    let id: string;
    try {
      id = (await this.db.one<{ id: string }>(
        `INSERT INTO products (team_id, design_no, name, description, category_id, tax_rate_id, unit_id, hsn, mrp, cost) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10) RETURNING id`,
        [teamId, b.designNo, b.name, b.description ?? "", b.categoryId ?? null, b.taxRateId ?? null, b.unitId ?? null, b.hsn ?? "", b.mrp ?? 0, b.cost ?? 0]))!.id;
      const combos = sizes.flatMap((s) => (colours.length ? colours : [null]).map((c) => ({ s, c })));
      const eans = await this.reserveEans(teamId, combos.length);
      await this.db.q(
        `INSERT INTO product_variants (team_id, product_id, size_id, colour_id, sku, ean13) SELECT $1, $2, * FROM unnest($3::uuid[], $4::uuid[], $5::text[], $6::text[])`,
        [teamId, id, combos.map((x) => x.s.id), combos.map((x) => x.c?.id ?? null), combos.map((x) => [slug(b.designNo), slug(x.s.name), x.c ? slug(x.c.name) : ""].filter(Boolean).join("-")), eans]);
    } catch (e) { this.fail(e); }
    return this.get(id);
  }

  async update(id: string, b: Row): Promise<ProductDetail> {
    const map: Record<string, string> = { designNo: "design_no", name: "name", description: "description", categoryId: "category_id", taxRateId: "tax_rate_id", unitId: "unit_id", hsn: "hsn", mrp: "mrp", cost: "cost", archived: "archived" };
    const f = Object.keys(b).filter((k) => k in map && b[k] !== undefined);
    if (!f.length) throw new BadRequestException("Nothing to change");
    try {
      const r = await this.db.one(`UPDATE products SET ${f.map((k, i) => `${map[k]} = $${i + 2}`).join(", ")}, updated_at = now() WHERE id = $1 RETURNING id`, [id, ...f.map((k) => b[k])]);
      if (!r) throw new NotFoundException("Product not found");
    } catch (e) { if (e instanceof NotFoundException) throw e; this.fail(e); }
    return this.get(id);
  }

  async remove(id: string): Promise<void> {
    try { if (!(await this.db.one("DELETE FROM products WHERE id = $1 RETURNING id", [id]))) throw new NotFoundException("Product not found"); }
    catch (e) { if ((e as { code?: string }).code === "23503") throw new ConflictException("This product is used by documents. Archive it instead."); throw e; }
  }

  async addVariant(teamId: string, productId: string, b: { sizeId: string; colourId?: string | null; sku?: string; mrp?: number | null }): Promise<ProductDetail> {
    const p = await this.db.one<{ design_no: string }>("SELECT design_no FROM products WHERE id = $1", [productId]);
    if (!p) throw new NotFoundException("Product not found");
    const s = await this.db.one<{ name: string }>("SELECT name FROM sizes WHERE id = $1", [b.sizeId]);
    const c = b.colourId ? await this.db.one<{ name: string }>("SELECT name FROM colours WHERE id = $1", [b.colourId]) : null;
    if (!s || (b.colourId && !c)) throw new BadRequestException("Unknown size or colour");
    const [ean] = await this.reserveEans(teamId, 1);
    try {
      await this.db.q("INSERT INTO product_variants (team_id, product_id, size_id, colour_id, sku, ean13, mrp) VALUES ($1,$2,$3,$4,$5,$6,$7)",
        [teamId, productId, b.sizeId, b.colourId ?? null, b.sku ?? [slug(p.design_no), slug(s.name), c ? slug(c.name) : ""].filter(Boolean).join("-"), ean, b.mrp ?? null]);
    } catch (e) { this.fail(e); }
    return this.get(productId);
  }

  async updateVariant(id: string, b: { sku?: string; mrp?: number | null; archived?: boolean }): Promise<void> {
    const f = (["sku", "mrp", "archived"] as const).filter((k) => b[k] !== undefined);
    if (!f.length) throw new BadRequestException("Nothing to change");
    try { if (!(await this.db.one(`UPDATE product_variants SET ${f.map((k, i) => `${k} = $${i + 2}`).join(", ")} WHERE id = $1 RETURNING id`, [id, ...f.map((k) => b[k])]))) throw new NotFoundException("Variant not found"); }
    catch (e) { if (e instanceof NotFoundException) throw e; this.fail(e); }
  }

  async removeVariant(id: string): Promise<void> {
    try { if (!(await this.db.one("DELETE FROM product_variants WHERE id = $1 RETURNING id", [id]))) throw new NotFoundException("Variant not found"); }
    catch (e) { if ((e as { code?: string }).code === "23503") throw new ConflictException("This variant is used by documents. Archive it instead."); throw e; }
  }

  async addImage(teamId: string, productId: string, raw: Buffer): Promise<ImageInfo> {
    if (!Buffer.isBuffer(raw) || raw.length === 0) throw new BadRequestException("Send the image as the request body");
    if (!(await this.db.one("SELECT 1 FROM products WHERE id = $1", [productId]))) throw new NotFoundException("Product not found");
    const n = (await this.db.one<{ n: number }>("SELECT count(*)::int AS n FROM product_images WHERE product_id = $1", [productId]))!.n;
    if (n >= MAX_IMAGES) throw new PayloadTooLargeException(`At most ${MAX_IMAGES} photos per product`);
    const p = await processImage(raw);
    const r = await this.db.one<{ id: string }>("INSERT INTO product_images (team_id, product_id, position, width, height, large, thumb, lqip) VALUES ($1,$2,$3,$4,$5,$6,$7,$8) RETURNING id", [teamId, productId, n, p.width, p.height, p.large, p.thumb, p.lqip]);
    return { id: r!.id, url: this.url(r!.id, "large"), thumbUrl: this.url(r!.id, "thumb"), lqip: p.lqip, width: p.width, height: p.height };
  }

  async removeImage(id: string): Promise<void> {
    if (!(await this.db.one("DELETE FROM product_images WHERE id = $1 RETURNING id", [id]))) throw new NotFoundException("Image not found");
  }

  /** Public, signature-checked read of one image's bytes (no user, no team: the policy allows exactly this id). */
  readImage(id: string, size: "large" | "thumb"): Promise<Buffer | null> {
    return this.db.scoped({ "app.image_id": id }, async () => (await this.db.one<{ b: Buffer }>(`SELECT ${size} AS b FROM product_images WHERE id = $1`, [id]))?.b ?? null);
  }

  async labels(ids: string[], pricelistId?: string) {
    if (!ids.length) return [];
    return this.db.q(
      `SELECT v.id AS "variantId", v.sku, v.ean13, p.design_no AS "designNo", p.name, s.name AS size, c.name AS colour,
              coalesce(pli.price, v.mrp, p.mrp)::float AS price, coalesce(pl.price_code, '') AS "priceCode"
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
    const [cats, sizes, colours, taxes, units] = await Promise.all(["categories", "sizes", "colours", "tax_rates", "units"].map((t) => this.db.q<{ id: string; name: string }>(`SELECT id, name FROM ${t}`)));
    const by = (l: { id: string; name: string }[]) => new Map(l.map((x) => [x.name.toLowerCase(), x]));
    const M = { cat: by(cats!), size: by(sizes!), col: by(colours!), tax: by(taxes!), unit: by(units!) };
    const errors: ImportResult["errors"] = [];
    const seen = new Set<string>();
    const good: { row: number; d: z.infer<typeof ImportRowSchema>; categoryId: string | null; taxId: string | null; unitId: string | null; sizes: { id: string; name: string }[]; colours: { id: string; name: string }[] }[] = [];
    rawRows.forEach((raw, i) => {
      const row = offset + i + 1;
      const p = ImportRowSchema.safeParse(raw);
      if (!p.success) return void errors.push({ row, message: p.error.issues.map((x) => `${x.path.join(".")}: ${x.message}`).join("; ") });
      const d = p.data, key = d.designNo.toLowerCase();
      if (seen.has(key)) return void errors.push({ row, message: `Design ${d.designNo} appears twice in this upload` });
      const pick = <T,>(m: Map<string, T>, v: string | undefined, what: string): T | null | undefined => { if (!v) return null; const f = m.get(v.toLowerCase()); if (!f) errors.push({ row, message: `Unknown ${what} "${v}"` }); return f; };
      const list = (m: Map<string, { id: string; name: string }>, v: string | undefined, what: string) => (v ? v.split(/[,;|]/).map((x) => x.trim()).filter(Boolean) : []).map((n) => pick(m, n, what));
      const cat = pick(M.cat, d.category, "category"), tax = pick(M.tax, d.tax, "tax rate"), unit = pick(M.unit, d.unit, "unit");
      const sz = list(M.size, d.sizes, "size"), co = list(M.col, d.colours, "colour");
      if (cat === undefined || tax === undefined || unit === undefined || sz.includes(undefined) || co.includes(undefined)) return;
      if (!sz.length) return void errors.push({ row, message: "At least one size is needed" });
      seen.add(key);
      good.push({ row, d, categoryId: cat?.id ?? null, taxId: tax?.id ?? null, unitId: unit?.id ?? null, sizes: sz as { id: string; name: string }[], colours: co as { id: string; name: string }[] });
    });
    if (!good.length) return { created: 0, updated: 0, variants: 0, errors };
    const prods = await this.db.q<{ id: string; design_no: string; inserted: boolean }>(
      `INSERT INTO products (team_id, design_no, name, category_id, hsn, tax_rate_id, unit_id, mrp, cost)
       SELECT $1, * FROM unnest($2::text[], $3::text[], $4::uuid[], $5::text[], $6::uuid[], $7::uuid[], $8::numeric[], $9::numeric[])
       ON CONFLICT (team_id, lower(design_no)) DO UPDATE SET name = EXCLUDED.name, category_id = EXCLUDED.category_id, hsn = EXCLUDED.hsn, tax_rate_id = EXCLUDED.tax_rate_id, unit_id = EXCLUDED.unit_id, mrp = EXCLUDED.mrp, cost = EXCLUDED.cost, updated_at = now()
       RETURNING id, design_no, (xmax = 0) AS inserted`,
      [teamId, good.map((g) => g.d.designNo), good.map((g) => g.d.name), good.map((g) => g.categoryId), good.map((g) => g.d.hsn ?? ""), good.map((g) => g.taxId), good.map((g) => g.unitId), good.map((g) => g.d.mrp ?? 0), good.map((g) => g.d.cost ?? 0)]);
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
          [teamId, fresh.map((c) => c.pid), fresh.map((c) => c.sid), fresh.map((c) => c.cid), fresh.map((c) => c.sku), eans])).length;
      } catch (e) { this.fail(e); }
    }
    return { created: prods.filter((p) => p.inserted).length, updated: prods.filter((p) => !p.inserted).length, variants, errors };
  }
}
