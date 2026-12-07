import { BadRequestException, ConflictException, Injectable, NotFoundException } from "@nestjs/common";
import { Db } from "../db/db.service";

@Injectable()
export class PricelistsService {
  constructor(private readonly db: Db) {}

  list(includeArchived = false) {
    return this.db.q(`SELECT id, name, price_code AS "priceCode", archived, (SELECT count(*)::int FROM pricelist_items i WHERE i.pricelist_id = pricelists.id) AS "itemCount" FROM pricelists ${includeArchived ? "" : "WHERE NOT archived"} ORDER BY lower(name)`);
  }

  async create(teamId: string, b: { name: string; priceCode?: string }) {
    try { return (await this.db.one(`INSERT INTO pricelists (team_id, name, price_code) VALUES ($1, $2, $3) RETURNING id, name, price_code AS "priceCode", archived`, [teamId, b.name, b.priceCode ?? ""]))!; }
    catch (e) { if ((e as { code?: string }).code === "23505") throw new ConflictException("A price list with that name exists"); throw e; }
  }

  async update(id: string, b: { name?: string; priceCode?: string; archived?: boolean }) {
    try {
      const r = await this.db.one(`UPDATE pricelists SET name = coalesce($2, name), price_code = coalesce($3, price_code), archived = coalesce($4, archived) WHERE id = $1 RETURNING id, name, price_code AS "priceCode", archived`, [id, b.name ?? null, b.priceCode ?? null, b.archived ?? null]);
      if (!r) throw new NotFoundException("Price list not found");
      return r;
    } catch (e) { if ((e as { code?: string }).code === "23505") throw new ConflictException("A price list with that name exists"); throw e; }
  }

  async remove(id: string) {
    try { if (!(await this.db.one("DELETE FROM pricelists WHERE id = $1 RETURNING id", [id]))) throw new NotFoundException("Price list not found"); }
    catch (e) { if ((e as { code?: string }).code === "23503") throw new ConflictException("This price list is in use. Archive it instead."); throw e; }
  }

  async items(id: string) {
    if (!(await this.db.one("SELECT 1 FROM pricelists WHERE id = $1", [id]))) throw new NotFoundException("Price list not found");
    return this.db.q(`SELECT i.product_id AS "productId", p.design_no AS "designNo", p.name, i.price::float AS price FROM pricelist_items i JOIN products p ON p.team_id = i.team_id AND p.id = i.product_id WHERE i.pricelist_id = $1 ORDER BY p.design_no`, [id]);
  }

  async setItems(teamId: string, id: string, items: { productId: string; price: number }[]) {
    if (!(await this.db.one("SELECT 1 FROM pricelists WHERE id = $1", [id]))) throw new NotFoundException("Price list not found");
    if (items.length) {
      try {
        await this.db.q(`INSERT INTO pricelist_items (team_id, pricelist_id, product_id, price) SELECT $1, $2, * FROM unnest($3::uuid[], $4::numeric[]) ON CONFLICT (team_id, pricelist_id, product_id) DO UPDATE SET price = EXCLUDED.price`, [teamId, id, items.map((i) => i.productId), items.map((i) => i.price)]);
      } catch (e) { if ((e as { code?: string }).code === "23503") throw new BadRequestException("Unknown product"); throw e; }
    }
    return this.items(id);
  }
}
