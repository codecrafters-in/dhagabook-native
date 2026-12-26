import { BadRequestException, ConflictException, Injectable, NotFoundException } from "@nestjs/common";
import type { ChallanCover, ChallanDoc, ChallanInput, ChallanRow } from "@dhagabook/shared";
import { Db } from "../db/db.service";
import { CompanyService } from "../settings/company.service";
import { deliverySql, shipJson } from "../sales/ship-to";
import { istToday } from "../today";

const ROWS = `SELECT c.id, c.number, c.archived, to_char(c.challan_date, 'YYYY-MM-DD') AS date, c.party_id AS "partyId", p.name AS "partyName", c.doc_id AS "docId", d.number AS "docNumber", c.status,
    coalesce((SELECT sum(l.qty) FROM delivery_challan_lines l WHERE l.challan_id = c.id), 0)::float8 AS qty, t.name AS "transporterName", c.lr_no AS "lrNo"
  FROM delivery_challans c JOIN parties p ON p.id = c.party_id LEFT JOIN sales_docs d ON d.id = c.doc_id LEFT JOIN parties t ON t.id = c.transporter_id`;

@Injectable()
export class ChallansService {
  constructor(private readonly db: Db, private readonly company: CompanyService) {}

  list(): Promise<ChallanRow[]> {
    return this.db.q<ChallanRow>(`${ROWS} ORDER BY c.created_at DESC LIMIT 500`);
  }

  /**
   * An order and the invoices made from it are the same goods, and so are the two bills of a split sale: a challan made from any one of
   * them counts for the others. An invoice shows its own challans and the order's, not those of the order's other invoices.
   */
  async forDoc(docId: string): Promise<ChallanCover> {
    const d = await this.db.one<{ kind: string; pair: string | null; orderId: string | null }>(`SELECT d.kind, d.pair_id AS pair, o.id AS "orderId" FROM sales_docs d
      LEFT JOIN sales_docs o ON o.kind = 'order' AND o.id = CASE WHEN d.kind = 'order' THEN d.id ELSE d.parent_id END WHERE d.id = $1 AND d.kind IN ('order','invoice')`, [docId]);
    if (!d) throw new NotFoundException();
    const own = d.pair ? [docId, d.pair] : [docId];
    const invoices = d.orderId ? await this.db.q<{ id: string; pair: string | null }>("SELECT id, pair_id AS pair FROM sales_docs WHERE parent_id = $1 AND kind = 'invoice'", [d.orderId]) : [];
    const family = d.orderId ? [...new Set([d.orderId, ...own, ...invoices.flatMap((x) => (x.pair ? [x.id, x.pair] : [x.id]))])] : own;
    const shown = d.kind === "order" ? family : d.orderId ? [...own, d.orderId] : own;
    const rows = await this.db.q<ChallanRow>(`${ROWS} WHERE c.status = 'open' AND c.doc_id = ANY($1::uuid[]) ORDER BY c.created_at`, [shown]);
    const lines = await this.db.q<{ id: string; v: string; qty: number }>("SELECT id, variant_id AS v, qty::float8 AS qty FROM sales_lines WHERE doc_id = $1 ORDER BY sort", [docId]);
    const sentOwn = await this.sent(own), room = new Map<string, number>();
    if (d.orderId) {
      const all = await this.sent(family);
      for (const l of await this.db.q<{ v: string; qty: number }>("SELECT variant_id AS v, sum(qty)::float8 AS qty FROM sales_lines WHERE doc_id = $1 GROUP BY variant_id", [d.orderId])) room.set(l.v, Math.max(0, l.qty - (all.get(l.v) ?? 0)));
    }
    const left: Record<string, number> = {};
    for (const l of lines) {
      const used = Math.min(l.qty, sentOwn.get(l.v) ?? 0);
      if (d.kind === "invoice") sentOwn.set(l.v, (sentOwn.get(l.v) ?? 0) - used);
      const free = d.kind === "order" ? l.qty : l.qty - used, cap = room.get(l.v);
      const n = cap === undefined ? free : Math.min(free, cap);
      if (cap !== undefined) room.set(l.v, cap - n);
      left[l.id] = Math.round(n * 1000) / 1000;
    }
    return { rows, left };
  }

