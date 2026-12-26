import { BadRequestException, Injectable, NotFoundException } from "@nestjs/common";
import { GST_STATES, ewayMaxDays, normVehicleNo, type EWayEvent, type EInvoiceList, type EInvoiceRow, type EWayAddr, type ShipTo, type EWayBillDetail, type EWayBillList, type EWayBillRow, type EWayParty, type EWayPartA } from "@dhagabook/shared";
import { ArchiveService } from "../archive/archive.service";
import { Db } from "../db/db.service";
import { insertRow, updateRow } from "../common/rows";
import { ewayChecks, ewayPartA, type EwayIn } from "./eway-core";
import { einvoiceJson, einvoiceProblems } from "./einvoice-core";
import { uqc } from "./reports-gst.service";
import { istToday } from "../today";

const stateOf = (gstin: string, code: string | null, name = "") => { if (/^\d\d/.test(gstin)) return gstin.slice(0, 2); if (code && /^\d\d/.test(code)) return code.slice(0, 2); const k = Object.entries(GST_STATES).find(([, n]) => n.toLowerCase() === name.trim().toLowerCase()); return k ? k[0] : ""; };
interface W { lr_no: string; bales: number; freight_terms: string; id: string; doc_id: string; status: EWayBillRow["status"]; bill_no: string; eway_date: string | null; valid_till: string | null; doc_type: "INV" | "BIL"; sub_type: 1 | 3 | 9; ship_from: EWayAddr | null; ship_to: EWayAddr | null; transporter_id: string | null; mode: EWayBillDetail["mode"]; vehicle_type: "R" | "O"; vehicle_no: string; distance_km: number; trans_doc_no: string; trans_doc_date: string | null; cancel_reason: number | null; cancel_remarks: string;
  number: string; date: string; dstatus: string; total: number; cgst: number; sgst: number; igst: number; round_off: number; place: string | null; pid: string; pname: string; pgstin: string; pstate: string | null; paddr: string; pcity: string; ppin: string; pdeliv: string; dship: ShipTo | null; tname: string; tgstin: string }
interface L { doc_id: string; pid: string; name: string; design: string; hsn: string; unit: string; ucode: string; qty: number; taxable: number; tax_pct: number }
const PENDING = "Only a pending e-way bill can be changed.";
/** e-Invoice records (no GSP provider is connected, so nothing is sent and no IRN is made up) and e-Way bill Part A: prepared here, made on the portal by the user. */
@Injectable()
export class GstDocsService {
  constructor(private readonly db: Db, private readonly archive: ArchiveService) {}

