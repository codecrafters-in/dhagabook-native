import { createHmac } from "node:crypto";
import { BadRequestException, ConflictException, ForbiddenException, Inject, Injectable } from "@nestjs/common";
import { SHOP_PASS_OVER, badCount, roundQty, type OpenProduction, type FloorLinkInfo, type FloorPage, type FloorStep, type ShopPass, type ShopPerson, type StepFile, type Itc04Row, type BomRow, type JobWorkRow, type OrderStock, type StepJob, type PlanDetail, type PlanRow, type PlanSuggestion, type ShopFloor, type StepPeople, type StepPerson, type WorkCenterRow, type WorkOrderRow } from "@dhagabook/shared";
import { randomToken, safeEqual } from "../auth/crypto";
import { CONFIG, type AppConfig } from "../config";
import { ArchiveService } from "../archive/archive.service";
import { Db } from "../db/db.service";
import { AuditService } from "../audit/audit.service";
import { StockService } from "../stock/stock.service";
import { UNIT_SQL } from "../common/unit-sql";
import { WORKED } from "../common/step-time";
import { insertRow, nextNumber, updateRow } from "../common/rows";
import { istToday } from "../today";
import { CompanyService } from "../settings/company.service";
import { HrService } from "../hr/hr.service";
import { PurchaseOrdersService } from "../purchase-orders/purchase-orders.service";

/** A job may come back up to 2% over what went out (measuring tolerance); more than that is a typing slip. */
const OVER = 1.02;
const r2 = (n: number) => Math.round(n * 100) / 100;
/** Stock keeps up to 3 decimals: a need of 12.5 m is issued as 12.5 m and 0.4 m as 0.4 m, never rounded to whole metres. */
const units = (x: number) => (x > 0 ? roundQty(x) : 0);
/** The short unit of a variant's product; pieces when the product has none. */
const VARIANT_UNIT = (col: string) => `coalesce((SELECT nullif(${UNIT_SQL}, '') FROM product_variants ov JOIN products op ON op.id = ov.product_id LEFT JOIN units u ON u.id = op.unit_id WHERE ov.id = ${col}), 'pcs')`;
type Line = { component: string; qty: number; unit: string; rate?: number; variantId?: string | null; step?: number | null };
type Step = { name: string; workCenterId?: string | null; minutes?: number; employeeId?: string | null; instructions?: string; files?: StepFile[]; outside?: boolean; jobPartyId?: string | null; jobRate?: number };
/** Someone is chosen for one order only (when the people of the section are away), so a bill of materials never keeps a name. */
const noNames = (steps?: Step[]) => steps?.map((o) => ({ ...o, employeeId: null }));
/** How long a PIN entered on the shop floor holds: one working day. The page itself locks much sooner when nobody touches it. */
const PASS_MS = 12 * 3600_000;
const RESET = "started_at = NULL, done_at = NULL, done_by = NULL, worked_sec = 0, running_since = NULL, done_qty = NULL, reject_qty = 0, note = '', employee_id = NULL, unread = false";
/** The step an order `p` is at, like "Stitching, doing"; empty when it has none open. */
const STEP_NOW = `coalesce((SELECT w.name || ', ' || CASE WHEN w.outside AND w.status = 'ready' THEN 'to be sent' WHEN w.outside THEN coalesce('with ' || (SELECT jp.name FROM parties jp WHERE jp.id = w.job_party_id), 'sent out') WHEN w.status = 'in_progress' AND w.running_since IS NULL THEN 'paused' WHEN w.status = 'in_progress' THEN 'doing' ELSE 'ready' END FROM work_orders w WHERE w.plan_id = p.id AND w.status IN ('ready', 'in_progress') ORDER BY w.seq LIMIT 1), '')`;
const VARIANT = (col: string) => `(SELECT p.name || ', ' || concat_ws(' ', c.name, s.name) FROM product_variants v JOIN products p ON p.id = v.product_id LEFT JOIN colours c ON c.id = v.colour_id LEFT JOIN sizes s ON s.id = v.size_id WHERE v.id = ${col})`;

const BY_STEPS = "This order has steps. The people doing them start and finish each one on the Shop floor with their PIN.";

/** What stock holds of these items. An item that is not counted has no row, so it is never short. */
const HAVE = "SELECT v.id AS id, coalesce((SELECT sum(l.qty) FROM stock_levels l WHERE l.variant_id = v.id), 0)::float8 AS n FROM product_variants v JOIN products p ON p.id = v.product_id WHERE v.id = ANY($1::uuid[]) AND p.track_stock";

@Injectable()
export class ProductionService {
  constructor(private readonly db: Db, private readonly archive: ArchiveService, private readonly stock: StockService, private readonly audit: AuditService, private readonly company: CompanyService, private readonly po: PurchaseOrdersService, private readonly hr: HrService, @Inject(CONFIG) private readonly cfg: AppConfig) {}

  private async variant(id: string | null | undefined) { if (id && !(await this.db.one("SELECT 1 FROM product_variants WHERE id = $1", [id]))) throw new BadRequestException("Unknown product variant"); }
  private async godown(id: string | null | undefined) { if (id && !(await this.db.one("SELECT 1 FROM godowns WHERE id = $1 AND NOT archived", [id]))) throw new BadRequestException("Unknown or archived godown"); }
  /** The godown that holds the most of the given item (so the usual one is chosen), else the oldest active godown. */
  private async defaultGodown(variantId?: string | null): Promise<string> {
    const g = await this.db.one<{ id: string }>("SELECT g.id FROM godowns g LEFT JOIN stock_levels l ON l.godown_id = g.id AND l.variant_id = $1 WHERE NOT g.archived ORDER BY coalesce(l.qty, 0) DESC, g.created_at, g.id LIMIT 1", [variantId ?? null]);
    if (!g) throw new BadRequestException("Add a godown first: stock needs somewhere to move");
    return g.id;
  }

  /** Weighted-average the finished item's cost: what is already in stock at its current cost, plus this batch's cost for `addQty` units. Call it before the stock is posted. */
  private async addCost(variantId: string, addQty: number, addCost: number) {
    if (addQty <= 0 || addCost <= 0) return;
    const r = await this.db.one<{ pid: string; cost: number; onHand: number }>("SELECT p.id AS pid, p.cost::float8 AS cost, coalesce((SELECT sum(l.qty) FROM stock_levels l JOIN product_variants x ON x.id = l.variant_id WHERE x.product_id = p.id), 0)::float8 AS \"onHand\" FROM product_variants v JOIN products p ON p.id = v.product_id WHERE v.id = $1", [variantId]);
    if (!r) return;
    const have = Math.max(r.onHand, 0), cost = (have * r.cost + addCost) / (have + addQty);
    await this.db.q("UPDATE products SET cost = $2 WHERE id = $1", [r.pid, Math.round(cost * 100) / 100]);
  }
  private async unitCost(variantId: string): Promise<number> {
    return (await this.db.one<{ c: number }>("SELECT p.cost::float8 AS c FROM product_variants v JOIN products p ON p.id = v.product_id WHERE v.id = $1", [variantId]))?.c ?? 0;
  }


  /**
   * For a sales order: the materials the new production orders need, less what is in stock, are ordered from the vendor set on each product
   * (a draft purchase order per vendor). Materials with no vendor are named, so the person can buy them.
   */
  private async buyMaterials(teamId: string, userId: string, source: { kind: "sales_order" | "production"; id: string; label: string }, planIds: string[]): Promise<{ purchaseOrders: { id: string; number: string; party: string }[]; noVendor: string[] }> {
    const out = { purchaseOrders: [] as { id: string; number: string; party: string }[], noVendor: [] as string[] };
    const want = new Map<string, number>();
    for (const pid of planIds) {
      const p = await this.plan(pid), bom = await this.recipeOf(p);
      for (const l of this.materialLines(p, bom)) want.set(l.variantId, roundQty((want.get(l.variantId) ?? 0) - l.qty));
    }
    const ids = [...want.keys()];
    if (!ids.length) return out;
    const rows = await this.db.q<{ id: string; label: string; have: number; vendor: string | null; cost: number; tax: number }>(
      `SELECT pv.id, coalesce(${VARIANT("pv.id")}, '') AS label, coalesce((SELECT sum(l.qty) FROM stock_levels l WHERE l.variant_id = pv.id), 0)::float8 AS have, pp.vendor_id AS vendor, pp.cost::float8 AS cost, coalesce(tr.rate, 0)::float8 AS tax
         FROM product_variants pv JOIN products pp ON pp.id = pv.product_id LEFT JOIN tax_rates tr ON tr.id = pp.tax_rate_id WHERE pv.id = ANY($1::uuid[]) AND pp.track_stock`, [ids]);
    const byVendor = new Map<string, { variantId: string; qty: number; rate: number; taxPct: number }[]>();
    for (const r of rows) {
      const short = roundQty(want.get(r.id)! - Math.max(r.have, 0));
      if (short <= 0) continue;
      if (!r.vendor) { out.noVendor.push(r.label); continue; }
      byVendor.set(r.vendor, [...(byVendor.get(r.vendor) ?? []), { variantId: r.id, qty: short, rate: r.cost, taxPct: r.tax }]);
    }
    for (const [partyId, lines] of byVendor) {
      try {
        const o = await this.po.create({ teamId, userId, ch: false, chManager: false }, { partyId, note: `For ${source.label}: materials for production`, status: "draft", lines });
        await this.db.q("UPDATE purchase_orders SET source_kind = $3, source_id = $2 WHERE id = $1", [o.id, source.id, source.kind]);
        out.purchaseOrders.push({ id: o.id, number: o.number, party: (await this.db.one<{ n: string }>("SELECT name AS n FROM parties WHERE id = $1", [partyId]))?.n ?? "" });
      } catch { out.noVendor.push(...rows.filter((r) => r.vendor === partyId).map((r) => r.label)); } // a vendor that cannot be ordered from
    }
    return out;
  }
  /** Purchase orders made for one order or job, and the short materials that could not be ordered because the product has no vendor. */
  private async buying(kind: "production" | "job_work", id: string): Promise<{ id: string; number: string; status: string; party: string }[]> {
    return this.db.q(`SELECT o.id, o.number, o.status, p.name AS party FROM purchase_orders o JOIN parties p ON p.id = o.party_id WHERE o.source_kind = $1 AND o.source_id = $2 ORDER BY o.created_at`, [kind, id]);
  }