  /** Quantity per item on the open challans of these documents. */
  private async sent(docIds: string[]): Promise<Map<string, number>> {
    const r = await this.db.q<{ v: string; q: number }>("SELECT l.variant_id AS v, sum(l.qty)::float8 AS q FROM delivery_challan_lines l JOIN delivery_challans c ON c.id = l.challan_id WHERE c.status = 'open' AND c.doc_id = ANY($1::uuid[]) GROUP BY l.variant_id", [docIds]);
    return new Map(r.map((x) => [x.v, x.q]));
  }

  async get(id: string): Promise<ChallanDoc> {
    const c = await this.db.one<Omit<ChallanDoc, "lines">>(`SELECT c.id, c.number, c.archived, to_char(c.challan_date, 'YYYY-MM-DD') AS date, c.party_id AS "partyId", p.name AS "partyName", c.doc_id AS "docId", d.number AS "docNumber", c.status,
        0::float8 AS qty, t.name AS "transporterName", c.lr_no AS "lrNo", c.transporter_id AS "transporterId", c.vehicle_no AS "vehicleNo", c.reason, c.note,
        concat_ws(', ', nullif(p.address, ''), nullif(p.city, '')) AS "partyAddress", ${deliverySql("c.ship_to")} AS "partyDelivery", c.ship_to AS "shipTo", p.gstin AS "partyGstin"
      FROM delivery_challans c JOIN parties p ON p.id = c.party_id LEFT JOIN sales_docs d ON d.id = c.doc_id LEFT JOIN parties t ON t.id = c.transporter_id WHERE c.id = $1`, [id]);
    if (!c) throw new NotFoundException();
    const lines = await this.db.q<ChallanDoc["lines"][number]>(`SELECT l.id, l.variant_id AS "variantId", pr.design_no || ' ' || pr.name || coalesce(' · ' || co.name, '') || ' · ' || s.name AS label, coalesce(u.name, '') AS unit, l.qty::float8 AS qty, l.pieces
      FROM delivery_challan_lines l JOIN product_variants v ON v.id = l.variant_id JOIN products pr ON pr.id = v.product_id JOIN sizes s ON s.id = v.size_id LEFT JOIN colours co ON co.id = v.colour_id LEFT JOIN units u ON u.id = pr.unit_id
      WHERE l.challan_id = $1 ORDER BY l.sort, l.id`, [id]);
    return { ...c, qty: lines.reduce((a, l) => a + l.qty, 0), lines };
  }

  async create(teamId: string, userId: string, b: ChallanInput): Promise<ChallanDoc> {
    if (!(await this.db.one("SELECT 1 FROM parties WHERE id = $1 AND NOT archived", [b.partyId]))) throw new BadRequestException("Choose a party");
    if (b.transporterId && !(await this.db.one("SELECT 1 FROM parties WHERE id = $1 AND is_transporter AND NOT archived", [b.transporterId]))) throw new BadRequestException("Choose a party marked as a transporter");
    if (b.docId && !(await this.db.one("SELECT 1 FROM sales_docs WHERE id = $1 AND kind IN ('order','invoice') AND party_id = $2", [b.docId, b.partyId]))) throw new BadRequestException("That order or bill is not for this party");
    const date = b.date ?? istToday();
    const number = await this.company.next("challan", "gst", date);
    const row = await this.db.one<{ id: string }>(`INSERT INTO delivery_challans (team_id, number, doc_id, party_id, challan_date, transporter_id, lr_no, vehicle_no, reason, note, created_by, ship_to)
      VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,CASE WHEN $12::boolean THEN $13::jsonb ELSE (SELECT ship_to FROM sales_docs WHERE id = $3) END) RETURNING id`, [teamId, number, b.docId ?? null, b.partyId, date, b.transporterId ?? null, b.lrNo, b.vehicleNo, b.reason, b.note, userId, b.shipTo !== undefined, shipJson(b.shipTo)]);
    let i = 0;
    for (const l of b.lines) {
      await this.db.q("INSERT INTO delivery_challan_lines (team_id, challan_id, variant_id, qty, pieces, sort) VALUES ($1,$2,$3,$4,$5,$6)", [teamId, row!.id, l.variantId, l.qty, l.pieces, i++]);
    }
    return this.get(row!.id);
  }

  async cancel(id: string): Promise<ChallanDoc> {
    const c = await this.db.one<{ status: string }>("SELECT status FROM delivery_challans WHERE id = $1 FOR UPDATE", [id]);
    if (!c) throw new NotFoundException();
    if (c.status === "cancelled") throw new ConflictException("This challan is already cancelled");
    await this.db.q("UPDATE delivery_challans SET status = 'cancelled' WHERE id = $1", [id]);
    return this.get(id);
  }
}
