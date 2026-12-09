import { BadRequestException, Injectable } from "@nestjs/common";
import type { EInvoiceList, EInvoiceRow, EWayBillList, EWayBillRow, EWayInvoiceOption } from "@dhagabook/shared";
import { Db } from "../db/db.service";
import { insertRow, updateRow } from "../common/rows";
import { istToday } from "../today";

/** e-Invoice and e-Way bill records. No GSP provider is connected, so nothing is sent and no IRN or bill number is made up. */
@Injectable()
export class GstDocsService {
  constructor(private readonly db: Db) {}

  async einvoices(month: string): Promise<EInvoiceList> {
    const rows = await this.db.q<EInvoiceRow>(`SELECT d.id AS "docId", d.number, to_char(d.doc_date, 'YYYY-MM-DD') AS date, p.name AS party, p.gstin, d.total::float8 AS total,
        coalesce(CASE e.status WHEN 'queued' THEN 'queued' ELSE e.status END, 'pending') AS status, coalesce(e.irn, '') AS irn
      FROM sales_docs d JOIN parties p ON p.id = d.party_id LEFT JOIN einvoice_requests e ON e.doc_id = d.id
      WHERE d.book = 'gst' AND d.kind = 'invoice' AND d.status <> 'draft' AND (d.status <> 'cancelled' OR e.status = 'done') AND p.gstin <> ''
        AND d.doc_date >= ($1 || '-01')::date AND d.doc_date < (($1 || '-01')::date + interval '1 month') ORDER BY d.doc_date DESC, d.number DESC LIMIT 500`, [month]);
    const open = rows.filter((r) => r.status === "pending" || r.status === "queued");
    return { rows, pending: open.length, doneThisMonth: rows.filter((r) => r.status === "done").length, failed: rows.filter((r) => r.status === "failed").length, gspConnected: false };
  }
  /** Records the request. Without a GSP it stays queued: the invoice is valid for e-invoicing (GST book, confirmed, buyer has a GSTIN) but nothing is sent. */
  async requestEinvoices(teamId: string, userId: string, docIds: string[]) {
    const ok = await this.db.q<{ id: string }>("SELECT d.id FROM sales_docs d JOIN parties p ON p.id = d.party_id WHERE d.id = ANY($1) AND d.book = 'gst' AND d.kind = 'invoice' AND d.status = 'confirmed' AND p.gstin <> ''", [docIds]);
    if (ok.length !== new Set(docIds).size) throw new BadRequestException("Only confirmed GST invoices of customers with a GSTIN can get an e-invoice");
    for (const x of ok) await this.db.q("INSERT INTO einvoice_requests (team_id, doc_id, requested_by) VALUES ($1,$2,$3) ON CONFLICT (team_id, doc_id) DO NOTHING", [teamId, x.id, userId]);
    return { queued: ok.length, gspConnected: false };
  }

  async eways(): Promise<EWayBillList> {
    const rows = await this.db.q<EWayBillRow>(`SELECT w.id, w.bill_no AS "billNo", w.doc_id AS "docId", d.number AS invoice, p.name AS party, w.vehicle_no AS "vehicleNo", to_char(w.valid_till AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS"Z"') AS "validTill",
        w.status, coalesce(t.name, '') AS transporter, w.mode, w.distance_km AS "distanceKm", w.from_place AS "fromPlace", w.to_place AS "toPlace", d.total::float8 AS total, to_char(w.created_at, 'YYYY-MM-DD') AS "madeOn"
      FROM eway_bills w JOIN sales_docs d ON d.id = w.doc_id JOIN parties p ON p.id = d.party_id LEFT JOIN parties t ON t.id = w.transporter_id ORDER BY w.created_at DESC LIMIT 500`);
    const today = istToday(), month = today.slice(0, 7);
    return {
      rows, gspConnected: false,
      active: rows.filter((r) => r.status === "active" || r.status === "draft").length,
      endingToday: rows.filter((r) => r.status === "active" && r.validTill?.startsWith(today)).length,
      madeThisMonth: (await this.db.one<{ n: number }>("SELECT count(*)::int AS n FROM eway_bills WHERE to_char(created_at, 'YYYY-MM') = $1", [month]))!.n,
    };
  }
  invoiceOptions(): Promise<EWayInvoiceOption[]> {
    return this.db.q<EWayInvoiceOption>(`SELECT d.id, d.number, p.name AS party, d.total::float8 AS total FROM sales_docs d JOIN parties p ON p.id = d.party_id
      WHERE d.book = 'gst' AND d.kind = 'invoice' AND d.status = 'confirmed' ORDER BY d.doc_date DESC, d.number DESC LIMIT 200`);
  }
  async createEway(teamId: string, userId: string, b: { docId: string; transporterId?: string | null; vehicleNo: string; mode: string; distanceKm: number; fromPlace: string; toPlace: string }) {
    if (!(await this.db.one("SELECT 1 FROM sales_docs WHERE id = $1 AND book = 'gst' AND kind = 'invoice' AND status = 'confirmed'", [b.docId]))) throw new BadRequestException("Choose a confirmed GST invoice");
    if (b.transporterId && !(await this.db.one("SELECT 1 FROM parties WHERE id = $1 AND is_transporter AND NOT archived", [b.transporterId]))) throw new BadRequestException("Unknown transporter");
    return insertRow(this.db, "eway_bills", teamId, { ...b, vehicleNo: b.vehicleNo.toUpperCase(), createdBy: userId });
  }
  async cancelEway(id: string) { await updateRow(this.db, "eway_bills", id, { status: "cancelled" }); }
}
