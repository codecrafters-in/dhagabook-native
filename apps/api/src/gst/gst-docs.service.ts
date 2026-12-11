import { BadRequestException, Injectable, NotFoundException } from "@nestjs/common";
import { GST_STATES, type EInvoiceList, type EInvoiceRow, type EWayAddr, type EWayBillDetail, type EWayBillList, type EWayBillRow, type EWayParty, type EWayPartA } from "@dhagabook/shared";
import { Db } from "../db/db.service";
import { insertRow, updateRow } from "../common/rows";
import { ewayChecks, ewayPartA, type EwayIn } from "./eway-core";
import { istToday } from "../today";

const stateOf = (gstin: string, code: string | null, name = "") => { if (/^\d\d/.test(gstin)) return gstin.slice(0, 2); if (code && /^\d\d/.test(code)) return code.slice(0, 2); const k = Object.entries(GST_STATES).find(([, n]) => n.toLowerCase() === name.trim().toLowerCase()); return k ? k[0] : ""; };
interface W { id: string; doc_id: string; status: EWayBillRow["status"]; bill_no: string; eway_date: string | null; valid_till: string | null; doc_type: "INV" | "BIL"; sub_type: 1 | 3 | 9; ship_from: EWayAddr | null; ship_to: EWayAddr | null; transporter_id: string | null; mode: EWayBillDetail["mode"]; vehicle_type: "R" | "O"; vehicle_no: string; distance_km: number; trans_doc_no: string; trans_doc_date: string | null; cancel_reason: number | null; cancel_remarks: string;
  number: string; date: string; dstatus: string; total: number; cgst: number; sgst: number; igst: number; round_off: number; place: string | null; pid: string; pname: string; pgstin: string; pstate: string | null; paddr: string; pcity: string; ppin: string; tname: string; tgstin: string }
