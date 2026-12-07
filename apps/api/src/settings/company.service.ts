import { Injectable } from "@nestjs/common";
import { financialYear, formatNumber, type Company, type NumberingSeries } from "@dhagabook/shared";
import { Db } from "../db/db.service";

@Injectable()
export class CompanyService {
  constructor(private readonly db: Db) {}

  async get(): Promise<Company> {
    const r = await this.db.one<Company>(
      `SELECT legal_name AS "legalName", gstin, address, city, state, pincode, phone, email, fy_start_month AS "fyStartMonth" FROM team_company`);
    return r ?? { legalName: "", gstin: "", address: "", city: "", state: "", pincode: "", phone: "", email: "", fyStartMonth: 4 };
  }

  async put(teamId: string, c: Company): Promise<Company> {
    await this.db.q(
      `INSERT INTO team_company (team_id, legal_name, gstin, address, city, state, pincode, phone, email, fy_start_month) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10)
       ON CONFLICT (team_id) DO UPDATE SET legal_name=$2, gstin=$3, address=$4, city=$5, state=$6, pincode=$7, phone=$8, email=$9, fy_start_month=$10, updated_at=now()`,
      [teamId, c.legalName, c.gstin, c.address, c.city, c.state, c.pincode, c.phone, c.email, c.fyStartMonth]);
    return this.get();
  }

  async series(now = new Date()): Promise<NumberingSeries[]> {
    const fy = financialYear(now, (await this.get()).fyStartMonth);
    const rows = await this.db.q<{ id: string; docType: string; book: "gst" | "ch"; pattern: string; resetFy: boolean; fy: string; counter: number }>(
      `SELECT id, doc_type AS "docType", book, pattern, reset_fy AS "resetFy", fy, counter FROM numbering_series ORDER BY doc_type, book`);
    return rows.map((r) => ({ id: r.id, docType: r.docType, book: r.book, pattern: r.pattern, resetFy: r.resetFy, preview: formatNumber(r.pattern, (r.resetFy && r.fy !== fy ? 0 : r.counter) + 1, fy) }));
  }

  async patchSeries(id: string, p: { pattern?: string; resetFy?: boolean }): Promise<NumberingSeries | undefined> {
    await this.db.q("UPDATE numbering_series SET pattern = coalesce($2, pattern), reset_fy = coalesce($3, reset_fy) WHERE id = $1", [id, p.pattern ?? null, p.resetFy ?? null]);
    return (await this.series()).find((s) => s.id === id);
  }

  /**
   * Takes the next number of a series. The row is locked, so two requests can never get the same number, and a counter
   * only goes up (deleting a document never frees its number). Resets when the financial year changes, if the series says so.
   */
  async next(docType: string, book: "gst" | "ch", now = new Date()): Promise<string> {
    const fy = financialYear(now, (await this.get()).fyStartMonth);
    const s = await this.db.one<{ id: string; pattern: string; reset_fy: boolean; fy: string; counter: number }>(
      "SELECT id, pattern, reset_fy, fy, counter FROM numbering_series WHERE doc_type = $1 AND book = $2 FOR UPDATE", [docType, book]);
    if (!s) throw new Error(`No numbering series for ${docType}/${book}`);
    const counter = (s.reset_fy && s.fy !== fy ? 0 : s.counter) + 1;
    await this.db.q("UPDATE numbering_series SET counter = $2, fy = $3 WHERE id = $1", [s.id, counter, fy]);
    return formatNumber(s.pattern, counter, fy);
  }
}
