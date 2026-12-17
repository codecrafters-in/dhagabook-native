import { BadRequestException, ConflictException, Injectable, NotFoundException } from "@nestjs/common";
import type { ChallanDoc, ChallanInput, ChallanRow } from "@dhagabook/shared";
import { Db } from "../db/db.service";
import { CompanyService } from "../settings/company.service";
import { istToday } from "../today";

@Injectable()
export class ChallansService {
  constructor(private readonly db: Db, private readonly company: CompanyService) {}

  /** All challans, or only the ones made from one order or invoice. */
  list(docId?: string): Promise<ChallanRow[]> {
    return this.db.q<ChallanRow>(`SELECT c.id, c.number, to_char(c.challan_date, 'YYYY-MM-DD') AS date, c.party_id AS "partyId", p.name AS "partyName", c.doc_id AS "docId", d.number AS "docNumber", c.status,
        coalesce((SELECT sum(l.qty) FROM delivery_challan_lines l WHERE l.challan_id = c.id), 0)::float8 AS qty, t.name AS "transporterName", c.lr_no AS "lrNo"
      FROM delivery_challans c JOIN parties p ON p.id = c.party_id LEFT JOIN sales_docs d ON d.id = c.doc_id LEFT JOIN parties t ON t.id = c.transporter_id
      WHERE ($1::uuid IS NULL OR c.doc_id = $1) ORDER BY c.created_at DESC LIMIT 500`, [docId ?? null]);
  }

  async get(id: string): Promise<ChallanDoc> {
    const c = await this.db.one<Omit<ChallanDoc, "lines">>(`SELECT c.id, c.number, to_char(c.challan_date, 'YYYY-MM-DD') AS date, c.party_id AS "partyId", p.name AS "partyName", c.doc_id AS "docId", d.number AS "docNumber", c.status,
        0::float8 AS qty, t.name AS "transporterName", c.lr_no AS "lrNo", c.transporter_id AS "transporterId", c.vehicle_no AS "vehicleNo", c.reason, c.note,
        concat_ws(', ', nullif(p.address, ''), nullif(p.city, '')) AS "partyAddress", CASE WHEN p.delivery_address <> '' THEN p.delivery_address ELSE '' END AS "partyDelivery", p.gstin AS "partyGstin"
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
    if (b.docId && !(await this.db.one("SELECT 1 FROM sales_docs WHERE id = $1 AND kind IN ('order','invoice') AND party_id = $2", [b.docId, b.partyId]))) throw new BadRequestException("That order or invoice is not for this party");
    const date = b.date ?? istToday();
    const number = await this.company.next("challan", "gst", date);
    const row = await this.db.one<{ id: string }>(`INSERT INTO delivery_challans (team_id, number, doc_id, party_id, challan_date, transporter_id, lr_no, vehicle_no, reason, note, created_by)
      VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11) RETURNING id`, [teamId, number, b.docId ?? null, b.partyId, date, b.transporterId ?? null, b.lrNo, b.vehicleNo, b.reason, b.note, userId]);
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
