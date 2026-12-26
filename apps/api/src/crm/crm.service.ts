import { BadRequestException, Injectable } from "@nestjs/common";
import type { FollowupRow, LeadRow } from "@dhagabook/shared";
import { ArchiveService } from "../archive/archive.service";
import { Db } from "../db/db.service";
import { insertRow, updateRow } from "../common/rows";

@Injectable()
export class CrmService {
  constructor(private readonly db: Db, private readonly archive: ArchiveService) {}
  leads(): Promise<LeadRow[]> {
    return this.db.q<LeadRow>(`SELECT id, name, phone, source, interest, stage, owner_name AS "ownerName", note, to_char(created_at, 'YYYY-MM-DD') AS "createdAt" FROM leads ORDER BY created_at DESC, id DESC LIMIT 500`);
  }
  createLead(teamId: string, userId: string, b: object) { return insertRow(this.db, "leads", teamId, { ...b, createdBy: userId }); }
  /** Follow-ups made for the lead stay, just no longer tied to it. */
  async deleteLead(id: string) {
    const x = await this.db.one<{ name: string; phone: string }>("SELECT name, coalesce(phone, '') AS phone FROM leads WHERE id = $1", [id]);
    await this.archive.keep("lead", "leads", id, "crm", x?.name ?? "", x?.phone ?? "");
    await this.db.q("UPDATE followups SET lead_id = NULL WHERE lead_id = $1", [id]); await this.db.q("DELETE FROM leads WHERE id = $1", [id]); }
  async deleteFollowup(id: string) {
    const x = await this.db.one<{ name: string; about: string }>("SELECT party_name AS name, coalesce(about, '') AS about FROM followups WHERE id = $1", [id]);
    await this.archive.keep("followup", "followups", id, "crm", x?.name ?? "", x?.about ?? "");
    await this.db.q("DELETE FROM followups WHERE id = $1", [id]); }
  updateLead(id: string, b: object) { return updateRow(this.db, "leads", id, b); }

  followups(): Promise<FollowupRow[]> {
    return this.db.q<FollowupRow>(`SELECT id, party_name AS "partyName", party_id AS "partyId", lead_id AS "leadId", to_char(due_at AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS"Z"') AS "dueAt", about, owner_name AS "ownerName", kind, done FROM followups ORDER BY due_at, id LIMIT 1000`);
  }
  private async lead(id: string | null | undefined) { if (id && !(await this.db.one("SELECT 1 FROM leads WHERE id = $1", [id]))) throw new BadRequestException("Unknown lead"); }
  async createFollowup(teamId: string, userId: string, b: { leadId?: string | null }) { await this.lead(b.leadId); return insertRow(this.db, "followups", teamId, { ...b, createdBy: userId }); }
  async updateFollowup(id: string, b: { leadId?: string | null }) { await this.lead(b.leadId); await updateRow(this.db, "followups", id, b); }
}