interface L { doc_id: string; name: string; design: string; hsn: string; unit: string; ucode: string; qty: number; taxable: number; tax_pct: number }
const PENDING = "Only a pending e-way bill can be changed.";
/** e-Invoice records (no GSP provider is connected, so nothing is sent and no IRN is made up) and e-Way bill Part A: prepared here, made on the portal by the user. */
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
      rows,
      active: rows.filter((r) => r.status === "active" || r.status === "draft").length,
      endingToday: rows.filter((r) => r.status === "active" && r.validTill?.startsWith(today)).length,
      madeThisMonth: (await this.db.one<{ n: number }>("SELECT count(*)::int AS n FROM eway_bills WHERE to_char(created_at, 'YYYY-MM') = $1", [month]))!.n,
    };
  }

  /** One e-way bill per invoice (as in Odoo): a second request returns the first. The new one is pending and prefilled from the invoice (transporter, LR no). */
  async createEway(teamId: string, userId: string, docId: string): Promise<{ id: string; existed: boolean }> {
    const d = await this.db.one<{ transporter_id: string | null; lr_no: string; pcity: string }>("SELECT d.transporter_id, d.lr_no, p.city AS pcity FROM sales_docs d JOIN parties p ON p.id = d.party_id WHERE d.id = $1 AND d.book = 'gst' AND d.kind = 'invoice' AND d.status = 'confirmed'", [docId]);
    if (!d) throw new BadRequestException("Only a confirmed GST invoice can have an e-way bill");
    const found = () => this.db.one<{ id: string }>("SELECT id FROM eway_bills WHERE doc_id = $1 ORDER BY (status <> 'cancelled') DESC, created_at DESC LIMIT 1", [docId]);
    const old = await found();
    if (old) return { id: old.id, existed: true };
    const co = await this.db.one<{ city: string }>("SELECT city FROM team_company LIMIT 1");
    try { return { id: await insertRow(this.db, "eway_bills", teamId, { docId, transporterId: d.transporter_id, transDocNo: d.lr_no ?? "", fromPlace: co?.city ?? "", toPlace: d.pcity, createdBy: userId }), existed: false }; }
    catch (e) { if ((e as { code?: string }).code === "23505") { const x = await found(); if (x) return { id: x.id, existed: true }; } throw e; }
  }
  async updateEway(id: string, b: Record<string, unknown>) {
    const cur = await this.db.one<{ status: string; mode: string }>("SELECT status, mode FROM eway_bills WHERE id = $1", [id]);
    if (!cur) throw new NotFoundException();
    if (cur.status !== "draft") throw new BadRequestException(PENDING);
    if (b.transporterId && !(await this.db.one("SELECT 1 FROM parties WHERE id = $1 AND is_transporter AND NOT archived", [b.transporterId]))) throw new BadRequestException("Unknown transporter");
    const row: Record<string, unknown> = { ...b };
    if (typeof b.vehicleNo === "string") row.vehicleNo = b.vehicleNo.toUpperCase();
    if (b.mode === "ship" && b.vehicleType === undefined) row.vehicleType = "O";   // Odoo _compute_vehicle_type: a ship needs an over-dimensional vehicle
    await updateRow(this.db, "eway_bills", id, row);
  }
  async deleteEway(id: string) {
    const r = await this.db.one<{ status: string }>("SELECT status FROM eway_bills WHERE id = $1", [id]);
    if (!r) throw new NotFoundException();
    if (r.status !== "draft") throw new BadRequestException("A generated e-way bill cannot be deleted. Cancel it instead.");
    await this.db.q("DELETE FROM eway_bills WHERE id = $1", [id]);
  }
  /** Odoo action_cancel_ewaybill: only a generated bill, with a reason. Cancelled on the portal by the user; here it is only recorded. */
  async cancelEway(id: string, b: { reason: number; remarks: string }) {
    const r = await this.db.one<{ status: string }>("SELECT status FROM eway_bills WHERE id = $1", [id]);
    if (!r) throw new NotFoundException();
    if (r.status !== "active" && r.status !== "done") throw new BadRequestException("Only a generated e-way bill can be cancelled. A pending one can be deleted.");
    await updateRow(this.db, "eway_bills", id, { status: "cancelled", cancelReason: b.reason, cancelRemarks: b.remarks });
  }
  /** Odoo action_reset_to_pending: a cancelled bill goes back to pending; number, dates and reason are cleared. */
  async resetEway(id: string) {
    const r = await this.db.one<{ status: string }>("SELECT status FROM eway_bills WHERE id = $1", [id]);
    if (!r) throw new NotFoundException();
    if (r.status !== "cancelled") throw new BadRequestException("Only a cancelled e-way bill can be reset to pending.");
    await this.db.q("UPDATE eway_bills SET status = 'draft', bill_no = '', eway_date = NULL, valid_till = NULL, cancel_reason = NULL, cancel_remarks = '' WHERE id = $1", [id]);
  }
  /** "Mark as generated": the user made the bill on the portal. Allowed only for a pending bill whose checks pass. Validity runs to the end of that day, IST. */
  async generateEway(id: string, b: { billNo: string; ewayDate: string; validTill: string }) {
    const [c] = await this.ctxs([id]);
    if (c!.w.status !== "draft") throw new BadRequestException("Only a pending e-way bill can be marked as generated.");
    this.assertChecks(c!);
    await this.db.q("UPDATE eway_bills SET bill_no = $2, eway_date = $3, valid_till = ($4 || ' 23:59:59+05:30')::timestamptz, status = 'active' WHERE id = $1", [id, b.billNo, b.ewayDate, b.validTill]);
  }

  private async ctxs(ids: string[]) {
    const ws = await this.db.q<W>(`SELECT w.id, w.doc_id, w.status, w.bill_no, to_char(w.eway_date, 'YYYY-MM-DD') AS eway_date, to_char(w.valid_till AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS"Z"') AS valid_till, w.doc_type, w.sub_type, w.ship_from, w.ship_to, w.transporter_id, w.mode, w.vehicle_type, w.vehicle_no, w.distance_km,
        w.trans_doc_no, to_char(w.trans_doc_date, 'YYYY-MM-DD') AS trans_doc_date, w.cancel_reason, w.cancel_remarks,
        d.number, to_char(d.doc_date, 'YYYY-MM-DD') AS date, d.status AS dstatus, d.total::float8 AS total, d.cgst::float8 AS cgst, d.sgst::float8 AS sgst, d.igst::float8 AS igst, d.round_off::float8 AS round_off, d.place_of_supply AS place,
        p.id AS pid, p.name AS pname, p.gstin AS pgstin, p.state_code AS pstate, p.address AS paddr, p.city AS pcity, p.pincode AS ppin, coalesce(t.name, '') AS tname, coalesce(t.gstin, '') AS tgstin
      FROM eway_bills w JOIN sales_docs d ON d.id = w.doc_id JOIN parties p ON p.id = d.party_id LEFT JOIN parties t ON t.id = w.transporter_id WHERE w.id = ANY($1)`, [ids]);
    if (ws.length !== new Set(ids).size) throw new NotFoundException();
    const co = (await this.db.one<{ legal_name: string; gstin: string; address: string; city: string; state: string; pincode: string }>("SELECT legal_name, gstin, address, city, state, pincode FROM team_company LIMIT 1")) ?? { legal_name: "", gstin: "", address: "", city: "", state: "", pincode: "" };
    const ls = await this.db.q<L>(`SELECT l.doc_id, pr.name, pr.design_no AS design, coalesce(pr.hsn, '') AS hsn, coalesce(u.name, '') AS unit, coalesce(u.code, '') AS ucode, l.qty::float8 AS qty, l.taxable::float8 AS taxable, l.tax_pct::float8 AS tax_pct
      FROM sales_lines l JOIN product_variants v ON v.id = l.variant_id JOIN products pr ON pr.id = v.product_id LEFT JOIN units u ON u.id = pr.unit_id WHERE l.doc_id = ANY($1) ORDER BY l.sort, l.id`, [ws.map((w) => w.doc_id)]);
    const billFrom: EWayParty = { name: co.legal_name, gstin: co.gstin, address: co.address, place: co.city, pincode: co.pincode.trim(), state: stateOf(co.gstin, null, co.state) };
    return ids.map((id) => {
      const w = ws.find((x) => x.id === id)!;
      const billTo: EWayParty = { name: w.pname, gstin: w.pgstin, address: w.paddr, place: w.pcity, pincode: w.ppin.trim(), state: stateOf(w.pgstin, w.pstate) || stateOf("", w.place) };
      const pick = (a: EWayAddr | null, p: EWayParty): EWayAddr => a ?? { address: p.address, place: p.place, pincode: p.pincode, state: p.state };
      const input: EwayIn = {
        userGstin: co.gstin, billFrom, billTo, shipFrom: pick(w.ship_from, billFrom), shipTo: pick(w.ship_to, billTo), shipFromSet: !!w.ship_from, shipToSet: !!w.ship_to, partyId: w.pid,
        doc: { number: w.number, date: w.date, status: w.dstatus, cgst: w.cgst, sgst: w.sgst, igst: w.igst, roundOff: w.round_off },
        lines: ls.filter((l) => l.doc_id === w.doc_id).map((l) => ({ name: l.name, design: l.design, hsn: l.hsn, unit: l.unit, ucode: l.ucode, qty: l.qty, taxable: l.taxable, taxPct: l.tax_pct })),
        f: { docType: w.doc_type, subType: w.sub_type, mode: w.mode, vehicleType: w.vehicle_type, vehicleNo: w.vehicle_no, distanceKm: w.distance_km, transDocNo: w.trans_doc_no, transDocDate: w.trans_doc_date, transporterId: w.transporter_id, transporter: w.tname, tGstin: w.tgstin },
      };
      return { w, input };
    });
  }
  private assertChecks(c: { w: W; input: EwayIn }) {
    const issues = ewayChecks(c.input);
    if (issues.length) throw new BadRequestException(`Fix these first: ${issues.map((x) => x.t).join(" ")}`);
  }

  /** The e-way bill form: the bill, its parties, the checks that block Generate / Download, and the JSON. */
  async detail(id: string): Promise<EWayBillDetail> {
    const { w, input: i } = (await this.ctxs([id]))[0]!;
    return {
      id: w.id, status: w.status, billNo: w.bill_no, ewayDate: w.eway_date, validTill: w.valid_till, docId: w.doc_id, invoice: w.number, invoiceDate: w.date, total: w.total, partyId: w.pid, party: w.pname,
      docType: w.doc_type, subType: w.sub_type, billFrom: i.billFrom, billTo: i.billTo, shipFrom: i.shipFrom, shipTo: i.shipTo, shipFromSet: i.shipFromSet, shipToSet: i.shipToSet,
      transporterId: w.transporter_id, transporter: w.tname, transporterGstin: w.tgstin, mode: w.mode, vehicleType: w.vehicle_type, vehicleNo: w.vehicle_no, distanceKm: w.distance_km, transDocNo: w.trans_doc_no, transDocDate: w.trans_doc_date,
      cancelReason: w.cancel_reason, cancelRemarks: w.cancel_remarks, issues: w.status === "draft" ? ewayChecks(i) : [], partA: ewayPartA(i),
    };
  }

  /** The portal's bulk upload JSON. A pending bill must pass the checks first (Odoo blocks Download Content JSON the same way). */
  async partA(ids: string[]): Promise<EWayPartA> {
    const uniq = [...new Set(ids)];
    if (!uniq.length) throw new BadRequestException("Choose at least one e-way bill");
    const cs = await this.ctxs(uniq);
    for (const c of cs) if (c.w.status === "draft") this.assertChecks(c);
    return { version: "1.0.0621", billLists: cs.map((c) => ewayPartA(c.input)) };
  }
}