  async einvoices(month: string): Promise<EInvoiceList> {
    // 'queued' and 'failed' rows from the old request flow count as "ready": nothing was ever sent.
    const rows = await this.db.q<EInvoiceRow>(`SELECT d.id AS "docId", d.number, to_char(d.doc_date, 'YYYY-MM-DD') AS date, p.name AS party, p.gstin, d.total::float8 AS total,
        (CASE WHEN e.status IN ('done','cancelled') THEN e.status ELSE 'pending' END) AS status, coalesce(e.irn, '') AS irn, coalesce(e.ack_no, '') AS "ackNo", to_char(e.ack_date, 'YYYY-MM-DD') AS "ackDate"
      FROM sales_docs d JOIN parties p ON p.id = d.party_id LEFT JOIN einvoice_requests e ON e.doc_id = d.id
      WHERE d.book = 'gst' AND d.kind = 'invoice' AND d.status <> 'draft' AND (d.status <> 'cancelled' OR e.status IN ('done','cancelled')) AND p.gstin <> ''
        AND d.doc_date >= ($1 || '-01')::date AND d.doc_date < (($1 || '-01')::date + interval '1 month') ORDER BY d.doc_date DESC, d.number DESC LIMIT 500`, [month]);
    return { rows, pending: rows.filter((r) => r.status === "pending").length, doneThisMonth: rows.filter((r) => r.status === "done").length, gspConnected: false };
  }
  /** The portal's bulk-upload JSON (NIC schema 1.1): an array with one entry per invoice. Each invoice must pass the checks first. */
  async einvoiceFile(docIds: string[]) {
    const uniq = [...new Set(docIds)];
    if (!uniq.length) throw new BadRequestException("Choose at least one invoice");
    const co = (await this.db.one<{ legal_name: string; gstin: string; address: string; city: string; state: string; pincode: string }>("SELECT legal_name, gstin, address, city, state, pincode FROM team_company LIMIT 1")) ?? { legal_name: "", gstin: "", address: "", city: "", state: "", pincode: "" };
    const ds = await this.db.q<{ id: string; number: string; date: string; total: number; place: string | null; pname: string; pgstin: string; pstate: string | null; paddr: string; pcity: string; ppin: string }>(
      `SELECT d.id, d.number, to_char(d.doc_date, 'YYYY-MM-DD') AS date, d.total::float8 AS total, d.place_of_supply AS place, p.name AS pname, p.gstin AS pgstin, p.state_code AS pstate, p.address AS paddr, p.city AS pcity, p.pincode AS ppin
       FROM sales_docs d JOIN parties p ON p.id = d.party_id WHERE d.id = ANY($1) AND d.book = 'gst' AND d.kind = 'invoice' AND d.status = 'confirmed'`, [uniq]);
    if (ds.length !== uniq.length) throw new BadRequestException("Only confirmed GST invoices can go into an e-invoice file");
    const ls = await this.db.q<{ doc_id: string; name: string; hsn: string; unit: string; ucode: string; qty: number; rate: number; taxable: number; tax_pct: number }>(
      `SELECT l.doc_id, pr.name, coalesce(pr.hsn, '') AS hsn, coalesce(u.name, '') AS unit, coalesce(u.code, '') AS ucode, l.qty::float8 AS qty, l.rate::float8 AS rate, l.taxable::float8 AS taxable, l.tax_pct::float8 AS tax_pct
       FROM sales_lines l JOIN product_variants v ON v.id = l.variant_id JOIN products pr ON pr.id = v.product_id LEFT JOIN units u ON u.id = pr.unit_id WHERE l.doc_id = ANY($1) ORDER BY l.sort, l.id`, [uniq]);
    const seller = { gstin: co.gstin, name: co.legal_name, address: co.address, city: co.city, pincode: co.pincode, state: stateOf(co.gstin, null, co.state) };
    const ins = uniq.map((id) => {
      const d = ds.find((x) => x.id === id)!;
      return { number: d.number, in: { doc: { number: d.number, date: d.date, total: d.total, place: d.place }, seller,
        buyer: { gstin: d.pgstin, name: d.pname, address: d.paddr, city: d.pcity, pincode: d.ppin, state: stateOf(d.pgstin, d.pstate) },
        lines: ls.filter((l) => l.doc_id === id).map((l) => ({ name: l.name, hsn: l.hsn, unit: uqc(l.unit, l.ucode), qty: l.qty, rate: l.rate, taxable: l.taxable, taxPct: l.tax_pct })) } };
    });
    const bad = ins.flatMap((x) => einvoiceProblems(x.in).map((t) => `${x.number}: ${t}`));
    if (bad.length) throw new BadRequestException(`Fix these first: ${bad.join(" ")}`);
    return ins.map((x) => einvoiceJson(x.in));
  }
  /** "Mark as generated": the owner uploaded the file on the portal and types back what it gave. Only a confirmed GST invoice, once. */
  async einvoiceDone(teamId: string, userId: string, docId: string, b: { irn: string; ackNo: string; ackDate: string; signedQr?: string }) {
    const ok = await this.db.one("SELECT 1 FROM sales_docs d JOIN parties p ON p.id = d.party_id WHERE d.id = $1 AND d.book = 'gst' AND d.kind = 'invoice' AND d.status = 'confirmed' AND p.gstin <> ''", [docId]);
    if (!ok) throw new BadRequestException("Only a confirmed GST invoice of a customer with a GSTIN can have an e-invoice");
    const cur = await this.db.one<{ status: string }>("SELECT status FROM einvoice_requests WHERE doc_id = $1", [docId]);
    if (cur?.status === "done") throw new BadRequestException("This invoice already has an IRN.");
    await this.db.q(`INSERT INTO einvoice_requests (team_id, doc_id, status, irn, ack_no, ack_date, requested_by, signed_qr) VALUES ($1,$2,'done',$3,$4,$5,$6,$7)
      ON CONFLICT (team_id, doc_id) DO UPDATE SET status = 'done', irn = EXCLUDED.irn, ack_no = EXCLUDED.ack_no, ack_date = EXCLUDED.ack_date, signed_qr = EXCLUDED.signed_qr, error = ''`, [teamId, docId, b.irn.toLowerCase(), b.ackNo, b.ackDate, userId, b.signedQr ?? '']);
  }
  /** The IRN was cancelled on the portal (within 24 hours); record it here. The invoice itself can then be cancelled. */
  async einvoiceCancel(docId: string) {
    const r = await this.db.one<{ status: string }>("SELECT status FROM einvoice_requests WHERE doc_id = $1", [docId]);
    if (r?.status !== "done") throw new BadRequestException("This invoice has no IRN to cancel.");
    await this.db.q("UPDATE einvoice_requests SET status = 'cancelled' WHERE doc_id = $1", [docId]);
  }

