import { BadRequestException, Injectable, NotFoundException } from "@nestjs/common";
import { GST_STATES, r2, type EInvoiceList, type EInvoiceRow, type EWayBillList, type EWayBillRow, type EWayInvoiceOption, type EWayPartA, type EWayPartABill } from "@dhagabook/shared";
import { Db } from "../db/db.service";
import { insertRow, updateRow } from "../common/rows";
import { istToday } from "../today";
import { uqc } from "./reports-gst.service";

const num = (v: string) => Number(v.replace(/\D/g, "")) || 0;
const dmy = (d: string) => d.split("-").reverse().join("/");
const stateOf = (gstin: string, code: string | null, name = "") => { if (/^\d\d/.test(gstin)) return gstin.slice(0, 2); if (code && /^\d\d/.test(code)) return code.slice(0, 2); const k = Object.entries(GST_STATES).find(([, n]) => n.toLowerCase() === name.trim().toLowerCase()); return k ? k[0] : ""; };
const lines2 = (a: string): [string, string] => { const t = a.trim(); return [t.slice(0, 120), t.slice(120, 240)]; };
interface PartADoc { id: string; number: string; date: string; total: number; cgst: number; sgst: number; igst: number; place: string | null; pname: string; pgstin: string; pstate: string | null; paddr: string; pcity: string; ppin: string; eid: string; vehicle: string; km: number; tname: string; tgstin: string; mode: string }
interface PartALine { doc_id: string; name: string; design: string; hsn: string; unit: string; ucode: string; qty: number; taxable: number; tax_pct: number }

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
  invoiceOptions(): Promise<EWayInvoiceOption[]> {
    return this.db.q<EWayInvoiceOption>(`SELECT d.id, d.number, p.name AS party, d.total::float8 AS total, p.id AS "partyId", p.gstin, p.pincode,
        (SELECT count(*)::int FROM sales_lines l JOIN product_variants v ON v.id = l.variant_id JOIN products pr ON pr.id = v.product_id WHERE l.doc_id = d.id AND btrim(pr.hsn) = '') AS "noHsn"
      FROM sales_docs d JOIN parties p ON p.id = d.party_id
      WHERE d.book = 'gst' AND d.kind = 'invoice' AND d.status = 'confirmed' ORDER BY d.doc_date DESC, d.number DESC LIMIT 200`);
  }
  async createEway(teamId: string, userId: string, b: { docId: string; transporterId?: string | null; vehicleNo: string; mode: string; distanceKm: number; fromPlace: string; toPlace: string }) {
    if (!(await this.db.one("SELECT 1 FROM sales_docs WHERE id = $1 AND book = 'gst' AND kind = 'invoice' AND status = 'confirmed'", [b.docId]))) throw new BadRequestException("Choose a confirmed GST invoice");
    if (b.transporterId && !(await this.db.one("SELECT 1 FROM parties WHERE id = $1 AND is_transporter AND NOT archived", [b.transporterId]))) throw new BadRequestException("Unknown transporter");
    return insertRow(this.db, "eway_bills", teamId, { ...b, vehicleNo: b.vehicleNo.toUpperCase(), createdBy: userId });
  }
  async cancelEway(id: string) { await updateRow(this.db, "eway_bills", id, { status: "cancelled" }); }
  async doneEway(id: string) { await updateRow(this.db, "eway_bills", id, { status: "done" }); }
  /** The user made the bill on the portal: keep its number and validity (to the end of that day, IST) and mark it active. */
  async saveEwayNumber(id: string, b: { billNo: string; validTill: string; vehicleNo: string }) {
    const cur = await this.db.one<{ status: string; vehicle_no: string }>("SELECT status, vehicle_no FROM eway_bills WHERE id = $1", [id]);
    if (!cur) throw new NotFoundException();
    if (cur.status === "cancelled") throw new BadRequestException("This e-way bill is cancelled");
    await this.db.q("UPDATE eway_bills SET bill_no = $2, valid_till = ($3 || ' 23:59:59+05:30')::timestamptz, vehicle_no = $4, status = 'active' WHERE id = $1", [id, b.billNo, b.validTill, (b.vehicleNo || cur.vehicle_no).toUpperCase()]);
  }

  /** The portal's bulk upload JSON for one or more e-way bills. Money is rounded to 2 decimals and the item amounts add up to the total value. */
  async partA(ids: string[]): Promise<EWayPartA> {
    const uniq = [...new Set(ids)];
    if (!uniq.length) throw new BadRequestException("Choose at least one e-way bill");
    const co = await this.db.one<{ legal_name: string; gstin: string; address: string; city: string; state: string; pincode: string }>("SELECT legal_name, gstin, address, city, state, pincode FROM team_company LIMIT 1");
    if (!co?.gstin) throw new BadRequestException("Set your company GSTIN in Settings > Company before downloading Part A.");
    const docs = await this.db.q<PartADoc>(`SELECT d.id, d.number, to_char(d.doc_date, 'YYYY-MM-DD') AS date, d.total::float8 AS total, d.cgst::float8 AS cgst, d.sgst::float8 AS sgst, d.igst::float8 AS igst, d.place_of_supply AS place,
        p.name AS pname, p.gstin AS pgstin, p.state_code AS pstate, p.address AS paddr, p.city AS pcity, p.pincode AS ppin, w.id AS eid, w.vehicle_no AS vehicle, w.distance_km AS km, coalesce(t.name, '') AS tname, coalesce(t.gstin, '') AS tgstin, w.mode
      FROM eway_bills w JOIN sales_docs d ON d.id = w.doc_id JOIN parties p ON p.id = d.party_id LEFT JOIN parties t ON t.id = w.transporter_id WHERE w.id = ANY($1)`, [uniq]);
    if (docs.length !== uniq.length) throw new NotFoundException();
    const lines = await this.db.q<PartALine>(`SELECT l.doc_id, pr.name, pr.design_no AS design, coalesce(pr.hsn, '') AS hsn, coalesce(u.name, '') AS unit, coalesce(u.code, '') AS ucode, l.qty::float8 AS qty, l.taxable::float8 AS taxable, l.tax_pct::float8 AS tax_pct
      FROM sales_lines l JOIN product_variants v ON v.id = l.variant_id JOIN products pr ON pr.id = v.product_id LEFT JOIN units u ON u.id = pr.unit_id WHERE l.doc_id = ANY($1) ORDER BY l.sort, l.id`, [docs.map((d) => d.id)]);
    const fromState = stateOf(co.gstin, null, co.state), [f1, f2] = lines2(co.address);
    const billLists = uniq.map((eid): EWayPartABill => {
      const d = docs.find((x) => x.eid === eid)!;
      const toState = stateOf(d.pgstin, d.pstate) || stateOf("", d.place) || fromState, inter = d.igst > 0;
      const items = lines.filter((l) => l.doc_id === d.id).map((l) => ({
        productName: l.name.slice(0, 100), productDesc: l.design.slice(0, 100), hsnCode: num(l.hsn), quantity: l.qty, qtyUnit: uqc(l.unit, l.ucode), taxableAmount: r2(l.taxable),
        cgstRate: inter ? 0 : r2(l.tax_pct / 2), sgstRate: inter ? 0 : r2(l.tax_pct / 2), igstRate: inter ? l.tax_pct : 0, cessRate: 0,
      }));
      const [t1, t2] = lines2(d.paddr), [from, to] = [Number(fromState) || 0, Number(toState) || 0];
      const b: EWayPartABill = {
        userGstin: co.gstin, supplyType: "O", subSupplyType: 1, subSupplyDesc: "", docType: "INV", docNo: d.number, docDate: dmy(d.date), transType: 1,
        fromGstin: co.gstin, fromTrdName: co.legal_name, fromAddr1: f1, fromAddr2: f2, fromPlace: co.city, fromPincode: num(co.pincode), actFromStateCode: from, fromStateCode: from,
        toGstin: d.pgstin || "URP", toTrdName: d.pname, toAddr1: t1, toAddr2: t2, toPlace: d.pcity, toPincode: num(d.ppin), actToStateCode: to, toStateCode: to,
        totalValue: r2(items.reduce((a, i) => a + i.taxableAmount, 0)), cgstValue: d.cgst, sgstValue: d.sgst, igstValue: d.igst, cessValue: 0, cessNonAdvolValue: 0, otherValue: 0, totInvValue: d.total,
        transMode: ({ road: 1, rail: 2, air: 3, ship: 4 } as Record<string, number>)[d.mode] ?? 1, transDistance: String(d.km), transporterName: d.tname, transporterId: d.tgstin, itemList: items,
      };
      if (d.vehicle) { b.vehicleNo = d.vehicle.replace(/[^A-Z0-9]/gi, "").toUpperCase(); b.vehicleType = "R"; }
      return b;
    });
    return { version: "1.0.0621", billLists };
  }
}
