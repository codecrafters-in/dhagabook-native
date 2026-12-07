import { BadRequestException, Injectable } from "@nestjs/common";
import type { BomRow, JobWorkRow, PlanRow } from "@dhagabook/shared";
import { Db } from "../db/db.service";
import { insertRow, nextNumber, updateRow } from "../common/rows";

const jwStatus = (sent: number, rec: number): JobWorkRow["status"] => (rec <= 0 ? "with_party" : rec >= sent ? "received" : "part");

@Injectable()
export class ProductionService {
  constructor(private readonly db: Db) {}

  async jobWorks(): Promise<JobWorkRow[]> {
    const r = await this.db.q<Omit<JobWorkRow, "status">>(`SELECT j.id, j.number, j.party_id AS "partyId", p.name AS party, j.work_type AS "workType", j.sent_m::float8 AS "sentM", j.received_m::float8 AS "receivedM", to_char(j.due_date, 'YYYY-MM-DD') AS "dueDate", j.note
      FROM job_works j JOIN parties p ON p.id = j.party_id ORDER BY j.created_at DESC, j.id DESC LIMIT 500`);
    return r.map((x) => ({ ...x, status: jwStatus(x.sentM, x.receivedM) }));
  }
  private async party(id: string) { if (!(await this.db.one("SELECT 1 FROM parties WHERE id = $1 AND NOT archived", [id]))) throw new BadRequestException("Unknown or archived party"); }
  async createJobWork(teamId: string, userId: string, b: Record<string, unknown> & { partyId: string; sentM: number; receivedM: number }) {
    await this.party(b.partyId);
    if (b.receivedM > b.sentM * 1.2) throw new BadRequestException("Received is more than sent");
    return insertRow(this.db, "job_works", teamId, { ...b, number: await nextNumber(this.db, "job_works", "JW", teamId), createdBy: userId });
  }
  async updateJobWork(id: string, b: Record<string, unknown> & { partyId?: string }) { if (b.partyId) await this.party(b.partyId); await updateRow(this.db, "job_works", id, b); }

  async boms(): Promise<BomRow[]> {
    const r = await this.db.q<Omit<BomRow, "cost">>(`SELECT id, name, output_qty::float8 AS "outputQty", unit, lines, note, active FROM boms ORDER BY created_at DESC, id DESC LIMIT 500`);
    return r.map((x) => ({ ...x, cost: Math.round(x.lines.reduce((s, l) => s + l.qty * l.rate, 0) * 100) / 100 }));
  }
  createBom(teamId: string, userId: string, b: object) { return insertRow(this.db, "boms", teamId, { ...b, createdBy: userId }); }
  updateBom(id: string, b: object) { return updateRow(this.db, "boms", id, b); }

  plans(): Promise<PlanRow[]> {
    return this.db.q<PlanRow>(`SELECT p.id, p.number, p.item, p.bom_id AS "bomId", coalesce(b.name, '') AS bom, p.qty::float8 AS qty, to_char(p.start_date, 'YYYY-MM-DD') AS "startDate", to_char(p.due_date, 'YYYY-MM-DD') AS "dueDate", p.status, p.note
      FROM production_plans p LEFT JOIN boms b ON b.id = p.bom_id ORDER BY p.created_at DESC, p.id DESC LIMIT 500`);
  }
  private async bom(id: string | null | undefined) { if (id && !(await this.db.one("SELECT 1 FROM boms WHERE id = $1", [id]))) throw new BadRequestException("Unknown bill of materials"); }
  async createPlan(teamId: string, userId: string, b: { bomId?: string | null }) { await this.bom(b.bomId); return insertRow(this.db, "production_plans", teamId, { ...b, number: await nextNumber(this.db, "production_plans", "PP", teamId), createdBy: userId }); }
  async updatePlan(id: string, b: { bomId?: string | null }) { await this.bom(b.bomId); await updateRow(this.db, "production_plans", id, b); }
}