  async eways(): Promise<EWayBillList> {
    const rows = await this.db.q<EWayBillRow>(`SELECT w.id, w.bill_no AS "billNo", w.doc_id AS "docId", d.number AS invoice, p.id AS "partyId", p.name AS party, w.vehicle_no AS "vehicleNo", to_char(w.valid_till AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS"Z"') AS "validTill",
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
    const d = await this.db.one<{ transporter_id: string | null; lr_no: string; pcity: string }>("SELECT d.transporter_id, d.lr_no, coalesce(nullif(d.ship_to->>'city', ''), p.city) AS pcity FROM sales_docs d JOIN parties p ON p.id = d.party_id WHERE d.id = $1 AND d.book = 'gst' AND d.kind = 'invoice' AND d.status = 'confirmed'", [docId]);
    if (!d) throw new BadRequestException("Only a confirmed GST invoice can have an e-way bill");
    const found = () => this.db.one<{ id: string }>("SELECT id FROM eway_bills WHERE doc_id = $1 ORDER BY (status <> 'cancelled') DESC, created_at DESC LIMIT 1", [docId]);
    const old = await found();
    if (old && (await this.db.one<{ status: string }>("SELECT status FROM eway_bills WHERE id = $1", [old.id]))?.status !== "cancelled") return { id: old.id, existed: true }; // a cancelled bill stays as history: a fresh one may be made for the invoice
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
    if (typeof b.vehicleNo === "string") row.vehicleNo = normVehicleNo(b.vehicleNo);
    if (b.mode === "ship" && b.vehicleType === undefined) row.vehicleType = "O";   // Odoo _compute_vehicle_type: a ship needs an over-dimensional vehicle
    await updateRow(this.db, "eway_bills", id, row);
  }
  async deleteEway(id: string) {
    const r = await this.db.one<{ status: string; number: string; party: string }>("SELECT w.status, coalesce(d.number, '') AS number, coalesce(p.name, '') AS party FROM eway_bills w LEFT JOIN sales_docs d ON d.id = w.doc_id LEFT JOIN parties p ON p.id = d.party_id WHERE w.id = $1", [id]);
    if (!r) throw new NotFoundException();
    if (r.status !== "draft") throw new BadRequestException("A generated e-way bill cannot be deleted. Cancel it instead.");
    await this.archive.keep("eway", "eway_bills", id, "sales", `E-way bill of ${r.number || "a bill"}`, r.party);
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
    const r = await this.db.one<{ status: string; live: boolean }>("SELECT status, EXISTS (SELECT 1 FROM eway_bills o WHERE o.doc_id = eway_bills.doc_id AND o.id <> eway_bills.id AND o.status <> 'cancelled') AS live FROM eway_bills WHERE id = $1", [id]);
    if (!r) throw new NotFoundException();
    if (r.status !== "cancelled") throw new BadRequestException("Only a cancelled e-way bill can be reset to pending.");
    if (r.live) throw new BadRequestException("A new e-way bill has already been made for this invoice.");
    await this.db.q("UPDATE eway_bills SET status = 'draft', bill_no = '', eway_date = NULL, valid_till = NULL, cancel_reason = NULL, cancel_remarks = '' WHERE id = $1", [id]);
  }
  /** "Mark as generated": the user made the bill on the portal. Allowed only for a pending bill whose checks pass. Validity runs to the end of that day, IST, and must fit the portal's rule (1 day per 200 km). */
  async generateEway(id: string, b: { billNo: string; ewayDate: string; validTill: string }) {
    const [c] = await this.ctxs([id]);
    if (c!.w.status !== "draft") throw new BadRequestException("Only a pending e-way bill can be marked as generated.");
    this.assertChecks(c!);
    const today = istToday();
    if (b.ewayDate > today) throw new BadRequestException("The e-way bill date cannot be in the future.");
    const days = ewayMaxDays(c!.w.distance_km, c!.w.vehicle_type), last = new Date(Date.parse(b.ewayDate) + days * 86_400_000).toISOString().slice(0, 10);
    if (b.validTill > last) throw new BadRequestException(`Valid upto is too far: for ${c!.w.distance_km ? `${c!.w.distance_km} km` : "this bill"} the portal allows ${days} day${days === 1 ? "" : "s"}, up to ${last.split("-").reverse().join("/")}. Check the date on the portal.`);
    await this.db.q("UPDATE eway_bills SET bill_no = $2, eway_date = $3, valid_till = ($4 || ' 23:59:59+05:30')::timestamptz, status = 'active' WHERE id = $1", [id, b.billNo, b.ewayDate, b.validTill]);
  }
  /** Part B after the bill is generated: the vehicle changed (or was added). Done on the portal by the user, recorded here with a dated history entry. */
  async updatePartB(id: string, userId: string, b: { vehicleNo: string; reason: number; remarks: string }) {
    const r = await this.db.one<{ team_id: string; status: string; mode: string }>("SELECT team_id, status, mode FROM eway_bills WHERE id = $1 FOR UPDATE", [id]);
    if (!r) throw new NotFoundException();
    if (r.status !== "active" && r.status !== "done") throw new BadRequestException("Part B can be changed only on a generated e-way bill.");
    if (r.mode !== "road" && r.mode !== "ship") throw new BadRequestException("A vehicle number is only for road or ship transport.");
    const v = normVehicleNo(b.vehicleNo);
    await this.db.q("UPDATE eway_bills SET vehicle_no = $2 WHERE id = $1", [id, v]);
    await insertRow(this.db, "eway_bill_events", r.team_id, { ewayId: id, kind: "part_b", vehicleNo: v, reason: b.reason, remarks: b.remarks, createdBy: userId });
  }
  /** Extend validity: the portal gave a new valid-upto date. It must be later than the current one, not in the past, and fit the remaining distance. */
  async extendEway(id: string, userId: string, b: { validTill: string; remainingKm: number; fromPlace: string; reason: number; remarks: string }) {
    const r = await this.db.one<{ team_id: string; status: string; vehicle_type: "R" | "O"; till: string | null }>("SELECT team_id, status, vehicle_type, to_char(valid_till AT TIME ZONE 'Asia/Kolkata', 'YYYY-MM-DD') AS till FROM eway_bills WHERE id = $1 FOR UPDATE", [id]);
    if (!r) throw new NotFoundException();
    if (r.status !== "active" && r.status !== "done") throw new BadRequestException("Validity can be extended only on a generated e-way bill.");
    const today = istToday();
    if (b.validTill < today) throw new BadRequestException("The new valid-upto date cannot be in the past.");
    if (r.till && b.validTill <= r.till) throw new BadRequestException("The new valid-upto date must be later than the current one.");
    const days = ewayMaxDays(b.remainingKm, r.vehicle_type), last = new Date(Date.parse(today) + days * 86_400_000).toISOString().slice(0, 10);
    if (b.validTill > last) throw new BadRequestException(`Valid upto is too far: for ${b.remainingKm} km the portal allows ${days} day${days === 1 ? "" : "s"}, up to ${last.split("-").reverse().join("/")}.`);
    await this.db.q("UPDATE eway_bills SET valid_till = ($2 || ' 23:59:59+05:30')::timestamptz WHERE id = $1", [id, b.validTill]);
    await insertRow(this.db, "eway_bill_events", r.team_id, { ewayId: id, kind: "extend", distanceKm: b.remainingKm, fromPlace: b.fromPlace, reason: b.reason, remarks: b.remarks, validTill: `${b.validTill} 23:59:59+05:30`, createdBy: userId });
  }

  private async ctxs(ids: string[]) {
    const ws = await this.db.q<W>(`SELECT d.lr_no, d.bales::int AS bales, d.freight_terms, w.id, w.doc_id, w.status, w.bill_no, to_char(w.eway_date, 'YYYY-MM-DD') AS eway_date, to_char(w.valid_till AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS"Z"') AS valid_till, w.doc_type, w.sub_type, w.ship_from, w.ship_to, w.transporter_id, w.mode, w.vehicle_type, w.vehicle_no, w.distance_km,
        w.trans_doc_no, to_char(w.trans_doc_date, 'YYYY-MM-DD') AS trans_doc_date, w.cancel_reason, w.cancel_remarks,
        d.number, to_char(d.doc_date, 'YYYY-MM-DD') AS date, d.status AS dstatus, d.total::float8 AS total, d.cgst::float8 AS cgst, d.sgst::float8 AS sgst, d.igst::float8 AS igst, d.round_off::float8 AS round_off, d.place_of_supply AS place,
        p.id AS pid, p.name AS pname, p.gstin AS pgstin, p.state_code AS pstate, p.address AS paddr, p.city AS pcity, p.pincode AS ppin, p.delivery_address AS pdeliv, d.ship_to AS dship, coalesce(t.name, '') AS tname, coalesce(t.gstin, '') AS tgstin
      FROM eway_bills w JOIN sales_docs d ON d.id = w.doc_id JOIN parties p ON p.id = d.party_id LEFT JOIN parties t ON t.id = w.transporter_id WHERE w.id = ANY($1)`, [ids]);
    if (ws.length !== new Set(ids).size) throw new NotFoundException();
    const co = (await this.db.one<{ legal_name: string; gstin: string; address: string; city: string; state: string; pincode: string }>("SELECT legal_name, gstin, address, city, state, pincode FROM team_company LIMIT 1")) ?? { legal_name: "", gstin: "", address: "", city: "", state: "", pincode: "" };
    const ls = await this.db.q<L>(`SELECT l.doc_id, pr.id AS pid, pr.name, pr.design_no AS design, coalesce(pr.hsn, '') AS hsn, coalesce(u.name, '') AS unit, coalesce(u.code, '') AS ucode, l.qty::float8 AS qty, l.taxable::float8 AS taxable, l.tax_pct::float8 AS tax_pct
      FROM sales_lines l JOIN product_variants v ON v.id = l.variant_id JOIN products pr ON pr.id = v.product_id LEFT JOIN units u ON u.id = pr.unit_id WHERE l.doc_id = ANY($1) ORDER BY l.sort, l.id`, [ws.map((w) => w.doc_id)]);
    const billFrom: EWayParty = { name: co.legal_name, gstin: co.gstin, address: co.address, place: co.city, pincode: co.pincode.trim(), state: stateOf(co.gstin, null, co.state) };
    return ids.map((id) => {
      const w = ws.find((x) => x.id === id)!;
      const billTo: EWayParty = { name: w.pname, gstin: w.pgstin, address: w.paddr, place: w.pcity, pincode: w.ppin.trim(), state: stateOf(w.pgstin, w.pstate) || stateOf("", w.place) };
      const pick = (a: EWayAddr | null, p: EWayParty): EWayAddr => a ?? { address: p.address, place: p.place, pincode: p.pincode, state: p.state };
      // The address chosen on the invoice wins; its own city and pincode go with it (a pincode left out stays empty, so it is asked for).
      const g = w.dship, own: EWayAddr | null = g ? (g.main ? null : { address: g.address || g.city, place: g.city || billTo.place, pincode: g.pincode || (g.city ? "" : billTo.pincode), state: billTo.state }) : w.pdeliv ? { address: w.pdeliv, place: billTo.place, pincode: billTo.pincode, state: billTo.state } : null;
      const input: EwayIn = {
        userGstin: co.gstin, billFrom, billTo, shipFrom: pick(w.ship_from, billFrom), shipTo: pick(w.ship_to ?? own, billTo), shipFromSet: !!w.ship_from, shipToSet: !!w.ship_to || !!own, partyId: w.pid,
        doc: { number: w.number, date: w.date, status: w.dstatus, cgst: w.cgst, sgst: w.sgst, igst: w.igst, roundOff: w.round_off },
        lines: ls.filter((l) => l.doc_id === w.doc_id).map((l) => ({ productId: l.pid, name: l.name, design: l.design, hsn: l.hsn, unit: l.unit, ucode: l.ucode, qty: l.qty, taxable: l.taxable, taxPct: l.tax_pct })),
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
    const history = await this.db.q<EWayEvent>(`SELECT id, kind, to_char(created_at AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS"Z"') AS at, vehicle_no AS "vehicleNo", reason, remarks, from_place AS "fromPlace", distance_km AS "distanceKm",
        to_char(valid_till AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS"Z"') AS "validTill" FROM eway_bill_events WHERE eway_id = $1 ORDER BY created_at, id`, [id]);
    return {
      history, fromPlace: i.shipFrom.place, lrNo: w.lr_no, bales: w.bales, freightTerms: w.freight_terms, id: w.id, status: w.status, billNo: w.bill_no, ewayDate: w.eway_date, validTill: w.valid_till, docId: w.doc_id, invoice: w.number, invoiceDate: w.date, total: w.total, partyId: w.pid, party: w.pname,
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