  // ---------- job work ----------
  async jobWorks(): Promise<JobWorkRow[]> {
    const r = await this.db.q<Omit<JobWorkRow, "status" | "balanceM"> & { cancelled: boolean; itemUnit: string }>(`SELECT j.id, j.number, j.plan_id AS "planId", coalesce(pl.number, '') AS "planNumber", j.rate::float8 AS rate, j.item_unit AS "itemUnit", j.party_id AS "partyId", p.name AS party, j.work_type AS "workType", j.sent_m::float8 AS "sentM", j.received_m::float8 AS "receivedM", to_char(j.due_date, 'YYYY-MM-DD') AS "dueDate", j.note, to_char(j.created_at AT TIME ZONE 'Asia/Kolkata', 'YYYY-MM-DD') AS date,
        j.godown_id AS "godownId", j.material_variant_id AS "materialVariantId", j.output_variant_id AS "outputVariantId", coalesce(${VARIANT("j.material_variant_id")}, j.item_label) AS "materialLabel", coalesce((SELECT ${UNIT_SQL} FROM product_variants mv JOIN products mp ON mp.id = mv.product_id LEFT JOIN units u ON u.id = mp.unit_id WHERE mv.id = j.material_variant_id), 'm') AS "materialUnit", coalesce(${VARIANT("j.output_variant_id")}, '') AS "outputLabel",
        coalesce((SELECT ${UNIT_SQL} FROM product_variants ov JOIN products op ON op.id = ov.product_id LEFT JOIN units u ON u.id = op.unit_id WHERE ov.id = j.output_variant_id), 'pcs') AS "outputUnit",
        coalesce((SELECT sum(x.returned_qty) FROM job_work_receipts x WHERE x.job_work_id = j.id), 0)::float8 AS "returnedQty", j.vehicle_no AS "vehicleNo", coalesce(j.challan_no, '') AS "challanNo", j.extra_items AS "extraItems", j.extra_materials AS "extraMaterials", coalesce((SELECT json_agg(json_build_object('id', o.id, 'number', o.number, 'status', o.status) ORDER BY o.created_at) FROM purchase_orders o WHERE o.source_kind = 'job_work' AND o.source_id = j.id), '[]'::json) AS "purchaseOrders",
        coalesce((SELECT mp.hsn FROM product_variants mv JOIN products mp ON mp.id = mv.product_id WHERE mv.id = coalesce(j.material_variant_id, CASE WHEN j.item_label <> '' THEN j.output_variant_id END)), '') AS hsn,
        coalesce((SELECT mp.cost * j.issued_qty FROM product_variants mv JOIN products mp ON mp.id = mv.product_id WHERE mv.id = j.material_variant_id), j.item_value)::float8 AS value,
        j.issued_qty::float8 AS "issuedQty", j.wastage_m::float8 AS "wastageM", j.job_charge::float8 AS "jobCharge", j.cancel_reason AS "cancelReason", j.cancelled_at IS NOT NULL AS cancelled,
        coalesce((SELECT sum(x.pieces) FROM job_work_receipts x WHERE x.job_work_id = j.id), 0)::float8 AS "piecesIn"
      FROM job_works j JOIN parties p ON p.id = j.party_id LEFT JOIN production_plans pl ON pl.id = j.plan_id ORDER BY j.created_at DESC, j.id DESC LIMIT 500`);
    // Everything that has left the worker's hands counts: what came back, what was lost (wastage) and what material was returned. Dyeing shrinks cloth, so a job with wastage still closes.
    return r.map(({ cancelled, itemUnit, ...row }) => { const x = itemUnit ? { ...row, materialUnit: itemUnit, outputUnit: itemUnit } : row; const balanceM = r2(x.sentM - x.receivedM - x.wastageM - x.returnedQty); return { ...x, balanceM, status: cancelled ? "cancelled" : x.receivedM + x.wastageM + x.returnedQty <= 0 ? "with_party" : balanceM <= 0 ? "received" : "part" } as JobWorkRow; });
  }
  private async party(id: string) { if (!(await this.db.one("SELECT 1 FROM parties WHERE id = $1 AND NOT archived AND is_vendor", [id]))) throw new BadRequestException("Choose an active party marked as a supplier"); }
  async createJobWork(teamId: string, userId: string, b: { partyId: string; sentM: number; receivedM: number; godownId?: string | null; materialVariantId?: string | null; outputVariantId?: string | null } & Record<string, unknown>) {
    await this.party(b.partyId);
    if (b.receivedM > b.sentM * OVER) throw new BadRequestException("Received is more than sent");
    await this.variant(b.materialVariantId); await this.variant(b.outputVariantId); await this.godown(b.godownId);
    if (b.outputVariantId && !b.materialVariantId) throw new BadRequestException("Choose the material that is sent");
    const linked = !!b.materialVariantId;
    if (linked && b.receivedM > 0) throw new BadRequestException("Send first, then record what comes back with Receive");
    const number = await nextNumber(this.db, "job_works", "JW", teamId);
    // The challan that goes with the goods takes the next number of the Challan series (Rule 55), not the job number.
    const challanNo = await this.company.next("challan", "gst");
    const extraIn = (b.extraMaterials as { variantId: string; qty: number }[] | undefined) ?? [];
    if (extraIn.length && !linked) throw new BadRequestException("Choose the main material first");
    for (const x of extraIn) await this.variant(x.variantId);
    b.extraMaterials = await Promise.all(extraIn.map(async (x) => ({ ...x, label: (await this.db.one<{ l: string }>(`SELECT ${VARIANT("$1::uuid")} AS l`, [x.variantId]))?.l ?? "", unit: (await this.db.one<{ u: string }>(`SELECT coalesce(${UNIT_SQL}, 'm') AS u FROM product_variants v JOIN products p ON p.id = v.product_id LEFT JOIN units u ON u.id = p.unit_id WHERE v.id = $1`, [x.variantId]))?.u ?? "m" })));
    const issued = linked ? units(b.sentM) : 0, godown = linked ? b.godownId ?? await this.defaultGodown(b.materialVariantId) : b.godownId ?? null;
    const id = await insertRow(this.db, "job_works", teamId, { ...b, godownId: godown, number, challanNo, createdBy: userId, issuedQty: issued });
    if (linked) {
      const extra = (b.extraMaterials as { variantId: string; qty: number }[] | undefined) ?? [];
      const doc = await this.stock.postMoves("job_work", userId, godown!, [{ variantId: b.materialVariantId!, qty: -issued }, ...extra.map((x) => ({ variantId: x.variantId, qty: -units(x.qty) }))], `Sent to job worker, ${number}`);
      await this.db.q("UPDATE job_works SET issue_doc_id = $2 WHERE id = $1", [id, doc]);
    }
    return id;
  }
  private async jw(id: string) {
    return (await this.db.one<{ number: string; sent: number; rec: number; issued: number; cancelled: boolean; godown: string | null; material: string | null; output: string | null; issueDoc: string | null; party: string; step: string | null; plan: string | null; item: string; unit: string }>(
      `SELECT number, sent_m::float8 AS sent, received_m::float8 AS rec, issued_qty::float8 AS issued, cancelled_at IS NOT NULL AS cancelled, godown_id AS godown, material_variant_id AS material, output_variant_id AS output, issue_doc_id AS "issueDoc", party_id AS party, work_order_id AS step, plan_id AS plan, item_label AS item, item_unit AS unit FROM job_works WHERE id = $1 FOR UPDATE`, [id]))!;
  }
  async updateJobWork(id: string, b: { partyId?: string; sentM?: number; receivedM?: number; godownId?: string | null; materialVariantId?: string | null; outputVariantId?: string | null } & Record<string, unknown>) {
    const cur = await this.jw(id);
    if (cur.cancelled) throw new ConflictException("A cancelled job work cannot be edited");
    if (cur.item && ((b.partyId && b.partyId !== cur.party) || (b.sentM !== undefined && b.sentM !== cur.sent) || (b.receivedM !== undefined && b.receivedM !== cur.rec) || b.materialVariantId || (b.outputVariantId && b.outputVariantId !== cur.output))) throw new ConflictException("This job is a step of a production order, so its party and quantity stay. Cancel it and send the step again.");
    if (b.partyId && b.partyId !== cur.party) await this.party(b.partyId);
    const sent = b.sentM ?? cur.sent, rec = b.receivedM ?? cur.rec;
    if (rec > sent * OVER) throw new BadRequestException("Received is more than sent");
    if (cur.issued > 0) {
      if ((b.sentM !== undefined && b.sentM !== cur.sent) || (b.receivedM !== undefined && b.receivedM !== cur.rec) || (b.godownId !== undefined && b.godownId !== cur.godown) || (b.materialVariantId !== undefined && b.materialVariantId !== cur.material) || (b.outputVariantId !== undefined && b.outputVariantId !== cur.output))
        throw new ConflictException("Stock has moved for this job work. Record what came back with Receive, or cancel it and start again.");
    } else {
      await this.variant(b.materialVariantId); await this.variant(b.outputVariantId); await this.godown(b.godownId);
      if (b.materialVariantId || b.outputVariantId) throw new BadRequestException("Stock is linked when the job work is created");
    }
    await updateRow(this.db, "job_works", id, b);
  }
  /** ITC-04 style report: for each job (sent in the period), what went out, what came back, what is still with the job worker, and the job charge with its GST and TDS. */
  async itc04(from: string, to: string): Promise<Itc04Row[]> {
    return this.db.q<Itc04Row>(
      `SELECT j.id, j.number, to_char(j.created_at AT TIME ZONE 'Asia/Kolkata', 'YYYY-MM-DD') AS date, p.name AS party, p.gstin, j.work_type AS "workType",
              coalesce((SELECT mp.hsn FROM product_variants mv JOIN products mp ON mp.id = mv.product_id WHERE mv.id = coalesce(j.material_variant_id, CASE WHEN j.item_label <> '' THEN j.output_variant_id END)), '') AS hsn,
              coalesce(nullif(j.item_unit, ''), (SELECT ${UNIT_SQL} FROM product_variants mv JOIN products mp ON mp.id = mv.product_id LEFT JOIN units u ON u.id = mp.unit_id WHERE mv.id = j.material_variant_id), 'm') AS unit,
              j.sent_m::float8 AS sent, j.received_m::float8 AS received, coalesce(r.ret, 0)::float8 AS returned, j.wastage_m::float8 AS wastage,
              (j.sent_m - j.received_m - j.wastage_m - coalesce(r.ret, 0))::float8 AS balance,
              (j.cancelled_at IS NULL AND j.sent_m - j.received_m - j.wastage_m - coalesce(r.ret, 0) > 0 AND j.created_at < now() - interval '1 year') AS "overYear",
              coalesce(r.charge, 0)::float8 AS charge, coalesce(r.gst, 0)::float8 AS gst, coalesce(r.tds, 0)::float8 AS tds
         FROM job_works j JOIN parties p ON p.id = j.party_id
         LEFT JOIN LATERAL (SELECT sum(returned_qty) AS ret, sum(job_charge) AS charge, sum(gst_amount) AS gst, sum(tds_amount) AS tds FROM job_work_receipts x WHERE x.job_work_id = j.id) r ON true
        WHERE j.cancelled_at IS NULL AND (j.created_at AT TIME ZONE 'Asia/Kolkata')::date BETWEEN $1::date AND $2::date
        ORDER BY p.name, j.created_at`, [from, to]);
  }

  /** What is accounted for besides what came back: lost (or rejected), and material given back. */
  private async gone(id: string) { return (await this.db.one<{ w: number; r: number }>("SELECT wastage_m::float8 AS w, coalesce((SELECT sum(returned_qty) FROM job_work_receipts WHERE job_work_id = $1), 0)::float8 AS r FROM job_works WHERE id = $1", [id]))!; }
  /** One delivery back: metres, wastage, finished pieces into the godown and leftover material returned; the job charge builds up across deliveries. */
  async receiveJobWork(teamId: string, userId: string, id: string, b: { receivedM: number; wastageM: number; pieces: number; returnedQty: number; jobCharge: number; sac?: string; gstPct?: number; tdsPct?: number }) {
    const step = await this.stepOfJob(userId, id), cur = await this.jw(id);
    if (cur.cancelled) throw new ConflictException("A cancelled job work cannot receive goods");
    if (cur.item) this.checkStepLot(cur, (await this.gone(id)).w, b);
    const gone = await this.gone(id);
    const total = cur.rec + gone.w + gone.r + b.receivedM + b.wastageM + b.returnedQty;
    if (total > cur.sent * OVER) throw new BadRequestException(`That is more than was sent: ${roundQty(cur.sent)} sent, ${roundQty(total - b.receivedM - b.wastageM - b.returnedQty)} already accounted for.`);
    let doc: string | null = null;
    if (cur.issued > 0) {
      if (b.pieces > 0 && !cur.output) throw new BadRequestException("This job work has no finished item set, so pieces cannot be added to stock");
      const back = (await this.db.one<{ n: number }>("SELECT coalesce(sum(returned_qty), 0)::float8 AS n FROM job_work_receipts WHERE job_work_id = $1", [id]))!.n;
      if (roundQty(back + b.returnedQty) > cur.issued) throw new BadRequestException("More material returned than was sent");
      if (b.pieces > 0) await this.addCost(cur.output!, b.pieces, r2((await this.unitCost(cur.material!)) * Math.min(b.receivedM + b.wastageM, cur.issued) + b.jobCharge)); // finished pieces cost the cloth they used plus the job charge
      const lines = [...(b.pieces > 0 ? [{ variantId: cur.output!, qty: b.pieces }] : []), ...(b.returnedQty > 0 ? [{ variantId: cur.material!, qty: b.returnedQty }] : [])];
      if (lines.length) doc = await this.stock.postMoves("job_work", userId, cur.godown!, lines, `Received from job worker, ${cur.number}`);
    } else if (b.pieces > 0 || b.returnedQty > 0) throw new BadRequestException("This job work is not linked to stock");
    // The job charge is money owed to the vendor: it goes on their ledger as a payable (payable ageing, party balance), to be paid like any bill.
    // GST is charged on the job charge (5% textile job work, 12% others) and TDS (194C) is held back on the value before GST; the vendor is owed charge + GST - TDS.
    const gstPct = b.gstPct ?? 0, tdsPct = b.tdsPct ?? 0, gstAmt = r2(b.jobCharge * gstPct / 100), tdsAmt = r2(b.jobCharge * tdsPct / 100);
    const bill = b.jobCharge > 0 ? await this.db.one<{ id: string }>("INSERT INTO opening_bills (team_id, party_id, book, type, amount, bill_date, ref) VALUES ($1, $2, 'gst', 'payable', $3, $4::date, $5) RETURNING id", [teamId, cur.party, r2(b.jobCharge + gstAmt - tdsAmt), istToday(), `Job work ${cur.number} charge${gstAmt ? ` + GST ${gstPct}%` : ""}${tdsAmt ? ` - TDS ${tdsPct}%` : ""}`]) : null;
    await insertRow(this.db, "job_work_receipts", teamId, { jobWorkId: id, receivedM: b.receivedM, wastageM: b.wastageM, pieces: b.pieces, returnedQty: b.returnedQty, jobCharge: b.jobCharge, sac: b.sac ?? "9988", gstPct, gstAmount: gstAmt, tdsPct, tdsAmount: tdsAmt, stockDocId: doc, openingBillId: bill?.id ?? null, createdBy: userId });
    await this.db.q("UPDATE job_works SET received_m = received_m + $2, wastage_m = wastage_m + $3, job_charge = job_charge + $4 WHERE id = $1", [id, b.receivedM, b.wastageM, b.jobCharge]);
    if (step) await this.afterLot(teamId, userId, step, `${cur.number}, ${b.receivedM} ${cur.unit} good${b.wastageM ? `, ${b.wastageM} rejected` : ""}`, b.jobCharge);
  }
  /** Take back every stock effect of a job work, newest first. */
  private async reverseJobStock(userId: string, id: string, cur: { number: string; issueDoc: string | null }, why: string) {
    const bills = (await this.db.q<{ b: string }>("SELECT opening_bill_id AS b FROM job_work_receipts WHERE job_work_id = $1 AND opening_bill_id IS NOT NULL", [id])).map((x) => x.b);
    if (bills.length) {
      if (await this.db.one("SELECT 1 FROM payment_allocations WHERE opening_id = ANY($1::uuid[]) LIMIT 1", [bills])) throw new ConflictException(`The job charge of ${cur.number} has already been paid to the supplier. Cancel that payment first.`);
      await this.db.q("DELETE FROM opening_bills WHERE id = ANY($1::uuid[])", [bills]);
      await this.db.q("UPDATE job_work_receipts SET opening_bill_id = NULL WHERE job_work_id = $1", [id]);
    }
    const docs = await this.db.q<{ d: string }>("SELECT stock_doc_id AS d FROM job_work_receipts WHERE job_work_id = $1 AND stock_doc_id IS NOT NULL ORDER BY created_at DESC, id DESC", [id]);
    for (const x of docs) await this.stock.reverseDoc(x.d, userId, `${why}, ${cur.number}`);
    if (cur.issueDoc) await this.stock.reverseDoc(cur.issueDoc, userId, `${why}, ${cur.number}`);
  }
  async cancelJobWork(teamId: string, userId: string, id: string, reason: string) {
    const step = await this.stepOfJob(userId, id), cur = await this.jw(id);
    if (cur.cancelled) throw new ConflictException("Already cancelled");
    if (step) await this.notPassed(step);
    await this.reverseJobStock(userId, id, cur, "Job work cancelled");
    await this.db.q("UPDATE job_works SET cancelled_at = now(), cancel_reason = $2, work_order_id = NULL WHERE id = $1", [id, reason]);
    if (step) await this.reopenOutside(teamId, userId, step);
    await this.audit.log(teamId, userId, "cancel", "job_work", id, reason);
  }
  async deleteJobWork(teamId: string, userId: string, id: string, reason: string) {
    if ((await this.db.one<{ live: boolean }>("SELECT item_label <> '' AND cancelled_at IS NULL AS live FROM job_works WHERE id = $1", [id]))?.live) await this.cancelJobWork(teamId, userId, id, reason);
    const cur = await this.jw(id);
    if (!cur.cancelled) await this.reverseJobStock(userId, id, cur, "Job work deleted");
    await this.archive.keep("job_work", "job_works", id, "production", cur.number, reason);
    await this.db.q("DELETE FROM job_works WHERE id = $1", [id]);
    await this.audit.log(teamId, userId, "delete", "job_work", id, `${cur.number}: ${reason}`);
  }

  // ---------- bill of materials ----------
  async boms(): Promise<BomRow[]> {
    const r = await this.db.q<Omit<BomRow, "cost">>(`SELECT b.id, b.name, b.output_qty::float8 AS "outputQty", b.unit, b.lines, b.note, b.active, b.output_variant_id AS "outputVariantId", b.make_by AS "makeBy", b.job_party_id AS "jobPartyId", coalesce(p.name, '') AS "jobParty", b.work_type AS "workType", b.operations FROM boms b LEFT JOIN parties p ON p.id = b.job_party_id ORDER BY b.created_at DESC, b.id DESC LIMIT 500`);
    const ids = [...new Set(r.flatMap((x) => x.operations.map((o) => o.jobPartyId)).filter((v): v is string => !!v))];
    const names = new Map((ids.length ? await this.db.q<{ id: string; name: string }>("SELECT id, name FROM parties WHERE id = ANY($1::uuid[])", [ids]) : []).map((p) => [p.id, p.name]));
    return r.map((x) => ({ ...x, operations: x.operations.map((o) => (o.jobPartyId ? { ...o, jobParty: names.get(o.jobPartyId) ?? "" } : o)), cost: r2(x.lines.reduce((s, l) => s + l.qty * l.rate, 0)) }));
  }
  private async bomVariants(b: { outputVariantId?: string | null; makeBy?: string; jobPartyId?: string | null; lines?: { variantId?: string | null; rate?: number }[]; operations?: Step[] }) {
    await this.variant(b.outputVariantId);
    if (b.jobPartyId) await this.party(b.jobPartyId);
    for (const o of b.operations ?? []) if (o.workCenterId && !(await this.db.one("SELECT 1 FROM work_centers WHERE id = $1 AND NOT archived", [o.workCenterId]))) throw new BadRequestException("Unknown or archived work center");
    await this.stepDetails(b.operations ?? []);
    if (b.makeBy === "inhouse") b.jobPartyId = null;
    for (const l of b.lines ?? []) {
      await this.variant(l.variantId);
      // A component linked to a stock item with no rate typed takes that item's cost, so the cost per batch is never silently zero.
      if (l.variantId && !(l.rate && l.rate > 0)) l.rate = (await this.db.one<{ cost: number }>("SELECT p.cost::float8 AS cost FROM product_variants v JOIN products p ON p.id = v.product_id WHERE v.id = $1", [l.variantId]))?.cost ?? 0;
    }
  }
  async createBom(teamId: string, userId: string, b: { lines: { variantId?: string | null; rate?: number }[]; outputVariantId?: string | null }) {
    if (!b.lines.length) throw new BadRequestException("Add at least one component");
    await this.bomVariants(b);
    return insertRow(this.db, "boms", teamId, { ...b, operations: noNames((b as { operations?: Step[] }).operations), createdBy: userId });
  }
  async updateBom(id: string, b: { lines?: { variantId?: string | null; rate?: number }[]; outputVariantId?: string | null }) {
    if (b.lines && !b.lines.length) throw new BadRequestException("Add at least one component");
    await this.bomVariants(b);
    return updateRow(this.db, "boms", id, { ...b, operations: noNames((b as { operations?: Step[] }).operations) });
  }
  async deleteBom(teamId: string, userId: string, id: string, reason: string) {
    const used = await this.db.one<{ n: number }>("SELECT count(*)::int AS n FROM production_plans WHERE bom_id = $1", [id]);
    if (used && used.n > 0) throw new ConflictException("This bill of materials is used by a production plan. Make it inactive instead.");
    const b = await this.db.one<{ name: string }>("SELECT name FROM boms WHERE id = $1", [id]);
    await this.archive.keep("bom", "boms", id, "production", b?.name ?? "", reason);
    await this.db.q("DELETE FROM boms WHERE id = $1", [id]);
    await this.audit.log(teamId, userId, "delete", "bom", id, reason);
  }

  // ---------- production plans ----------
  plans(): Promise<PlanRow[]> {
    return this.db.q<PlanRow>(`SELECT p.id, p.number, p.item, p.bom_id AS "bomId", coalesce(b.name, '') AS bom, p.qty::float8 AS qty, to_char(p.start_date, 'YYYY-MM-DD') AS "startDate", to_char(p.due_date, 'YYYY-MM-DD') AS "dueDate", p.status, p.note,
        p.godown_id AS "godownId", p.output_variant_id AS "outputVariantId", p.stock_doc_id IS NOT NULL AS "stockPosted", p.cancel_reason AS "cancelReason",
        p.sales_order_id AS "salesOrderId", coalesce(so.number, '') AS "orderNumber", coalesce(pt.name, '') AS customer,
        ${STEP_NOW} AS step, p.made_qty::float8 AS "madeQty"
      FROM production_plans p LEFT JOIN boms b ON b.id = p.bom_id LEFT JOIN sales_docs so ON so.id = p.sales_order_id LEFT JOIN parties pt ON pt.id = so.party_id ORDER BY p.created_at DESC, p.id DESC LIMIT 500`);
  }
  /** One order with its materials: for this quantity, what each component needs and what stock holds (before the order starts; once it has started the material is already out of stock). */
  async planDetail(id: string): Promise<PlanDetail> {
    const plan = (await this.plans()).find((x) => x.id === id);
    if (!plan) throw new BadRequestException("Unknown production plan");
    const p = await this.plan(id), bom = await this.recipeOf(p);
    const unit = (await this.db.one<{ unit: string | null }>(`SELECT coalesce((SELECT nullif(b.unit, '') FROM boms b WHERE b.id = $1), ${VARIANT_UNIT("$2::uuid")}) AS unit`, [p.bom_id, p.out]))?.unit ?? "pcs";
    const lines = bom?.lines ?? [];
    const ids = lines.map((l) => l.variantId).filter((x): x is string => !!x);
    const have = new Map((ids.length ? await this.db.q<{ id: string; n: number }>(HAVE, [ids]) : []).map((x) => [x.id, x.n]));
    const started = !!p.issue || !!p.doc, per = bom && bom.output_qty > 0 ? bom.output_qty : 1;
    const components = lines.map((l) => { const need = units((l.qty * p.qty) / per), h = l.variantId ? have.get(l.variantId) ?? null : null; return { name: l.component, unit: l.unit, need, have: h, short: !started && h !== null && h < need, per: l.qty / per }; });
    const tracked = components.filter((c) => c.have !== null && c.per > 0);
    const godown = p.godown_id ? (await this.db.one<{ name: string }>("SELECT name FROM godowns WHERE id = $1", [p.godown_id]))?.name ?? "" : "";
    const purchaseOrders = await this.buying("production", id);
    return { steps: await this.workOrders({ plan: id }), plan, unit, makesPer: per, started, godown, purchaseOrders, noVendor: [], lines: lines.map((l) => ({ ...l, rate: l.rate ?? 0, qty: units((l.qty * p.qty) / per) })), components: components.map(({ per: _p, ...c }) => c), canMake: tracked.length && !started ? Math.floor(roundQty(Math.min(...tracked.map((c) => (c.have as number) / c.per)))) : null };
  }
  /**
   * Like a reorder rule: every active bill of materials whose finished product is out of stock, or below its alert level, and not already
   * covered by an open plan. Suggests whole batches to bring stock up to twice the alert level (at least one batch) and checks each material.
   */
  async suggestions(): Promise<PlanSuggestion[]> {
    const rows = await this.db.q<{ bomId: string; bomName: string; outputQty: number; unit: string; lines: { component: string; qty: number; variantId?: string | null }[]; variantId: string; item: string; onHand: number; alertBelow: number; openQty: number }>(
      `SELECT b.id AS "bomId", b.name AS "bomName", b.output_qty::float8 AS "outputQty", b.unit, b.lines, b.output_variant_id AS "variantId", coalesce(${VARIANT("b.output_variant_id")}, b.name) AS item,
         coalesce((SELECT sum(l.qty) FROM stock_levels l WHERE l.variant_id = b.output_variant_id), 0)::float8 AS "onHand",
         coalesce(nullif((SELECT a.below FROM stock_alerts a WHERE a.variant_id = b.output_variant_id), 0), (SELECT pr.alert_below FROM product_variants pv JOIN products pr ON pr.id = pv.product_id WHERE pv.id = b.output_variant_id), 0)::float8 AS "alertBelow",
         coalesce((SELECT sum(p.qty) FROM production_plans p WHERE p.status IN ('planned','in_progress') AND (p.output_variant_id = b.output_variant_id OR (p.output_variant_id IS NULL AND p.bom_id = b.id))), 0)::float8 AS "openQty"
       FROM boms b WHERE b.active AND b.make_by = 'inhouse' AND EXISTS (SELECT 1 FROM product_variants pv JOIN products pr ON pr.id = pv.product_id WHERE pv.id = b.output_variant_id AND pr.track_stock) ORDER BY b.created_at DESC, b.id DESC LIMIT 500`);
    const need = rows.filter((r) => r.onHand <= 0 || (r.alertBelow > 0 && r.onHand < r.alertBelow));
    const ids = [...new Set(need.flatMap((r) => r.lines.map((l) => l.variantId).filter((x): x is string => !!x)))];
    const have = new Map((ids.length ? await this.db.q<{ id: string; n: number }>(HAVE, [ids]) : []).map((x) => [x.id, x.n]));
    const out: PlanSuggestion[] = [];
    for (const r of need) {
      const batch = r.outputQty > 0 ? r.outputQty : 1;
      const target = Math.max(r.alertBelow * 2, batch), gap = roundQty(target - Math.max(r.onHand, 0) - r.openQty);
      if (gap <= 0) continue;
      const suggestQty = roundQty(Math.ceil(roundQty(gap / batch)) * batch);
      const components = r.lines.map((l) => { const n = units((l.qty * suggestQty) / batch), h = l.variantId ? have.get(l.variantId) ?? -1 : -1; return { name: l.component, need: n, have: h, short: h >= 0 && h < n, linked: h >= 0, per: l.qty / batch }; });
      const linked = components.filter((c) => c.linked);
      out.push({ bomId: r.bomId, bomName: r.bomName, variantId: r.variantId, item: r.item, unit: r.unit, onHand: r.onHand, alertBelow: r.alertBelow, openQty: r.openQty, reason: r.onHand <= 0 ? "out" : "low", batchQty: batch, suggestQty,
        canMake: linked.length ? Math.floor(roundQty(Math.min(...linked.map((c) => (c.per > 0 ? c.have / c.per : Infinity))))) : null,
        components: components.map(({ name, need: n, have: h, short }) => ({ name, need: n, have: Math.max(h, 0), short })) });
    }
    return out.sort((a, b) => Number(b.reason === "out") - Number(a.reason === "out") || a.item.localeCompare(b.item));
  }
  /** A sales order's items against stock: what is still to be sent, what stock holds (after other open orders), what is short, and what is already being made. */
  async orderStock(orderId: string): Promise<OrderStock> {
    const o = await this.db.one<{ number: string; kind: string }>("SELECT number, kind FROM sales_docs WHERE id = $1", [orderId]);
    if (!o || o.kind !== "order") throw new BadRequestException("Unknown sales order");
    const lines = await this.db.q<{ variantId: string; label: string; pending: number }>(`SELECT l.variant_id AS "variantId", coalesce(${VARIANT("l.variant_id")}, '') AS label,
        (sum(l.qty) - coalesce((SELECT sum(il.qty) FROM sales_lines il JOIN sales_docs i ON i.id = il.doc_id WHERE i.parent_id = $1 AND i.kind = 'invoice' AND i.status <> 'cancelled' AND il.variant_id = l.variant_id), 0))::float8 AS pending
      FROM sales_lines l WHERE l.doc_id = $1 AND l.variant_id IS NOT NULL GROUP BY l.variant_id ORDER BY min(l.sort)`, [orderId]);
    const ids = lines.map((l) => l.variantId);
    const q = async (sql: string, args: unknown[]) => new Map((await this.db.q<{ v: string; n: number }>(sql, args)).map((x) => [x.v, x.n]));
    const have = ids.length ? await q(HAVE.replace("AS id", "AS v"), [ids]) : new Map<string, number>();
    const others = ids.length ? await q(`SELECT l.variant_id AS v, sum(l.qty - coalesce((SELECT sum(il.qty) FROM sales_lines il JOIN sales_docs i ON i.id = il.doc_id WHERE i.parent_id = x.id AND i.kind = 'invoice' AND i.status <> 'cancelled' AND il.variant_id = l.variant_id), 0))::float8 AS n
      FROM sales_lines l JOIN sales_docs x ON x.id = l.doc_id WHERE x.kind = 'order' AND x.status = 'confirmed' AND x.id <> $2 AND l.variant_id = ANY($1::uuid[]) GROUP BY l.variant_id`, [ids, orderId]) : new Map<string, number>();
    const plans = await this.db.q<{ id: string; number: string; status: string; qty: number; v: string | null; step: string }>(`SELECT p.id, p.number, p.status, p.qty::float8 AS qty, p.output_variant_id AS v, ${STEP_NOW} AS step FROM production_plans p WHERE p.sales_order_id = $1 AND p.status <> 'cancelled' ORDER BY p.created_at`, [orderId]);
    const boms = new Set((ids.length ? await this.db.q<{ v: string }>("SELECT DISTINCT output_variant_id AS v FROM boms WHERE active AND output_variant_id = ANY($1::uuid[])", [ids]) : []).map((x) => x.v));
    const purchaseOrders = await this.db.q<{ id: string; number: string; status: string; party: string }>("SELECT o.id, o.number, o.status, p.name AS party FROM purchase_orders o JOIN parties p ON p.id = o.party_id WHERE o.source_kind = 'sales_order' AND o.source_id = $1 ORDER BY o.created_at", [orderId]);
    const productionPlans = await this.db.q<{ id: string; number: string; status: string; qty: number; item: string }>("SELECT id, number, status, qty::float8 AS qty, item FROM production_plans WHERE sales_order_id = $1 AND status <> 'cancelled' ORDER BY created_at", [orderId]);
    return { number: o.number, purchaseOrders, productionPlans, lines: lines.filter((l) => l.pending > 0).map((l) => {
      const inStock = Math.max(0, have.get(l.variantId) ?? 0), free = Math.max(0, inStock - Math.max(0, others.get(l.variantId) ?? 0));
      const mine = plans.filter((p) => p.v === l.variantId), open = mine.filter((p) => p.status === "planned" || p.status === "in_progress").reduce((s, p) => s + p.qty, 0);
      const short = have.has(l.variantId) ? Math.max(0, roundQty(l.pending - free)) : 0; // not counted: never short
      return { variantId: l.variantId, label: l.label, pending: l.pending, inStock, short, inProduction: roundQty(open), toMake: Math.max(0, roundQty(short - open)), hasBom: boms.has(l.variantId), plans: mine.map((p) => ({ id: p.id, number: p.number, status: p.status, qty: p.qty, step: p.step })) };
    }) };
  }
  /** Start a production order for every item of a sales order that is short and not already being made. */
  async makeForOrder(teamId: string, userId: string, orderId: string): Promise<{ ids: string[]; purchaseOrders: { id: string; number: string; party: string }[]; noVendor: string[] }> {
    const st = await this.orderStock(orderId), made: string[] = [];
    for (const l of st.lines.filter((x) => x.toMake > 0)) {
      const bom = await this.db.one<{ id: string }>("SELECT id FROM boms WHERE active AND make_by = 'inhouse' AND output_variant_id = $1 ORDER BY created_at DESC LIMIT 1", [l.variantId]);
      if (!bom && await this.db.one("SELECT 1 FROM boms WHERE active AND make_by = 'jobwork' AND output_variant_id = $1", [l.variantId])) continue; // made outside: send it for job work
      made.push(await this.createPlan(teamId, userId, { item: l.label, bomId: bom?.id ?? null, qty: l.toMake, outputVariantId: l.variantId, salesOrderId: orderId, note: `For sales order ${st.number}` } as Parameters<ProductionService["createPlan"]>[2] & { item: string; qty: number; note: string; salesOrderId: string }));
    }
    if (!made.length) throw new ConflictException("Nothing to make here: nothing is short, it is already being made, or it is made by job work (send it for job work).");
    const bought = await this.buyMaterials(teamId, userId, { kind: "sales_order", id: orderId, label: `sales order ${st.number}` }, made);
    return { ids: made, ...bought };
  }

  // ---------- work centers and work orders ----------
  async workCenters(): Promise<WorkCenterRow[]> {
    const r = await this.db.q<Omit<WorkCenterRow, "people">>(`SELECT c.id, c.name, c.note, c.archived, coalesce((SELECT json_agg(json_build_object('id', e.id, 'name', e.name, 'hasPin', e.pin_hash IS NOT NULL) ORDER BY e.name) FROM employees e WHERE e.work_center_id = c.id AND e.active), '[]'::json) AS staff FROM work_centers c WHERE c.purged_at IS NULL ORDER BY c.archived, c.name LIMIT 200`);
    return r.map((c) => ({ ...c, people: c.staff.length }));
  }
  async createWorkCenter(teamId: string, userId: string, b: { name: string }): Promise<string> {
    if (await this.db.one("SELECT 1 FROM work_centers WHERE lower(name) = lower($1) AND NOT archived", [b.name])) throw new ConflictException("A work center with this name already exists");
    return insertRow(this.db, "work_centers", teamId, { ...b, createdBy: userId });
  }
  async updateWorkCenter(id: string, b: { name?: string }): Promise<void> {
    if (b.name && (await this.db.one("SELECT 1 FROM work_centers WHERE lower(name) = lower($1) AND id <> $2 AND NOT archived", [b.name, id]))) throw new ConflictException("A work center with this name already exists");
    await updateRow(this.db, "work_centers", id, b);
  }
  /** A production order gets one work order per step of its bill of materials; the first one is ready, the rest wait for the one before. */
  private async makeSteps(teamId: string, planId: string, ops: Step[]) {
    await this.db.q("DELETE FROM work_orders WHERE plan_id = $1", [planId]);
    let i = 0;
    for (const o of ops) {
      // The bill may name someone who has left since: the step then goes to the whole section.
      const jobPartyId = o.outside && o.jobPartyId && (await this.db.one("SELECT 1 FROM parties WHERE id = $1 AND NOT archived AND is_vendor", [o.jobPartyId])) ? o.jobPartyId : null;
      const assignedId = !o.outside && o.employeeId && (await this.db.one("SELECT 1 FROM employees WHERE id = $1 AND active", [o.employeeId])) ? o.employeeId : null;
      await insertRow(this.db, "work_orders", teamId, { planId, seq: i + 1, name: o.name, assignedId, instructions: o.instructions ?? "", files: o.files ?? [], workCenterId: o.outside ? null : o.workCenterId ?? null, minutes: o.minutes ?? 0, outside: !!o.outside, jobPartyId, jobRate: o.outside ? o.jobRate ?? 0 : 0, status: i === 0 ? "ready" : "waiting" });
      i++;
    }
  }
  private async workOrders(f: { plan?: string; center?: string | null; userId?: string }): Promise<WorkOrderRow[]> {
    const where = ["p.status <> 'cancelled'"], args: unknown[] = [];
    if (f.plan) { args.push(f.plan); where.push(`w.plan_id = $${args.length}`); }
    else where.push("(CASE WHEN w.status = 'done' THEN w.done_at > now() - interval '2 days' ELSE p.status <> 'done' END)"); // an order that ended early (all pieces spoiled) leaves its later steps undone
    if (f.center) { args.push(f.center); args.push(f.userId ?? null); where.push(`(w.work_center_id = $${args.length - 1} OR w.assigned_id IN (SELECT e.id FROM employees e WHERE e.user_id = $${args.length}))`); }
    const rows = await this.db.q<WorkOrderRow & { bomLines: Line[] | null; bomOut: number | null }>(
      `SELECT w.id, w.plan_id AS "planId", p.number AS "planNumber", p.status AS "planStatus", p.item, p.qty::float8 AS qty, coalesce(nullif(b.unit, ''), ${VARIANT_UNIT("p.output_variant_id")}) AS unit, coalesce(so.number, '') AS "orderNumber", coalesce(pt.name, '') AS customer,
              to_char(p.due_date, 'YYYY-MM-DD') AS "dueDate", w.seq, (SELECT count(*) FROM work_orders x WHERE x.plan_id = w.plan_id)::int AS steps, w.name, w.work_center_id AS "workCenterId", coalesce(c.name, '') AS "workCenter",
              round(w.minutes * p.qty / greatest(coalesce(p.lines_for, b.output_qty, p.qty), 0.001), 1)::float8 AS minutes, coalesce(p.lines, b.lines) AS "bomLines", (CASE WHEN p.lines IS NULL THEN b.output_qty ELSE p.lines_for END)::float8 AS "bomOut",
              coalesce((SELECT x.done_qty FROM work_orders x WHERE x.plan_id = w.plan_id AND x.seq < w.seq AND x.done_qty IS NOT NULL ORDER BY x.seq DESC LIMIT 1), p.qty)::float8 AS "inQty", w.done_qty::float8 AS "doneQty", w.reject_qty::float8 AS "rejectQty", w.note, w.worked_sec AS "workedSec", w.running_since AS "runningSince", w.status, w.started_at AS "startedAt", w.done_at AS "doneAt", coalesce(em.name, (SELECT e.name FROM employees e WHERE e.user_id = w.done_by LIMIT 1), '') AS "doneBy", w.employee_id AS "workerId", coalesce(em.name, '') AS worker, ea.id AS "assignedId", coalesce(ea.name, '') AS assigned, w.instructions, w.files, w.unread, w.outside, w.job_party_id AS "jobPartyId", coalesce((SELECT jp.name FROM parties jp WHERE jp.id = w.job_party_id), '') AS "jobParty", w.job_rate::float8 AS "jobRate"
         FROM work_orders w JOIN production_plans p ON p.id = w.plan_id LEFT JOIN boms b ON b.id = p.bom_id LEFT JOIN work_centers c ON c.id = w.work_center_id LEFT JOIN employees em ON em.id = w.employee_id LEFT JOIN employees ea ON ea.id = w.assigned_id AND ea.active
         LEFT JOIN sales_docs so ON so.id = p.sales_order_id LEFT JOIN parties pt ON pt.id = so.party_id
        WHERE ${where.join(" AND ")} ORDER BY p.due_date NULLS LAST, p.created_at, w.seq LIMIT 500`, args);
    // What a step uses: the materials that name this step, scaled to the quantity of the order. A material with no step belongs to the first one, where the order starts.
    const usesOf = (w: { seq: number; qty: number; bomLines: Line[] | null; bomOut: number | null }) => (w.bomLines ?? []).filter((l) => (l.step ?? 1) === w.seq).map((l) => ({ name: l.component, unit: l.unit, qty: units((l.qty * w.qty) / (w.bomOut || 1)) }));
    // Starting an order takes all its material, so its first step says what is not there.
    const jobs = await this.jobsOf(rows.filter((w) => w.outside).map((w) => w.id));
    const fresh = rows.filter((w) => w.planStatus === "planned" && w.status === "ready");
    const have = await this.onHand(fresh.flatMap((w) => (w.bomLines ?? []).map((l) => l.variantId)));
    return rows.map((r) => {
      const { bomLines, bomOut, ...w } = r;
      const need = new Map<string, { name: string; n: number }>();
      if (fresh.includes(r)) for (const l of bomLines ?? []) if (l.variantId) need.set(l.variantId, { name: l.component, n: (need.get(l.variantId)?.n ?? 0) + units((l.qty * w.qty) / (bomOut || 1)) });
      const sentOut = jobs.get(w.id) ?? [];
      return { ...w, jobs: sentOut, ...(w.outside && w.status === "done" ? { doneBy: [...new Set(sentOut.map((j) => j.party))].join(", ") } : {}), uses: usesOf(r), short: [...need].filter(([v, x]) => x.n > (have.get(v) ?? Infinity)).map(([, x]) => x.name) };
    });
  }
  /** What was sent to outside parties for these steps. */
  private async jobsOf(steps: string[]): Promise<Map<string, StepJob[]>> {
    const out = new Map<string, StepJob[]>();
    if (steps.length) for (const { step, ...j } of await this.db.q<Omit<StepJob, "left"> & { step: string }>(`SELECT j.work_order_id AS step, j.id, j.number, j.party_id AS "partyId", p.name AS party, j.sent_m::float8 AS sent, j.received_m::float8 AS good, j.wastage_m::float8 AS rejected, to_char(j.due_date, 'YYYY-MM-DD') AS "dueDate", j.job_charge::float8 AS charge,
        (SELECT count(*) FROM job_work_receipts x WHERE x.job_work_id = j.id)::int AS entries
      FROM job_works j JOIN parties p ON p.id = j.party_id WHERE j.work_order_id = ANY($1::uuid[]) AND j.cancelled_at IS NULL ORDER BY j.created_at, j.id`, [steps])) out.set(step, [...(out.get(step) ?? []), { ...j, left: roundQty(j.sent - j.good - j.rejected) }]);
    return out;
  }
  private async onHand(ids: (string | null | undefined)[]): Promise<Map<string, number>> {
    const v = [...new Set(ids.filter((x): x is string => !!x))];
    return new Map((v.length ? await this.db.q<{ id: string; n: number }>(HAVE, [v]) : []).map((x) => [x.id, x.n]));
  }
  /** The work center of the person logged in, when they work in one. */
  private async myCenter(userId: string): Promise<string | null> {
    return (await this.db.one<{ c: string }>("SELECT work_center_id AS c FROM employees WHERE user_id = $1 AND work_center_id IS NOT NULL AND active LIMIT 1", [userId]))?.c ?? null;
  }
  async shopFloor(userId: string): Promise<ShopFloor> {
    const mine = await this.myCenter(userId), all = await this.workCenters();
    return { mine, centers: all.filter((c) => !c.archived && (!mine || c.id === mine)), orders: await this.workOrders({ center: mine, userId }), noSteps: mine ? [] : await this.noSteps(), away: await this.awayNow() };
  }
  private noSteps(): Promise<ShopFloor["noSteps"]> {
    return this.db.q(`SELECT p.id, p.number, p.item, p.qty::float8 AS qty, coalesce(nullif(b.unit, ''), ${VARIANT_UNIT("p.output_variant_id")}) AS unit, to_char(p.due_date, 'YYYY-MM-DD') AS "dueDate", p.status = 'in_progress' AS started
      FROM production_plans p LEFT JOIN boms b ON b.id = p.bom_id WHERE p.status IN ('planned', 'in_progress') AND NOT EXISTS (SELECT 1 FROM work_orders w WHERE w.plan_id = p.id) ORDER BY p.due_date NULLS LAST, p.created_at LIMIT 200`);
  }
  private async awayNow(): Promise<ShopFloor["away"]> {
    const busy = new Set((await this.db.q<{ id: string }>("SELECT DISTINCT employee_id AS id FROM work_orders WHERE status = 'in_progress' AND running_since IS NOT NULL AND employee_id IS NOT NULL")).map((x) => x.id));
    return busy.size ? (await this.shopPeople()).filter((p) => busy.has(p.id) && p.today !== "here" && p.today !== "unknown").map(({ id, today }) => ({ id, today })) : [];
  }
  private async workOf(userId: string, id: string, finished = false) {
    const w = await this.db.one<{ id: string; name: string; outside: boolean; given: boolean; plan: string; seq: number; status: string; center: string | null; planStatus: string; worker: string | null; workerName: string | null }>("SELECT w.id, w.name, w.outside, coalesce((SELECT e.user_id = $2 FROM employees e WHERE e.id = w.assigned_id), false) AS given, w.employee_id AS worker, (SELECT e.name FROM employees e WHERE e.id = w.employee_id) AS \"workerName\", w.plan_id AS plan, w.seq, w.status, w.work_center_id AS center, p.status AS \"planStatus\" FROM work_orders w JOIN production_plans p ON p.id = w.plan_id WHERE w.id = $1 FOR UPDATE OF w", [id, userId]);
    if (!w) throw new BadRequestException("Unknown work order");
    if (w.planStatus === "cancelled" || (w.planStatus === "done" && !finished)) throw new ConflictException(w.planStatus === "done" ? "This order is already done" : "This order was cancelled");
    return w;
  }
  /** The login of a worker reaches only their own section, and what is given to them. */
  private async ownSection(userId: string, w: { center: string | null; given: boolean }) {
    const mine = await this.myCenter(userId);
    if (mine && w.center !== mine && !w.given) throw new ForbiddenException("This step belongs to another work center");
  }
  /** Who may do a step: the person it is given to; else the people of its section; when the section has nobody yet (or the step has none), everyone who works here. */
  async stepPeople(userId: string, id: string): Promise<StepPeople> {
    const w = await this.db.one<{ center: string | null; section: string | null; given: string | null }>("SELECT w.assigned_id AS given, w.work_center_id AS center, c.name AS section FROM work_orders w LEFT JOIN work_centers c ON c.id = w.work_center_id WHERE w.id = $1", [id]);
    if (!w) throw new BadRequestException("Unknown work order");
    const all = await this.db.q<StepPerson & { center: string | null; mine: boolean }>("SELECT id, name, pin_hash IS NOT NULL AS \"hasPin\", work_center_id AS center, coalesce(user_id = $1, false) AS mine FROM employees WHERE active ORDER BY name", [userId]);
    const own = w.center ? all.filter((e) => e.center === w.center) : [], given = all.filter((e) => e.id === w.given), may = given.length ? given : own.length ? own : all;
    return { section: w.section ?? "", people: may.map((e) => ({ id: e.id, name: e.name, hasPin: e.hasPin })), me: may.find((e) => e.mine)?.id ?? null };
  }
  /** Checks that this person may do this step, by their PIN. A wrong PIN is returned, not thrown, so the failed try is counted and the lock after five works. */
  async stepWorker(userId: string, id: string, x: { employeeId: string; pin: string }, what: "start" | "pause" | "done"): Promise<{ id: string } | { error: string }> {
    const w = await this.workOf(userId, id);
    await this.ownSection(userId, w);
    const no = await this.mayNot(userId, w, id, x.employeeId, what);
    return no ? { error: no } : this.hr.checkPin(x.employeeId, x.pin);
  }
  /** Why this person may not do this to the step, or nothing. */
  private async mayNot(userId: string, w: { outside: boolean; status: string; worker: string | null; workerName: string | null }, id: string, employeeId: string, what: "start" | "pause" | "done"): Promise<string | undefined> {
    if (w.outside) return "This step is done by an outside party. Send it and receive it on the production order.";
    const may = await this.stepPeople(userId, id);
    if (!may.people.some((p) => p.id === employeeId)) return may.people.length === 1 ? `This step is for ${may.people[0]!.name}` : `Only the people of ${may.section || "this company"} can do this step`;
    if (w.status === "in_progress" && w.worker && w.worker !== employeeId && what === "done") return `${w.workerName} is doing this step, so only they can finish it. To take it over, pause it and carry on with your PIN.`;
  }
  /** Everyone who can work on the shop floor, to pick a name from. */
  async shopPeople(): Promise<ShopPerson[]> {
    return this.db.q<ShopPerson>(`WITH ev AS (SELECT DISTINCT ON (employee_id) employee_id, kind FROM attendance_events WHERE day = current_date ORDER BY employee_id, at DESC),
      mk AS (SELECT employee_id, mark FROM attendance WHERE day = current_date), used AS (SELECT EXISTS (SELECT 1 FROM ev) OR EXISTS (SELECT 1 FROM mk) AS yes)
      SELECT e.id, e.name, e.pin_hash IS NOT NULL AS "hasPin", e.work_center_id AS "workCenterId",
             CASE WHEN ev.kind = 'out' THEN 'left' WHEN ev.kind IS NOT NULL THEN 'here'
                  WHEN mk.mark = 'L' OR EXISTS (SELECT 1 FROM leave_requests l WHERE l.employee_id = e.id AND l.status = 'approved' AND current_date BETWEEN l.from_date AND l.to_date) THEN 'leave'
                  WHEN mk.mark IN ('A', 'W') THEN 'absent' WHEN mk.mark IS NOT NULL THEN 'here' WHEN used.yes THEN 'not_in' ELSE 'unknown' END AS today
        FROM employees e CROSS JOIN used LEFT JOIN ev ON ev.employee_id = e.id LEFT JOIN mk ON mk.employee_id = e.id WHERE e.active ORDER BY e.name LIMIT 500`);
  }
  // ---------- the workers' own page, opened from a link ----------
  async floorLink(): Promise<FloorLinkInfo> { return { key: (await this.db.one<{ key: string }>("SELECT key FROM floor_links"))?.key ?? null }; }
  /** Makes the link, or replaces it: the old one stops at once. */
  async newFloorLink(teamId: string, userId: string): Promise<FloorLinkInfo> {
    const key = randomToken(24);
    await this.db.q("INSERT INTO floor_links (team_id, key, created_by) VALUES ($1, $2, $3) ON CONFLICT (team_id) DO UPDATE SET key = EXCLUDED.key, created_by = EXCLUDED.created_by, created_at = now()", [teamId, key, userId]);
    return { key };
  }
  async stopFloorLink(): Promise<void> { await this.db.q("DELETE FROM floor_links"); }
  async floorPage(): Promise<FloorPage> {
    const t = await this.db.one<{ name: string }>("SELECT name FROM teams WHERE id = app_tid()");
    return { team: t?.name ?? "", people: (await this.shopPeople()).filter((p) => p.hasPin).map(({ id, name }) => ({ id, name })) };
  }
  private async needPass(x: { employeeId: string; pass: string }) { if (!(await this.passOk(x.employeeId, x.pass))) throw new BadRequestException(SHOP_PASS_OVER); }
  /** The work of one person: given to them, or for their section and not given to anyone; and what they finished. Fields are picked one by one, so nothing about the customer or the sales order goes out. */
  async floorWork(x: { employeeId: string; pass: string }): Promise<FloorStep[]> {
    await this.needPass(x);
    const me = x.employeeId, staff = new Map((await this.workCenters()).map((c) => [c.id, c.staff]));
    const mine = (o: WorkOrderRow) => {
      if (o.outside) return false;
      if (o.status === "done") return o.workerId === me;
      if (o.assignedId) return o.assignedId === me;
      const s = (o.workCenterId && staff.get(o.workCenterId)) || [];
      return !s.length || s.some((p) => p.id === me);
    };
    return (await this.workOrders({})).filter(mine).map((o) => ({ id: o.id, planNumber: o.planNumber, item: o.item, unit: o.unit, dueDate: o.dueDate, seq: o.seq, steps: o.steps, name: o.name, workCenter: o.workCenter, minutes: o.minutes, uses: o.uses, inQty: o.inQty, doneQty: o.doneQty, rejectQty: o.rejectQty, workedSec: o.workedSec, runningSince: o.runningSince, short: o.short, status: o.status, doneAt: o.doneAt, workerId: o.workerId, worker: o.worker, instructions: o.instructions, files: o.files, unread: o.unread }));
  }
  /** The worker has read an instruction that was changed during the work. */
  async floorRead(x: { employeeId: string; pass: string }, id: string): Promise<{ ok: true }> {
    if (!(await this.floorWork(x)).some((o) => o.id === id)) throw new BadRequestException("Unknown work order");
    await this.db.q("UPDATE work_orders SET unread = false WHERE id = $1", [id]);
    return { ok: true };
  }
  /** A photo or PDF of a step this person can see. */
  async floorFile(x: { employeeId: string; pass: string }, fileId: string): Promise<{ name: string; mime: string; data: string }> {
    const ok = (await this.floorWork(x)).some((o) => o.files.some((f) => f.id === fileId));
    const a = ok ? await this.db.one<{ name: string; mime: string; data: Buffer }>("SELECT name, mime, data FROM attachments WHERE id = $1 AND kind = 'step'", [fileId]) : undefined;
    if (!a) throw new BadRequestException("This file is not there any more");
    return { name: a.name, mime: a.mime, data: a.data.toString("base64") };
  }
  async floorStep(teamId: string, userId: string, id: string, x: { employeeId: string; pass: string; goodQty?: number; note?: string }, what: "start" | "pause" | "done"): Promise<{ ok: true }> {
    await this.needPass(x);
    const no = await this.mayNot(userId, await this.workOf(userId, id), id, x.employeeId, what);
    if (no) throw new BadRequestException(no);
    if (what === "start") await this.startWork(teamId, userId, id, x.employeeId, null);
    else if (what === "pause") await this.pauseWork(teamId, userId, id, x.employeeId, null);
    else await this.doneWork(teamId, userId, id, x.employeeId, { goodQty: x.goodQty, note: x.note }, null);
    return { ok: true };
  }
  /** The PIN entered once: gives a pass that stands for it until the day is over, the PIN is changed or the person leaves. */
  async openShop(x: { employeeId: string; pin: string }): Promise<ShopPass | { error: string }> {
    const e = await this.hr.checkPin(x.employeeId, x.pin);
    if ("error" in e) return e;
    const until = Date.now() + PASS_MS;
    return { ...e, pass: `${until}.${await this.passSign(e.id, until)}` };
  }
  private async passSign(employeeId: string, until: number): Promise<string | null> {
    const e = await this.db.one<{ pin: string | null }>("SELECT pin_hash AS pin FROM employees WHERE id = $1 AND active", [employeeId]);
    return e?.pin ? createHmac("sha256", this.cfg.jwtSecret).update(`shop-floor:${employeeId}:${until}:${e.pin}`).digest("base64url") : null;
  }
  private async passOk(employeeId: string, pass: string): Promise<boolean> {
    const [until = "", sign = ""] = pass.split("."), n = Number(until);
    if (!(n > Date.now())) return false;
    const want = await this.passSign(employeeId, n);
    return !!want && safeEqual(sign, want);
  }
  /** Who does a step, its instructions and files: can change until the step is finished, also while the order is being made. */
  async setStep(id: string, b: { employeeId?: string | null; instructions?: string; files?: StepFile[]; outside?: boolean; jobPartyId?: string | null; jobRate?: number }): Promise<void> {
    const w = (await this.db.one<{ outside: boolean; status: string; instructions: string; files: StepFile[]; planStatus: string }>("SELECT w.outside, w.status, w.instructions, w.files, p.status AS \"planStatus\" FROM work_orders w JOIN production_plans p ON p.id = w.plan_id WHERE w.id = $1 FOR UPDATE OF w", [id]))!;
    if (w.status === "done" || w.planStatus === "done" || w.planStatus === "cancelled") throw new ConflictException("This step is already finished");
    const outside = b.outside ?? w.outside, moved = outside !== w.outside;
    if (moved && w.status === "in_progress") throw new ConflictException(w.outside ? "This step is already sent out. Undo it first." : "Someone has already started this step. Undo it first.");
    await this.stepDetails([b]);
    const ids = (f: StepFile[]) => f.map((x) => x.id).join();
    const changed = (b.instructions !== undefined && b.instructions !== w.instructions) || (b.files !== undefined && ids(b.files) !== ids(w.files));
    await updateRow(this.db, "work_orders", id, { assignedId: outside ? null : b.employeeId, instructions: b.instructions, files: b.files, outside: b.outside, ...(outside ? { jobPartyId: b.jobPartyId, jobRate: b.jobRate, ...(moved ? { workCenterId: null } : {}) } : moved ? { jobPartyId: null, jobRate: 0 } : {}), ...(changed && w.status === "in_progress" ? { unread: true } : {}) });
  }
  private async stepDetails(steps: { employeeId?: string | null; files?: StepFile[]; jobPartyId?: string | null }[]) {
    for (const o of steps) {
      if (o.jobPartyId) await this.party(o.jobPartyId);
      if (o.employeeId && !(await this.db.one("SELECT 1 FROM employees WHERE id = $1 AND active", [o.employeeId]))) throw new BadRequestException("The person chosen for a step no longer works here. Choose someone else.");
      for (const f of o.files ?? []) if (!(await this.db.one("SELECT 1 FROM attachments WHERE id = $1 AND kind = 'step'", [f.id]))) throw new BadRequestException(`The file ${f.name} was not found. Add it again.`);
    }
  }
  /** The first step started starts the order: its material comes out of stock. */
  private async startPlan(teamId: string, userId: string, plan: string, planStatus: string) {
    if (planStatus === "planned") await this.setStatus(teamId, userId, plan, "in_progress");
  }
  /** Writes who did what to a step in the activity log. `login` is null on the workers' own page, where nobody is logged in. */
  private async logStep(teamId: string, login: string | null, id: string, employeeId: string | null, did: string, more = "") {
    const w = await this.db.one<{ step: string; number: string; plan: string; who: string | null }>("SELECT w.name AS step, p.number, p.id AS plan, (SELECT e.name FROM employees e WHERE e.id = $2) AS who FROM work_orders w JOIN production_plans p ON p.id = w.plan_id WHERE w.id = $1", [id, employeeId]);
    if (w) await this.audit.log(teamId, login, did, "shop floor", w.plan, `${w.who ? `${w.who}: ` : ""}${w.step}, ${w.number}${more}`);
  }
  /** `login`: who is logged in, for the activity log; null on the workers' own page. */
  async startWork(teamId: string, userId: string, id: string, employeeId: string, login: string | null = userId): Promise<void> {
    const w = await this.workOf(userId, id);
    if (w.status === "waiting") throw new ConflictException("The step before this one is not done yet");
    if (w.status === "done") throw new ConflictException("This step is already done");
    if (w.status === "in_progress" && (await this.db.one("SELECT 1 FROM work_orders WHERE id = $1 AND running_since IS NOT NULL", [id]))) throw new ConflictException(`${w.workerName ?? "Someone"} is doing this step now`);
    // One person does one step at a time: what they were doing is paused. The lock makes two starts at the same moment wait for each other.
    await this.db.q("SELECT 1 FROM employees WHERE id = $1 FOR UPDATE", [employeeId]);
    for (const o of await this.db.q<{ id: string }>(`UPDATE work_orders SET worked_sec = ${WORKED}, running_since = NULL WHERE employee_id = $1 AND id <> $2 AND status = 'in_progress' AND running_since IS NOT NULL RETURNING id`, [employeeId, id])) await this.logStep(teamId, login, o.id, employeeId, "Paused", " (started another step)");
    await this.startPlan(teamId, userId, w.plan, w.planStatus);
    // Also carries on after a pause: the clock starts again.
    await this.db.q("UPDATE work_orders SET status = 'in_progress', started_at = coalesce(started_at, now()), running_since = now(), employee_id = $2, unread = false WHERE id = $1", [id, employeeId]);
    await this.logStep(teamId, login, id, employeeId, w.status === "ready" ? "Started" : "Carried on");
  }
  async pauseWork(teamId: string, userId: string, id: string, employeeId: string, login: string | null = userId): Promise<void> {
    const w = await this.workOf(userId, id);
    if (w.status !== "in_progress") throw new ConflictException("This step is not being done now");
    await this.db.q(`UPDATE work_orders SET worked_sec = ${WORKED}, running_since = NULL WHERE id = $1`, [id]);
    await this.logStep(teamId, login, id, employeeId, "Paused");
  }
  /** A step finished: how many came out good, the rest are rejected. The next step gets only the good ones; when there are none, the order ends here. */
  async doneWork(teamId: string, userId: string, id: string, employeeId: string, b: { goodQty?: number; note?: string } = {}, login: string | null = userId): Promise<void> {
    const w = await this.workOf(userId, id);
    if (w.status === "waiting") throw new ConflictException("The step before this one is not done yet");
    if (w.status === "done") return;
    const { inQty: came, unit } = (await this.workOrders({ plan: w.plan })).find((x) => x.id === id)!, good = b.goodQty ?? came, bad = badCount(good, came, unit);
    if (bad) throw new BadRequestException(bad);
    await this.startPlan(teamId, userId, w.plan, w.planStatus);
    await this.db.q(`UPDATE work_orders SET status = 'done', worked_sec = ${WORKED}, running_since = NULL, started_at = coalesce(started_at, now()), done_at = now(), done_by = $2, done_qty = $3, reject_qty = $4, note = $5, employee_id = $6, unread = false WHERE id = $1`, [id, userId, good, roundQty(came - good), b.note ?? "", employeeId]);
    await this.logStep(teamId, login, id, employeeId, "Finished", `, ${good} ${unit} good${good < came ? `, ${roundQty(came - good)} rejected` : ""}`);
    await this.passOn(teamId, userId, w.plan, good);
  }
  /** After a step: the next one opens with the good pieces, or the order is done. */
  private async passOn(teamId: string, userId: string, plan: string, good: number): Promise<void> {
    const next = good > 0 && await this.db.one<{ id: string }>("SELECT id FROM work_orders WHERE plan_id = $1 AND status = 'waiting' ORDER BY seq LIMIT 1", [plan]);
    if (next) await this.db.q("UPDATE work_orders SET status = 'ready' WHERE id = $1", [next.id]);
    else await this.setStatus(teamId, userId, plan, "done", { madeQty: good }); // the last step is done: the order is done and the good pieces come into stock
  }
  // ---------- steps done by an outside party ----------
  /** Sends a step (or a part of it) to the job worker: a job work with its own challan. The first step sent or started takes the material of the order out of stock. */
  async sendStep(teamId: string, userId: string, id: string, b: { partyId: string; qty?: number; rate?: number; dueDate?: string | null; vehicleNo?: string; note?: string }): Promise<string> {
    const w = await this.workOf(userId, id);
    if (!w.outside) throw new ConflictException("This step is done here. Change it to an outside party first.");
    if (w.status === "waiting") throw new ConflictException("The step before this one is not done yet");
    if (w.status === "done") throw new ConflictException("This step is already done");
    await this.party(b.partyId);
    const steps = await this.workOrders({ plan: w.plan }), o = steps.find((x) => x.id === id)!, left = roundQty(o.inQty - o.jobs.reduce((n, j) => n + j.sent, 0)), qty = b.qty ?? left;
    if (left <= 0) throw new ConflictException("All of it is already sent");
    if (qty > left) throw new BadRequestException(`Only ${left} ${o.unit} can be sent`);
    const bad = badCount(qty, left, o.unit);
    if (bad) throw new BadRequestException(bad);
    await this.startPlan(teamId, userId, w.plan, w.planStatus);
    const p = await this.plan(w.plan), recipe = await this.recipeOf(p), lines = recipe?.lines ?? [], ids = [...new Set(lines.map((l) => l.variantId).filter((v): v is string => !!v))];
    const info = new Map((ids.length ? await this.db.q<{ id: string; hsn: string; cost: number }>("SELECT v.id, p.hsn, p.cost::float8 AS cost FROM product_variants v JOIN products p ON p.id = v.product_id WHERE v.id = ANY($1::uuid[])", [ids]) : []).map((x) => [x.id, x]));
    const need = (l: Line) => (l.qty * p.qty) / (recipe!.output_qty || 1), rate = (l: Line) => r2((l.variantId && info.get(l.variantId)?.cost) || l.rate || 0);
    // On the challan: the material of this step, and from the second step on the pieces themselves, worth the material already in them.
    const extraItems = lines.filter((l) => (l.step ?? 1) === w.seq).map((l) => ({ item: l.component.slice(0, 80), hsn: (l.variantId && info.get(l.variantId)?.hsn) || "", qty: units((need(l) * qty) / o.inQty), unit: l.unit, rate: rate(l) })).filter((x) => x.qty > 0);
    const before = steps.filter((x) => x.seq < w.seq).pop(), item = before ? `${o.item}, after ${before.name}` : extraItems.length ? `Material for ${o.item} (listed below)` : o.item;
    const itemValue = before ? r2((lines.filter((l) => (l.step ?? 1) < w.seq).reduce((n, l) => n + need(l) * rate(l), 0) * qty) / o.inQty) : 0;
    const number = await nextNumber(this.db, "job_works", "JW", teamId), challanNo = await this.company.next("challan", "gst");
    const job = await insertRow(this.db, "job_works", teamId, { partyId: b.partyId, workType: w.name.slice(0, 60), sentM: qty, dueDate: b.dueDate ?? null, note: b.note ?? "", vehicleNo: (b.vehicleNo ?? "").toUpperCase(), number, challanNo, createdBy: userId, extraItems, outputVariantId: p.out, planId: w.plan, workOrderId: id, itemLabel: item, itemUnit: o.unit, itemValue, rate: b.rate ?? o.jobRate });
    await this.db.q("UPDATE work_orders SET status = 'in_progress', started_at = coalesce(started_at, now()), job_party_id = $2, job_rate = $3 WHERE id = $1", [id, b.partyId, b.rate ?? o.jobRate]);
    await this.logStep(teamId, userId, id, null, "Sent out", `, ${qty} ${o.unit}, ${number}`);
    return job;
  }
  /** The step a job is for, held so that two people cannot change it at once. Nothing when the job is not a step, or its order was cancelled. */
  private async stepOfJob(userId: string, jobId: string) {
    const j = await this.db.one<{ step: string }>("SELECT j.work_order_id AS step FROM job_works j JOIN work_orders w ON w.id = j.work_order_id JOIN production_plans p ON p.id = w.plan_id WHERE j.id = $1 AND p.status <> 'cancelled'", [jobId]);
    return j ? this.workOf(userId, j.step, true) : null;
  }
  private checkStepLot(cur: { sent: number; rec: number; unit: string }, lost: number, b: { receivedM: number; wastageM: number; pieces: number; returnedQty: number }) {
    if (b.pieces > 0 || b.returnedQty > 0) throw new BadRequestException("This job is a step of a production order: enter only the good and the rejected quantity");
    const left = roundQty(cur.sent - cur.rec - lost), now = roundQty(b.receivedM + b.wastageM);
    if (now > left) throw new BadRequestException(left > 0 ? `Only ${left} ${cur.unit} is still with the party` : "Everything is already back. Only a charge can be added.");
    const bad = badCount(b.receivedM, left, cur.unit) ?? badCount(b.wastageM, left, cur.unit);
    if (bad) throw new BadRequestException(bad);
  }
  /** Something came back for a step. When all of it was sent and nothing is left outside, the step is done. */
  private async afterLot(teamId: string, userId: string, w: { id: string; plan: string; status: string; planStatus: string }, did: string, charge: number) {
    await this.logStep(teamId, userId, w.id, null, "Received back", `, ${did}`);
    if (w.status === "done") { if (w.planStatus === "done") await this.lateCharge(w.plan, charge); return; }
    const o = (await this.workOrders({ plan: w.plan })).find((x) => x.id === w.id)!, sum = (k: "sent" | "good" | "left") => roundQty(o.jobs.reduce((n, j) => n + j[k], 0));
    if (sum("sent") < o.inQty || sum("left") > 0) return;
    await this.db.q("UPDATE work_orders SET status = 'done', done_at = now(), done_by = $2, done_qty = $3, reject_qty = $4, unread = false WHERE id = $1", [w.id, userId, sum("good"), roundQty(o.inQty - sum("good"))]);
    await this.passOn(teamId, userId, w.plan, sum("good"));
  }
  /** The bill of the job worker came after the order was finished: what is still in stock of it costs that much more. */
  private async lateCharge(planId: string, charge: number) {
    if (charge) await this.db.q(`UPDATE products pr SET cost = round(greatest(0, pr.cost + ($2::numeric / coalesce(p.made_qty, p.qty)) * least(h.n, coalesce(p.made_qty, p.qty)) / h.n), 2)
      FROM production_plans p JOIN product_variants v ON v.id = p.output_variant_id, LATERAL (SELECT coalesce(sum(l.qty), 0) AS n FROM stock_levels l JOIN product_variants x ON x.id = l.variant_id WHERE x.product_id = v.product_id) h
      WHERE p.id = $1 AND pr.id = v.product_id AND h.n > 0 AND coalesce(p.made_qty, p.qty) > 0`, [planId, charge]);
  }
  private async notPassed(w: { plan: string; seq: number }) {
    if (await this.db.one("SELECT 1 FROM work_orders WHERE plan_id = $1 AND seq > $2 AND status IN ('in_progress', 'done')", [w.plan, w.seq])) throw new ConflictException("The next step has already started, so this one cannot be undone");
  }
  /** A lot of an outside step was taken back: the step is open again, and ready to send when nothing of it is out any more. */
  private async reopenOutside(teamId: string, userId: string, w: { id: string; plan: string; seq: number; planStatus: string }) {
    await this.db.q("UPDATE work_orders SET status = 'waiting' WHERE plan_id = $1 AND seq > $2", [w.plan, w.seq]);
    if (w.planStatus === "done") await this.setStatus(teamId, userId, w.plan, "in_progress", {}, true);
    const out = await this.db.one("SELECT 1 FROM job_works WHERE work_order_id = $1 AND cancelled_at IS NULL", [w.id]);
    await this.db.q(out ? "UPDATE work_orders SET status = 'in_progress', done_at = NULL, done_by = NULL, done_qty = NULL, reject_qty = 0 WHERE id = $1" : `UPDATE work_orders SET status = 'ready', ${RESET} WHERE id = $1`, [w.id]);
  }
  /** Undo on an outside step: the last thing entered as come back is taken off (with its charge); when there is none, the last sending is cancelled. */
  private async undoOutside(teamId: string, userId: string, w: { id: string; plan: string; seq: number; planStatus: string }) {
    const r = await this.db.one<{ id: string; job: string; number: string; good: number; bad: number; charge: number; bill: string | null }>(`SELECT x.id, j.id AS job, j.number, x.received_m::float8 AS good, x.wastage_m::float8 AS bad, x.job_charge::float8 AS charge, x.opening_bill_id AS bill
      FROM job_work_receipts x JOIN job_works j ON j.id = x.job_work_id WHERE j.work_order_id = $1 AND j.cancelled_at IS NULL ORDER BY x.created_at DESC, x.id DESC LIMIT 1`, [w.id]);
    if (!r) {
      const j = await this.db.one<{ id: string }>("SELECT id FROM job_works WHERE work_order_id = $1 AND cancelled_at IS NULL ORDER BY created_at DESC, id DESC LIMIT 1", [w.id]);
      if (!j) throw new ConflictException("This step is not sent yet");
      return this.cancelJobWork(teamId, userId, j.id, "Sending undone on the production order");
    }
    const goods = r.good + r.bad > 0;
    if (goods) await this.notPassed(w);
    if (r.bill) {
      if (await this.db.one("SELECT 1 FROM payment_allocations WHERE opening_id = $1 LIMIT 1", [r.bill])) throw new ConflictException(`The job charge of ${r.number} has already been paid to the supplier. Cancel that payment first.`);
      await this.db.q("UPDATE job_work_receipts SET opening_bill_id = NULL WHERE id = $1", [r.id]);
      await this.db.q("DELETE FROM opening_bills WHERE id = $1", [r.bill]);
    }
    await this.db.q("DELETE FROM job_work_receipts WHERE id = $1", [r.id]);
    await this.db.q("UPDATE job_works SET received_m = received_m - $2, wastage_m = wastage_m - $3, job_charge = job_charge - $4 WHERE id = $1", [r.job, r.good, r.bad, r.charge]);
    if (goods) await this.reopenOutside(teamId, userId, w);
    else if (w.planStatus === "done") await this.lateCharge(w.plan, -r.charge);
    await this.logStep(teamId, userId, w.id, null, "Receiving undone", `, ${r.number}`);
  }
  /** An order does not go back, or away, while its goods are with an outside party. */
  private async noneOutside(planId: string, all: boolean) {
    const j = await this.db.one<{ number: string; party: string; work: string; out: boolean }>(`SELECT j.number, p.name AS party, j.work_type AS work, j.sent_m > j.received_m + j.wastage_m AS out FROM job_works j JOIN parties p ON p.id = j.party_id JOIN work_orders w ON w.id = j.work_order_id
      WHERE w.plan_id = $1 AND j.cancelled_at IS NULL AND ($2 OR j.sent_m > j.received_m + j.wastage_m) ORDER BY j.created_at DESC LIMIT 1`, [planId, all]);
    if (j) throw new ConflictException(j.out ? `Goods of this order are with ${j.party} for ${j.work} (${j.number}). Receive them, or cancel that job work, first.` : `${j.work} was done by ${j.party} (${j.number}). Undo that step, or cancel that job work, first.`);
  }
  /**
   * Pressed by mistake, as long as the next step has not started. A step being done is ready again, from zero. A finished one is open again and keeps its person and time,
   * so only the count is entered anew; when it had finished the order, the finished pieces leave stock and the other steps stay as they are.
   */
  async undoWork(teamId: string, userId: string, id: string): Promise<void> {
    const w = await this.workOf(userId, id, true);
    await this.ownSection(userId, w);
    if (w.status !== "done" && w.status !== "in_progress") throw new ConflictException("This step has not started");
    if (w.outside) return this.undoOutside(teamId, userId, w);
    if (await this.db.one("SELECT 1 FROM work_orders WHERE plan_id = $1 AND seq > $2 AND status IN ('in_progress', 'done')", [w.plan, w.seq])) throw new ConflictException("The next step has already started, so this one cannot be undone");
    await this.db.q(`UPDATE work_orders SET status = 'waiting' WHERE plan_id = $1 AND seq > $2`, [w.plan, w.seq]);
    if (w.planStatus === "done") await this.setStatus(teamId, userId, w.plan, "in_progress", {}, true);
    if (w.status === "done") await this.db.q("UPDATE work_orders SET status = 'in_progress', done_at = NULL, done_by = NULL, done_qty = NULL, reject_qty = 0, running_since = NULL WHERE id = $1", [id]);
    else await this.db.q(`UPDATE work_orders SET status = 'ready', ${RESET} WHERE id = $1`, [id]);
    await this.logStep(teamId, userId, id, null, w.status === "done" ? "Opened again" : "Put back to not started");
  }
  private async bom(id: string | null | undefined) {
    if (!id) return;
    if (!(await this.db.one("SELECT 1 FROM boms WHERE id = $1", [id]))) throw new BadRequestException("Unknown bill of materials");
  }
  private dates(s: string | null | undefined, d: string | null | undefined) { if (s && d && d < s) throw new BadRequestException("The due date is before the start date"); }
  async createPlan(teamId: string, userId: string, b: { bomId?: string | null; status?: string; startDate?: string | null; dueDate?: string | null; godownId?: string | null; outputVariantId?: string | null; salesOrderId?: string | null; lines?: Line[]; operations?: Step[]; saveBom?: boolean }) {
    const { saveBom, operations, ...rest } = b as typeof b & { item: string; qty: number };
    if (b.salesOrderId && !(await this.db.one("SELECT 1 FROM sales_docs WHERE id = $1 AND kind = 'order' AND status = 'confirmed'", [b.salesOrderId]))) throw new BadRequestException("Unknown or closed sales order");
    if (b.status === "cancelled") throw new BadRequestException("A new plan cannot start as cancelled. Make it, then cancel it from the list and say why.");
    await this.bom(b.bomId); await this.variant(b.outputVariantId); await this.godown(b.godownId); this.dates(b.startDate, b.dueDate);
    await this.bomVariants({ lines: b.lines, operations });
    if (saveBom && !b.bomId) {
      if (!b.outputVariantId || !b.lines?.length) throw new BadRequestException("To keep a bill of materials, choose the product and add at least one material");
      const unit = (await this.db.one<{ unit: string | null }>(`SELECT ${VARIANT_UNIT("$1::uuid")} AS unit`, [b.outputVariantId]))?.unit ?? "pcs";
      rest.bomId = await this.createBom(teamId, userId, { name: rest.item, outputQty: rest.qty, unit, outputVariantId: b.outputVariantId, lines: b.lines, operations: operations ?? [] } as Parameters<ProductionService["createBom"]>[2]);
    }
    const own = await this.ownCopy(rest.bomId ?? null, rest.qty, b.lines, operations);
    const id = await insertRow(this.db, "production_plans", teamId, { ...rest, lines: own.lines, linesFor: own.linesFor, status: b.status === "done" ? "planned" : b.status, number: await nextNumber(this.db, "production_plans", "PP", teamId), createdBy: userId });
    if (own.steps.length && (b.status === "done" || b.status === "in_progress")) throw new ConflictException(BY_STEPS);
    await this.makeSteps(teamId, id, own.steps);
    if (b.status === "done") await this.setStatus(teamId, userId, id, "done");
    else if (b.status === "in_progress") await this.issueStock(userId, id);
    return id;
  }
  /** The order's own materials and steps: what was typed on it, else a copy of its bill of materials. Both are written for `linesFor` pieces. */
  private async ownCopy(bomId: string | null, qty: number, lines?: Line[], steps?: Step[]): Promise<{ lines: Line[]; linesFor: number; steps: Step[] }> {
    const b = bomId ? await this.db.one<{ n: number; lines: Line[]; operations: Step[]; by: string; work: string; party: string | null }>("SELECT output_qty::float8 AS n, lines, operations, make_by AS by, work_type AS work, job_party_id AS party FROM boms WHERE id = $1", [bomId]) : undefined;
    // A product made wholly outside is one step, done by its usual party.
    if (b) b.operations = b.by === "jobwork" && !b.operations.length ? [{ name: b.work || "Job work", outside: true, jobPartyId: b.party }] : noNames(b.operations) ?? [];
    const per = b && b.n > 0 ? b.n : qty;
    if (!lines && !steps) return { lines: b?.lines ?? [], linesFor: per, steps: b?.operations ?? [] };
    const scale = (n: number) => roundQty((n * qty) / per);
    return { linesFor: qty, lines: lines ?? (b?.lines ?? []).map((l) => ({ ...l, qty: scale(l.qty) })), steps: steps ?? (b?.operations ?? []).map((o) => ({ ...o, minutes: scale(o.minutes ?? 0) })) };
  }
  /** Starting a plan (In progress) takes the BOM components out of stock at once, so material that is being cut cannot be sold twice. Marking it Done then only adds the finished goods; reopening, cancelling or deleting puts everything back. */
  private async plan(id: string) {
    return (await this.db.one<{ number: string; qty: number; bom_id: string | null; godown_id: string | null; out: string | null; doc: string | null; issue: string | null; lines: Line[] | null; lines_for: number | null; made: number | null }>("SELECT number, lines, lines_for::float8 AS lines_for, made_qty::float8 AS made, qty::float8 AS qty, bom_id, godown_id, output_variant_id AS out, stock_doc_id AS doc, issue_doc_id AS issue FROM production_plans WHERE id = $1", [id]))!;
  }
  /** What an order uses: its own copy, or (orders made before it had one) its bill of materials. */
  private async recipeOf(p: { bom_id: string | null; lines: Line[] | null; lines_for: number | null }) {
    const bom = await this.bomOf(p.bom_id);
    return p.lines ? { output_qty: p.lines_for || 1, lines: p.lines, out: bom?.out ?? null } : bom;
  }
  private async bomOf(bomId: string | null): Promise<{ output_qty: number; lines: Line[]; out: string | null } | null> {
    return bomId ? (await this.db.one<{ output_qty: number; lines: Line[]; out: string | null }>("SELECT output_qty::float8 AS output_qty, lines, output_variant_id AS out FROM boms WHERE id = $1", [bomId])) ?? null : null;
  }
  private materialLines(p: { qty: number }, bom: { output_qty: number; lines: { qty: number; variantId?: string | null }[] } | null | undefined) {
    const lines: { variantId: string; qty: number }[] = [];
    for (const l of bom?.lines ?? []) if (l.variantId) lines.push({ variantId: l.variantId, qty: -units((l.qty * p.qty) / bom!.output_qty) });
    return lines;
  }
  private async cost(lines: { variantId: string; qty: number }[], out: string | null, qty: number, more: number) {
    if (!out) return;
    let cost = more; for (const l of lines) if (l.qty < 0) cost += -l.qty * (await this.unitCost(l.variantId));
    await this.addCost(out, units(qty), r2(cost)); // the finished item costs what its components cost, and what outside parties charged
  }
  /** Idempotent: a plan whose material is already out does nothing. */
  private async issueStock(userId: string, id: string) {
    const p = await this.plan(id);
    if (p.issue || p.doc) return;
    const lines = this.materialLines(p, await this.recipeOf(p));
    if (!lines.length) return;
    const godown = p.godown_id ?? await this.defaultGodown(lines[0]!.variantId);
    const doc = await this.stock.postMoves("production", userId, godown, lines, `Material for production ${p.number}`);
    await this.db.q("UPDATE production_plans SET issue_doc_id = $2, godown_id = $3 WHERE id = $1", [id, doc, godown]);
  }
  private async returnIssue(userId: string, id: string, why: string) {
    const p = await this.plan(id);
    if (!p.issue) return;
    await this.stock.reverseDoc(p.issue, userId, `${why}, ${p.number}`);
    await this.db.q("UPDATE production_plans SET issue_doc_id = NULL WHERE id = $1", [id]);
  }
  /** Marking a plan Done adds the finished goods; the components go out now unless starting the plan already took them. */
  private async makeStock(userId: string, id: string) {
    const p = await this.plan(id);
    if (p.doc) return;
    const bom = await this.recipeOf(p), made = p.made ?? p.qty;
    const out = p.out ?? bom?.out ?? null;
    const mat = this.materialLines(p, bom);
    const lines = p.issue ? [] : [...mat];
    if (!mat.length && !out) return; // nothing is linked to stock: the plan is only a record
    if (out && made > 0) lines.push({ variantId: out, qty: units(made) }); // all spoiled: the material is used up and nothing comes in
    if (!lines.length) return;
    const godown = p.godown_id ?? await this.defaultGodown(mat[0]?.variantId);
    await this.cost(mat, out, made, (await this.db.one<{ n: number }>("SELECT coalesce(sum(job_charge), 0)::float8 AS n FROM job_works WHERE plan_id = $1 AND cancelled_at IS NULL", [id]))!.n); // rejected pieces make the good ones cost more
    const doc = await this.stock.postMoves("production", userId, godown, lines, `Production ${p.number}`);
    await this.db.q("UPDATE production_plans SET stock_doc_id = $2, godown_id = $3 WHERE id = $1", [id, doc, godown]);
  }
  private async unmakeStock(userId: string, id: string, why: string) {
    const p = await this.plan(id);
    if (!p.doc) return;
    await this.stock.reverseDoc(p.doc, userId, `${why}, ${p.number}`);
    await this.db.q("UPDATE production_plans SET stock_doc_id = NULL WHERE id = $1", [id]);
  }
  private async setStatus(_teamId: string, userId: string, id: string, status: string, patch: { madeQty?: number | null; [k: string]: unknown } = {}, keepSteps = false) {
    const cur = (await this.db.one<{ status: string }>("SELECT status FROM production_plans WHERE id = $1 FOR UPDATE", [id]))!;
    const why = status === "cancelled" ? "Plan cancelled" : "Plan reopened";
    if (status === "planned" || status === "cancelled") await this.noneOutside(id, status === "planned");
    if (cur.status === "done" && status !== "done") await this.unmakeStock(userId, id, why);
    // Material stays out only while the plan is in progress or done.
    if (status === "planned" || status === "cancelled") await this.returnIssue(userId, id, why);
    // Finished in one go after some steps: the pieces already rejected do not come into stock.
    if (status === "done" && cur.status !== "done" && !("madeQty" in patch)) patch = { ...patch, madeQty: (await this.db.one<{ n: number }>("SELECT done_qty::float8 AS n FROM work_orders WHERE plan_id = $1 AND done_qty IS NOT NULL ORDER BY seq DESC LIMIT 1", [id]))?.n ?? null };
    await updateRow(this.db, "production_plans", id, { ...(status === "done" ? {} : { madeQty: null }), ...patch, status });
    if (status === "in_progress" && cur.status !== "in_progress") await this.issueStock(userId, id);
    if (status === "done" && cur.status !== "done") await this.makeStock(userId, id);
    // The steps follow the order: done when it is done, back to the first step when it is reopened.
    if (keepSteps) return;
    if (status === "done" && patch.madeQty === 0) return; // it ended at the step where all were spoiled: the later ones were never done
    if (status === "done") await this.db.q(`UPDATE work_orders SET status = 'done', worked_sec = ${WORKED}, running_since = NULL, done_at = coalesce(done_at, now()), done_by = coalesce(done_by, $2) WHERE plan_id = $1 AND status <> 'done'`, [id, userId]);
    else if (status === "planned" || (cur.status === "done" && status !== "cancelled")) await this.db.q(`UPDATE work_orders w SET status = CASE WHEN w.seq = (SELECT min(x.seq) FROM work_orders x WHERE x.plan_id = w.plan_id) THEN 'ready' ELSE 'waiting' END, ${RESET} WHERE w.plan_id = $1`, [id]);
    else if (status === "cancelled") await this.db.q(`UPDATE work_orders SET worked_sec = ${WORKED}, running_since = NULL WHERE plan_id = $1`, [id]);
  }
  async updatePlan(teamId: string, userId: string, id: string, b: { bomId?: string | null; status?: string; startDate?: string | null; dueDate?: string | null; godownId?: string | null; outputVariantId?: string | null; qty?: number; lines?: Line[]; operations?: Step[]; madeQty?: number }) {
    const cur = (await this.db.one<{ status: string; s: string | null; d: string | null; qty: number; bom: string | null; godown: string | null; out: string | null }>("SELECT status, to_char(start_date,'YYYY-MM-DD') AS s, to_char(due_date,'YYYY-MM-DD') AS d, qty::float8 AS qty, bom_id AS bom, godown_id AS godown, output_variant_id AS out FROM production_plans WHERE id = $1 FOR UPDATE", [id]))!;
    await this.bom(b.bomId); await this.variant(b.outputVariantId); await this.godown(b.godownId);
    this.dates(b.startDate !== undefined ? b.startDate : cur.s, b.dueDate !== undefined ? b.dueDate : cur.d);
    const next = b.status ?? cur.status;
    const recipe = !!b.lines || !!b.operations || (b.bomId !== undefined && b.bomId !== cur.bom);
    if (recipe && cur.status !== "planned") throw new ConflictException("Materials and steps can be changed only while the order is Planned. Move it back to Planned first.");
    // An order with steps moves only by its steps, each with the PIN of the person doing it.
    if (next !== cur.status && (next === "in_progress" || next === "done") && (b.operations?.length || (!b.operations && (await this.db.one("SELECT 1 FROM work_orders WHERE plan_id = $1", [id]))))) throw new ConflictException(BY_STEPS);
    if (b.madeQty !== undefined) {
      if (next !== "done" || cur.status === "done") throw new BadRequestException("The number made is given when the order is marked done");
      if (b.madeQty > (b.qty ?? cur.qty)) throw new BadRequestException("More were made than the order says. Change the quantity of the order first.");
      const bad = badCount(b.madeQty, b.qty ?? cur.qty, (await this.planDetail(id)).unit);
      if (bad) throw new BadRequestException(bad);
    }
    if ((cur.status === "done" || cur.status === "in_progress") && next === cur.status && ((b.qty !== undefined && b.qty !== cur.qty) || (b.bomId !== undefined && b.bomId !== cur.bom) || (b.godownId !== undefined && b.godownId !== cur.godown) || (b.outputVariantId !== undefined && b.outputVariantId !== cur.out)))
      throw new ConflictException(cur.status === "done" ? "This plan is done and its stock is posted. Reopen it before changing the quantity, BOM or godown." : "The material for this plan is already out of stock. Move it back to Planned before changing the quantity, BOM or godown.");
    const rest: Record<string, unknown> = { ...b };
    delete rest.status; delete rest.operations;
    if (recipe) {
      await this.bomVariants({ lines: b.lines, operations: b.operations });
      const bomId = b.bomId !== undefined ? b.bomId : cur.bom, newQty = b.qty ?? cur.qty;
      let { lines, operations } = b;
      // Only one of the two was sent: the other stays as it is on the order, not as it is on the bill today.
      if (b.bomId === undefined || b.bomId === cur.bom) {
        const d = await this.planDetail(id), f = newQty / cur.qty;
        lines ??= d.lines.map((l) => ({ ...l, qty: roundQty(l.qty * f) }));
        operations ??= d.steps.map((w) => ({ name: w.name, workCenterId: w.workCenterId, minutes: roundQty(w.minutes * f), employeeId: w.assignedId, instructions: w.instructions, files: w.files, outside: w.outside, jobPartyId: w.jobPartyId, jobRate: w.jobRate }));
      }
      const own = await this.ownCopy(bomId, newQty, lines, operations);
      rest.lines = own.lines; rest.linesFor = own.linesFor;
      await this.makeSteps(teamId, id, own.steps);
    }
    await this.setStatus(teamId, userId, id, next, rest);
  }
  /** Draft purchase orders, one per vendor, for the material this order is short of. */
  async buyForPlan(teamId: string, userId: string, id: string) {
    const p = await this.plan(id);
    if (p.issue || p.doc) throw new ConflictException("The material for this order is already out of stock");
    if ((await this.buying("production", id)).some((o) => o.status !== "cancelled")) throw new ConflictException("A purchase order for this order's material already exists");
    const r = await this.buyMaterials(teamId, userId, { kind: "production", id, label: `production ${p.number}` }, [id]);
    if (!r.purchaseOrders.length) throw new ConflictException(r.noVendor.length ? `Choose the usual supplier first, in the product: ${r.noVendor.join(", ")}` : "Nothing is short");
    return r;
  }
  async cancelPlan(teamId: string, userId: string, id: string, reason: string) {
    const cur = (await this.db.one<{ status: string }>("SELECT status FROM production_plans WHERE id = $1 FOR UPDATE", [id]))!;
    if (cur.status === "cancelled") throw new ConflictException("Already cancelled");
    await this.setStatus(teamId, userId, id, "cancelled", { cancelReason: reason });
    await this.audit.log(teamId, userId, "cancel", "production_plan", id, reason);
  }
  /** Production not finished yet that was made for these sales orders. */
  openFor(orderIds: string[]): Promise<OpenProduction[]> {
    return this.db.q<OpenProduction>(`SELECT p.id, p.number, p.item, p.status, ${STEP_NOW} AS step FROM production_plans p WHERE p.sales_order_id = ANY($1::uuid[]) AND p.status IN ('planned', 'in_progress') ORDER BY p.created_at`, [orderIds]);
  }
  /** The sales order was cancelled: its unfinished production stops and the material goes back to stock. */
  async cancelFor(teamId: string, userId: string, orderIds: string[], reason: string): Promise<void> {
    for (const p of await this.openFor(orderIds)) await this.cancelPlan(teamId, userId, p.id, `Sales order cancelled${reason.trim() ? `: ${reason.trim()}` : ""}`.slice(0, 300));
  }
  async deletePlan(teamId: string, userId: string, id: string, reason: string) {
    const cur = (await this.db.one<{ number: string; status: string; item: string }>("SELECT number, status, item FROM production_plans WHERE id = $1 FOR UPDATE", [id]))!;
    await this.noneOutside(id, false);
    await this.unmakeStock(userId, id, "Plan deleted");
    await this.returnIssue(userId, id, "Plan deleted");
    await this.archive.keep("plan", "production_plans", id, "production", `${cur.number}, ${cur.item}`, reason);
    await this.db.q("DELETE FROM production_plans WHERE id = $1", [id]);
    await this.audit.log(teamId, userId, "delete", "production_plan", id, `${cur.number}: ${reason}`);
  }
}
