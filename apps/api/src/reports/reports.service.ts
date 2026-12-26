import { ForbiddenException, Inject, Injectable, NotFoundException } from "@nestjs/common";
import { r2, matchGstr2b, type Gstr2bBill, type Gstr2bResult, type Gstr2bRow, type DashboardData, type DashboardExtra, type LedgerGroup, type LedgerTotals, type CashFlow, type CashFlowLine, type ProfitLoss, type Register, type RegisterRow, type SalesByDesignColour, type SalesByRow, type StockByCategory, type StockSummaryDesign } from "@dhagabook/shared";
import { signImage } from "../catalog/images";
import { CONFIG, type AppConfig } from "../config";
import { ReportsGstService } from "../gst/reports-gst.service";
import { ArchiveService } from "../archive/archive.service";
import { Db } from "../db/db.service";
import { PaymentsService } from "../payments/payments.service";
import { HrService } from "../hr/hr.service";
import { COUNTED } from "../stock/stock.service";
import { istToday } from "../today";
import { outstanding, outstandingByParty } from "../parties/outstanding";

export type BookSel = "gst" | "ch" | "both";
const SIGN = `CASE WHEN d.kind = 'invoice' THEN 1 ELSE -1 END`;

@Injectable()
export class ReportsService {
  constructor(private readonly db: Db, private readonly archive: ArchiveService, private readonly pay: PaymentsService, private readonly hr: HrService, private readonly gstr: ReportsGstService, @Inject(CONFIG) private readonly cfg: AppConfig) {}
  private imageUrl = (id: string) => `/img/${id}/thumb?s=${signImage(this.cfg.jwtSecret, id)}`;

  /** CH needs the CH right. "Both" for a member without it simply means GST (the database hides CH rows). */
  private book(b: BookSel, ch: boolean): string | null {
    if (b === "ch" && !ch) throw new ForbiddenException("The CH book needs the CH right");
    return b === "both" ? null : b;
  }

  async dashboard(book: BookSel, ch: boolean, today: string): Promise<DashboardData & DashboardExtra> {
    const bk = this.book(book, ch);
    const month = `${today.slice(0, 7)}-01`;
    const sales = async (from: string, to: string) => (await this.db.one<{ v: number }>(
      `SELECT coalesce(sum(${SIGN} * d.total), 0)::float8 AS v FROM sales_docs d WHERE d.kind IN ('invoice','credit_note') AND d.status <> 'cancelled' AND d.doc_date BETWEEN $1::date AND $2::date AND ($3::text IS NULL OR d.book = $3)`, [from, to, bk]))!.v;
    const owed = async (type: "receivable" | "payable") => (await outstanding(this.db, type, today, bk)).total;
    const salesToday = await sales(today, today), salesMonth = await sales(month, today), receivable = await owed("receivable"), payable = await owed("payable"), balances = await this.pay.balances();
    const neg = await this.db.one<{ n: number }>(`SELECT count(*)::int AS n FROM stock_levels l JOIN product_variants v ON v.id = l.variant_id JOIN products p ON p.id = v.product_id WHERE l.qty < 0 AND ${COUNTED}`);
    const trend = await this.db.q<{ date: string; total: number }>(
        `SELECT to_char(g, 'YYYY-MM-DD') AS date, coalesce(sum(${SIGN} * d.total), 0)::float8 AS total FROM generate_series($1::date - 29, $1::date, '1 day') g
         LEFT JOIN sales_docs d ON d.doc_date = g AND d.kind IN ('invoice','credit_note') AND d.status <> 'cancelled' AND ($2::text IS NULL OR d.book = $2) GROUP BY g ORDER BY g`, [today, bk]);
    const top = await this.db.q<DashboardData["topDesigns"][number]>(
        `SELECT p.design_no AS "designNo", p.name, sum(${SIGN} * l.qty)::float8 AS qty, sum(${SIGN} * l.taxable)::float8 AS amount
         FROM sales_lines l JOIN sales_docs d ON d.id = l.doc_id JOIN product_variants v ON v.id = l.variant_id JOIN products p ON p.id = v.product_id
         WHERE d.kind IN ('invoice','credit_note') AND d.status <> 'cancelled' AND d.doc_date BETWEEN $1::date AND $2::date AND ($3::text IS NULL OR d.book = $3)
         GROUP BY p.id, p.design_no, p.name HAVING sum(${SIGN} * l.qty) > 0 ORDER BY amount DESC LIMIT 5`, [month, today, bk]);
    const visible = balances.filter((b) => !bk || b.book === bk);
    const x = await this.dashboardExtra(bk, today);
    return { salesToday, salesMonth, receivable, payable, cashAndBank: r2(visible.reduce((s, b) => s + b.balance, 0)), negativeStock: neg!.n, trend, topDesigns: top, ...x };
  }

  /** Counts, stock value at purchase cost, the five newest invoices and designs under their alert level. */
  private async dashboardExtra(bk: string | null, today: string): Promise<DashboardExtra> {
    const invoicesToday = (await this.db.one<{ n: number }>(`SELECT count(*)::int AS n FROM sales_docs d WHERE d.kind = 'invoice' AND d.status <> 'cancelled' AND d.doc_date = $1::date AND ($2::text IS NULL OR d.book = $2)`, [today, bk]))!.n;
    const rt = (await this.db.one<{ n: number; v: number }>(`SELECT count(*)::int AS n, coalesce(sum(d.total), 0)::float8 AS v FROM sales_docs d WHERE d.kind = 'credit_note' AND d.status <> 'cancelled' AND d.doc_date = $1::date AND ($2::text IS NULL OR d.book = $2)`, [today, bk]))!;
    const todo = (await this.db.one<{ o: number; d: number; e: number }>(`SELECT
        (SELECT count(*)::int FROM sales_docs d WHERE d.kind = 'order' AND d.status = 'confirmed' AND d.fulfil_status = 'to_pack' AND ($1::text IS NULL OR d.book = $1)) AS o,
        (SELECT count(*)::int FROM sales_drafts) AS d,
        (SELECT count(*)::int FROM eway_bills w WHERE w.status = 'draft') AS e`, [bk]))!;
    // open bills per party, same rules as the ageing report
    const open = await this.db.q<{ type: string; party_id: string; left: number; late: number }>(
      `SELECT x.type, x.party_id, x.left::float8 AS left, x.late FROM (
         SELECT o.type, o.party_id, o.amount - coalesce((SELECT sum(a.amount) FROM payment_allocations a JOIN payments p ON p.id = a.payment_id WHERE a.opening_id = o.id AND p.status = 'confirmed'), 0) AS left, ($1::date - coalesce(o.due_date, o.bill_date)) AS late
           FROM opening_bills o WHERE ($2::text IS NULL OR o.book = $2)
         UNION ALL
         SELECT CASE WHEN d.kind = 'invoice' THEN 'receivable' ELSE 'payable' END, d.party_id, d.total - coalesce((SELECT sum(c.total) FROM sales_docs c WHERE c.parent_id = d.id AND c.kind IN ('credit_note','debit_note') AND c.status <> 'cancelled'), 0)
                  - coalesce((SELECT sum(a.amount) FROM payment_allocations a JOIN payments p ON p.id = a.payment_id WHERE a.invoice_id = d.id AND p.status = 'confirmed'), 0), ($1::date - coalesce(d.due_date, d.doc_date))
           FROM sales_docs d WHERE d.kind IN ('invoice','bill') AND d.status <> 'cancelled' AND ($2::text IS NULL OR d.book = $2)) x WHERE x.left > 0`, [today, bk]);
    const rec = await outstanding(this.db, "receivable", today, bk), pay = await outstanding(this.db, "payable", today, bk);
    const sum = (t: string, pred: (r: { late: number }) => boolean) => r2(open.filter((r) => r.type === t && pred(r)).reduce((a, r) => a + r.left, 0));
    const week = (r: { late: number }) => r.late >= -7 && r.late <= 0;
    const stockValue = (await this.db.one<{ v: number }>(
      `SELECT coalesce(sum(l.qty * p.cost), 0)::float8 AS v FROM stock_levels l JOIN product_variants v ON v.id = l.variant_id JOIN products p ON p.id = v.product_id WHERE l.qty > 0 AND ${COUNTED}`))!.v;
    const recent = await this.db.q<DashboardExtra["recent"][number]>(
      `SELECT d.id, d.number, pa.name AS party, d.total::float8 AS total,
         CASE WHEN d.status = 'cancelled' THEN 'cancelled' WHEN d.status = 'draft' THEN 'draft'
              WHEN d.total - coalesce((SELECT sum(a.amount) FROM payment_allocations a JOIN payments pm ON pm.id = a.payment_id WHERE a.invoice_id = d.id AND pm.status = 'confirmed'), 0)
                         - coalesce((SELECT sum(c.total) FROM sales_docs c WHERE c.parent_id = d.id AND c.kind = 'credit_note' AND c.status <> 'cancelled'), 0) <= 0 THEN 'paid' ELSE 'due' END AS status
       FROM sales_docs d JOIN parties pa ON pa.id = d.party_id WHERE d.kind = 'invoice' AND ($1::text IS NULL OR d.book = $1) ORDER BY d.created_at DESC LIMIT 5`, [bk]);
    const lowRows = await this.db.q<{ productId: string; name: string; designNo: string; qty: number; alertBelow: number; imageId: string | null; lqip: string | null }>(
      `SELECT DISTINCT ON (p.id) p.id AS "productId", p.name, p.design_no AS "designNo", coalesce(s.qty, 0)::float8 AS qty, coalesce(nullif(al.below, 0), p.alert_below)::float8 AS "alertBelow", im.id AS "imageId", im.lqip
       FROM products p JOIN product_variants v ON v.product_id = p.id AND NOT v.archived
         LEFT JOIN stock_alerts al ON al.variant_id = v.id
         LEFT JOIN LATERAL (SELECT sum(l.qty) AS qty FROM stock_levels l WHERE l.variant_id = v.id) s ON TRUE
         LEFT JOIN LATERAL (SELECT i.id, i.lqip FROM product_images i WHERE i.product_id = p.id ORDER BY i.position LIMIT 1) im ON TRUE
       WHERE ${COUNTED} AND coalesce(nullif(al.below, 0), p.alert_below) > 0 AND coalesce(s.qty, 0) < coalesce(nullif(al.below, 0), p.alert_below)
       ORDER BY p.id, coalesce(s.qty, 0)::float / coalesce(nullif(al.below, 0), p.alert_below)`);
    lowRows.sort((a, b) => a.qty / a.alertBelow - b.qty / b.alertBelow || a.designNo.localeCompare(b.designNo));
    return {
      invoicesToday, returnsToday: { count: rt.n, amount: r2(rt.v) }, todo: { ordersToPack: todo.o, drafts: todo.d, ewayPending: todo.e }, receivableParties: rec.parties, payableParties: pay.parties, stockValue: r2(stockValue),
      overdue: { amount: rec.overdue, parties: rec.overdueParties }, dueWeek: { amount: sum("payable", week), bills: open.filter((r) => r.type === "payable" && week(r)).length },
      recent,
      low: lowRows.slice(0, 4).map((r) => ({ productId: r.productId, name: r.name, designNo: r.designNo, qty: r.qty, alertBelow: r.alertBelow, thumbUrl: r.imageId ? this.imageUrl(r.imageId) : null, lqip: r.lqip })),
      lowCount: lowRows.length,
    };
  }

  /** Every bill of the period with its tax split: the sales register (invoices less credit notes) or the purchase register (bills less debit notes). Cancelled and draft documents are left out. */
  async register(side: "sales" | "purchase", from: string, to: string, book: BookSel, ch: boolean): Promise<Register> {
    const bk = this.book(book, ch);
    const kinds = side === "sales" ? ["invoice", "credit_note"] : ["bill", "debit_note"];
    const rows = await this.db.q<RegisterRow>(
      `SELECT d.id, d.kind, d.number, to_char(d.doc_date, 'YYYY-MM-DD') AS date, p.name AS party, p.gstin, coalesce(d.place_of_supply, p.state_code, '') AS place, d.vendor_bill_no AS "vendorBillNo",
              (CASE WHEN d.kind IN ('credit_note','debit_note') THEN -1 ELSE 1 END) * d.subtotal::float8 AS taxable, (CASE WHEN d.kind IN ('credit_note','debit_note') THEN -1 ELSE 1 END) * d.cgst::float8 AS cgst,
              (CASE WHEN d.kind IN ('credit_note','debit_note') THEN -1 ELSE 1 END) * d.sgst::float8 AS sgst, (CASE WHEN d.kind IN ('credit_note','debit_note') THEN -1 ELSE 1 END) * d.igst::float8 AS igst,
              (CASE WHEN d.kind IN ('credit_note','debit_note') THEN -1 ELSE 1 END) * d.total::float8 AS total, 0::float8 AS due
       FROM sales_docs d JOIN parties p ON p.id = d.party_id
       WHERE d.kind = ANY($1) AND d.status <> 'cancelled' AND d.status <> 'draft' AND d.doc_date BETWEEN $2::date AND $3::date AND ($4::text IS NULL OR d.book = $4)
       ORDER BY d.doc_date, d.created_at LIMIT 5000`, [kinds, from, to, bk]);
    const sum = (k: "taxable" | "cgst" | "sgst" | "igst" | "total") => r2(rows.reduce((a, r) => a + r[k], 0));
    return { from, to, side, rows, totals: { taxable: sum("taxable"), cgst: sum("cgst"), sgst: sum("sgst"), igst: sum("igst"), total: sum("total") } };
  }

  /** Sales by design then colour, with each line's share of the period total. */
  async salesByDesignColour(from: string, to: string, book: BookSel, ch: boolean, categoryId?: string): Promise<SalesByDesignColour[]> {
    const bk = this.book(book, ch);
    const rows = await this.db.q<Omit<SalesByDesignColour, "share">>(
      `SELECT p.id AS "designId", p.design_no || ' · ' || p.name AS label, coalesce(c.name, '') AS colour, c.hex, sum(${SIGN} * l.qty)::float8 AS qty, sum(${SIGN} * l.taxable)::float8 AS amount, CASE WHEN count(DISTINCT coalesce(p.unit_id::text, '')) = 1 THEN coalesce(max(u.name), '') ELSE '' END AS unit, CASE WHEN count(DISTINCT coalesce(p.unit_id::text, '')) = 1 THEN coalesce(max(u.code), '') ELSE '' END AS "unitCode"
       FROM sales_lines l JOIN sales_docs d ON d.id = l.doc_id JOIN product_variants v ON v.id = l.variant_id JOIN products p ON p.id = v.product_id LEFT JOIN units u ON u.id = p.unit_id LEFT JOIN colours c ON c.id = v.colour_id
       WHERE d.kind IN ('invoice','credit_note') AND d.status <> 'cancelled' AND d.doc_date BETWEEN $1::date AND $2::date AND ($3::text IS NULL OR d.book = $3) AND ($4::uuid IS NULL OR p.category_id = $4)
       GROUP BY p.id, p.design_no, p.name, c.id, c.name, c.hex HAVING sum(${SIGN} * l.qty) <> 0 ORDER BY p.design_no, c.name LIMIT 1000`, [from, to, bk, categoryId ?? null]);
    const total = rows.reduce((a, r) => a + r.amount, 0);
    return rows.map((r) => ({ ...r, share: total > 0 ? Math.round((r.amount / total) * 100) : 0 }));
  }

  /** On hand, value at purchase cost, last-30-day sales and days of stock per category. */
  async stockByCategory(today: string, godownId?: string): Promise<StockByCategory[]> {
    const rows = await this.db.q<{ category: string; onHand: number; value: number; sold30: number; unit: string; unitCode: string }>(
      `WITH st AS (SELECT v.product_id, sum(l.qty)::float8 AS qty FROM stock_levels l JOIN product_variants v ON v.id = l.variant_id JOIN products p ON p.id = v.product_id WHERE p.track_stock AND ($1::uuid IS NULL OR l.godown_id = $1) GROUP BY v.product_id),
            sold AS (SELECT v.product_id, sum(${SIGN} * l.qty)::float8 AS qty FROM sales_lines l JOIN sales_docs d ON d.id = l.doc_id JOIN product_variants v ON v.id = l.variant_id
                     WHERE d.kind IN ('invoice','credit_note') AND d.status <> 'cancelled' AND d.doc_date BETWEEN $2::date - 29 AND $2::date GROUP BY v.product_id)
       SELECT coalesce(c.name, 'No category') AS category, coalesce(sum(st.qty), 0)::float8 AS "onHand", coalesce(sum(st.qty * p.cost), 0)::float8 AS value, coalesce(sum(sold.qty), 0)::float8 AS sold30, CASE WHEN count(DISTINCT coalesce(p.unit_id::text, '')) = 1 THEN coalesce(max(u.name), '') ELSE '' END AS unit, CASE WHEN count(DISTINCT coalesce(p.unit_id::text, '')) = 1 THEN coalesce(max(u.code), '') ELSE '' END AS "unitCode"
       FROM products p LEFT JOIN units u ON u.id = p.unit_id LEFT JOIN categories c ON c.id = p.category_id LEFT JOIN st ON st.product_id = p.id LEFT JOIN sold ON sold.product_id = p.id
       WHERE NOT p.archived GROUP BY c.id, c.name HAVING coalesce(sum(st.qty), 0) <> 0 OR coalesce(sum(sold.qty), 0) <> 0 ORDER BY lower(coalesce(c.name, 'zzz'))`, [godownId ?? null, today]);
    return rows.map((r) => ({ ...r, value: r2(r.value), days: r.sold30 > 0 ? Math.round((r.onHand / r.sold30) * 30) : null }));
  }

  /** This month's GST to pay, from the same GSTR-3B computation the return uses (input credit set off, nothing else added), so the Ledger card and the return can never differ. */
  private async gstThisMonth(bk: string | null): Promise<{ gstMonth: string; gstMonthPayable: number }> {
    const month = istToday().slice(0, 7);
    return { gstMonth: month, gstMonthPayable: bk === "ch" ? 0 : (await this.gstr.gstr3b(month)).payable.total };
  }

  /** The totals on the Ledger screen: what each kind of account stands at today. */
  async ledgerTotals(book: BookSel, ch: boolean): Promise<LedgerTotals> {
    const bk = this.book(book, ch);
    const q = async (sql: string) => (await this.db.one<{ v: number }>(sql, [bk]))!.v;
    const dash = await this.dashboard(book, ch, istToday());
    const bal = (await this.pay.balances()).filter((b) => !bk || b.book === bk);
    const sales = await q(`SELECT coalesce(sum(CASE WHEN d.kind = 'invoice' THEN d.subtotal ELSE -d.subtotal END), 0)::float8 AS v FROM sales_docs d WHERE d.kind IN ('invoice','credit_note') AND d.status <> 'cancelled' AND ($1::text IS NULL OR d.book = $1)`);
    const purchases = await q(`SELECT coalesce(sum(CASE WHEN d.kind = 'bill' THEN d.subtotal ELSE -d.subtotal END), 0)::float8 AS v FROM sales_docs d WHERE d.kind IN ('bill','debit_note') AND d.status <> 'cancelled' AND ($1::text IS NULL OR d.book = $1)`);
    const expenses = await q(`SELECT coalesce(sum(e.amount), 0)::float8 AS v FROM expenses e WHERE ($1::text IS NULL OR e.book = $1)`);
    const tax = (kinds: string, plus: string) => q(`SELECT coalesce(sum(CASE WHEN d.kind = '${plus}' THEN d.cgst + d.sgst + d.igst ELSE -(d.cgst + d.sgst + d.igst) END), 0)::float8 AS v FROM sales_docs d WHERE d.kind IN (${kinds}) AND d.status <> 'cancelled' AND ($1::text IS NULL OR d.book = $1)`);
    const paidToGovt = bk === "ch" ? 0 : (await this.db.one<{ v: number }>("SELECT coalesce(sum(amount), 0)::float8 AS v FROM gst_payments"))!.v;
    const gst = r2((await tax("'invoice','credit_note'", "invoice")) - (await tax("'bill','debit_note'", "bill")) - paidToGovt);
    return { debtors: dash.receivable, creditors: dash.payable, cash: r2(bal.filter((b) => b.kind === "cash").reduce((a, b) => a + b.balance, 0)), bank: r2(bal.filter((b) => b.kind === "bank").reduce((a, b) => a + b.balance, 0)), sales: r2(sales), purchases: r2(purchases), expenses: r2(expenses), gst, ...(await this.gstThisMonth(bk)) };
  }

  gstPayments() { return this.db.q<{ id: string; date: string; amount: number; challan: string; note: string }>("SELECT id, to_char(pay_date, 'YYYY-MM-DD') AS date, amount::float8 AS amount, challan, note FROM gst_payments ORDER BY pay_date DESC, created_at DESC LIMIT 100"); }
  async addGstPayment(teamId: string, userId: string, b: { date: string; amount: number; challan: string; note: string }) {
    await this.db.q("INSERT INTO gst_payments (team_id, pay_date, amount, challan, note, created_by) VALUES ($1,$2,$3,$4,$5,$6)", [teamId, b.date, b.amount, b.challan, b.note, userId]);
    return this.gstPayments();
  }
  async removeGstPayment(id: string) {
    const x = await this.db.one<{ n: number; challan: string; date: string }>("SELECT amount::float8 AS n, challan, to_char(pay_date, 'DD/MM/YYYY') AS date FROM gst_payments WHERE id = $1", [id]);
    if (x) await this.archive.keep("gst_payment", "gst_payments", id, "payments", `Rs ${x.n.toLocaleString("en-IN")}`, [x.date, x.challan].filter(Boolean).join(", "));
    await this.db.q("DELETE FROM gst_payments WHERE id = $1", [id]); return this.gstPayments(); }

  /** The table under the Ledger screen for one kind of account. */
  async ledgerGroup(group: string, book: BookSel, ch: boolean, asOf?: string): Promise<LedgerGroup> {
    const bk = this.book(book, ch);
    if (group === "debtors" || group === "creditors") {
      const cust = group === "debtors";
      const rows = await this.db.q<{ id: string; name: string; archived: boolean; billed: number; paid: number }>(
        `SELECT * FROM (SELECT pa.id, pa.name, pa.archived,
           (coalesce((SELECT sum(o.amount) FROM opening_bills o WHERE o.party_id = pa.id AND o.type = $2 AND ($1::text IS NULL OR o.book = $1) AND ($4::date IS NULL OR o.bill_date <= $4::date)), 0)
            + coalesce((SELECT sum(CASE WHEN d.kind IN ('invoice','bill') THEN d.total ELSE -d.total END) FROM sales_docs d WHERE d.party_id = pa.id AND d.kind IN (${cust ? "'invoice','credit_note'" : "'bill','debit_note'"}) AND d.status <> 'cancelled' AND ($1::text IS NULL OR d.book = $1) AND ($4::date IS NULL OR d.doc_date <= $4::date)), 0)
            ${cust ? "+ coalesce((SELECT sum(p.amount) FROM payments p WHERE p.party_id = pa.id AND p.kind <> $3 AND p.status = 'confirmed' AND ($1::text IS NULL OR p.book = $1) AND ($4::date IS NULL OR p.pay_date <= $4::date)), 0)" : ""})::float8 AS billed,
           (coalesce((SELECT sum(p.amount + p.deduction) FROM payments p WHERE p.party_id = pa.id AND p.kind = $3 AND p.status = 'confirmed' AND ($1::text IS NULL OR p.book = $1) AND ($4::date IS NULL OR p.pay_date <= $4::date)), 0)
            ${cust ? "" : "- coalesce((SELECT sum(p.amount) FROM payments p WHERE p.party_id = pa.id AND p.kind <> $3 AND p.status = 'confirmed' AND ($1::text IS NULL OR p.book = $1) AND ($4::date IS NULL OR p.pay_date <= $4::date)), 0)"})::float8 AS paid
         FROM parties pa WHERE ${cust ? "pa.is_customer" : "pa.is_vendor"}) x WHERE x.billed <> 0 OR x.paid <> 0 ORDER BY lower(x.name) LIMIT 1000`, [bk, cust ? "receivable" : "payable", cust ? "receipt" : "payment", asOf ?? null]);
      // Every party with a balance is listed (archived ones too, marked), so the rows add up to the figure on the left. That figure counts
      // only open bills; money received in advance or over-paid is netted per party above, so the difference gets its own line.
      // Today's balance of every party comes from the one shared function (the same figure as the Customers and Vendors cards and Ageing); an advance is shown on the row.
      const mine = asOf ? null : await outstandingByParty(this.db, cust ? "receivable" : "payable", istToday(), bk);
      const out: LedgerGroup["rows"] = rows.map((r) => {
        const o = mine?.get(r.id), adv = o?.advance ?? 0;
        return { label: `${r.archived ? `${r.name} (archived)` : r.name}${adv > 0 ? ` (advance ${r2(adv)})` : ""}`, href: `/app/parties/${r.id}`, vals: [r2(r.billed), r2(r.paid), o ? o.owed : r2(r.billed - r.paid)] };
      });
      const head = (await this.dashboard(book, ch, istToday()))[cust ? "receivable" : "payable"], diff = r2(head - out.reduce((a, r) => a + (r.vals[2] ?? 0), 0));
      if (diff !== 0 && !asOf) out.push({ label: "Advances and over-payments not set against a bill", vals: [0, 0, diff], adj: true });
      return { head: ["Party", cust ? "Billed" : "Billed to you", cust ? "Received" : "Paid", "Balance"], rows: out };
    }
    if (group === "cash" || group === "bank") {
      const bal = (await this.pay.balances()).filter((b) => b.kind === group && (!bk || b.book === bk));
      return { head: ["Account", "Balance"], rows: bal.map((b) => ({ label: b.name, vals: [b.balance] })) };
    }
    if (group === "sales" || group === "purchases") {
      const kinds = group === "sales" ? ["'invoice','credit_note'", "invoice"] : ["'bill','debit_note'", "bill"];
      const rows = await this.db.q<{ m: string; v: number; t: number }>(
        `SELECT to_char(date_trunc('month', d.doc_date), 'Mon YYYY') AS m, sum(CASE WHEN d.kind = '${kinds[1]}' THEN d.subtotal ELSE -d.subtotal END)::float8 AS v, sum(CASE WHEN d.kind = '${kinds[1]}' THEN d.total ELSE -d.total END)::float8 AS t
         FROM sales_docs d WHERE d.kind IN (${kinds[0]}) AND d.status <> 'cancelled' AND ($1::text IS NULL OR d.book = $1) GROUP BY date_trunc('month', d.doc_date) ORDER BY date_trunc('month', d.doc_date) DESC LIMIT 24`, [bk]);
      return { head: ["Month", "Before tax", "With tax"], rows: rows.map((r) => ({ label: r.m, vals: [r2(r.v), r2(r.t)] })) };
    }
    if (group === "expenses") {
      const rows = await this.db.q<{ c: string; v: number }>(`SELECT coalesce(nullif(e.category, ''), 'Other') AS c, sum(e.amount)::float8 AS v FROM expenses e WHERE ($1::text IS NULL OR e.book = $1) GROUP BY 1 ORDER BY v DESC LIMIT 100`, [bk]);
      return { head: ["Category", "Amount"], rows: rows.map((r) => ({ label: r.c, vals: [r2(r.v)] })) };
    }
    if (group === "gst") {
      const rows = await this.db.q<{ k: string; m: string; out: number; inp: number }>(
        `SELECT to_char(date_trunc('month', d.doc_date), 'YYYY-MM') AS k, to_char(date_trunc('month', d.doc_date), 'Mon YYYY') AS m,
           sum(CASE WHEN d.kind = 'invoice' THEN d.cgst + d.sgst + d.igst WHEN d.kind = 'credit_note' THEN -(d.cgst + d.sgst + d.igst) ELSE 0 END)::float8 AS out,
           sum(CASE WHEN d.kind = 'bill' THEN d.cgst + d.sgst + d.igst WHEN d.kind = 'debit_note' THEN -(d.cgst + d.sgst + d.igst) ELSE 0 END)::float8 AS inp
         FROM sales_docs d WHERE d.kind IN ('invoice','credit_note','bill','debit_note') AND d.status <> 'cancelled' AND ($1::text IS NULL OR d.book = $1) GROUP BY 1, 2`, [bk]);
      const paid = bk === "ch" ? [] : await this.db.q<{ k: string; m: string; v: number }>("SELECT to_char(date_trunc('month', pay_date), 'YYYY-MM') AS k, to_char(date_trunc('month', pay_date), 'Mon YYYY') AS m, sum(amount)::float8 AS v FROM gst_payments GROUP BY 1, 2");
      const by = new Map<string, { m: string; out: number; inp: number; paid: number }>();
      for (const x of rows) by.set(x.k, { m: x.m, out: x.out, inp: x.inp, paid: 0 });
      for (const x of paid) { const e = by.get(x.k) ?? { m: x.m, out: 0, inp: 0, paid: 0 }; e.paid = x.v; by.set(x.k, e); }
      let run = 0;   // oldest month first: what is still owed carries forward
      const list = [...by.entries()].sort((a, b) => a[0].localeCompare(b[0])).map(([, e]) => { run = r2(run + e.out - e.inp - e.paid); return { label: e.m, vals: [r2(e.out), r2(e.inp), r2(e.paid), run] }; });
      return { head: ["Month", "Tax on sales", "Tax on purchases", "Paid to government", "Still to pay (carried forward)"], rows: list.reverse().slice(0, 36) };
    }
    throw new NotFoundException();
  }

  salesBy(dim: "design" | "colour" | "size" | "customer" | "agent", from: string, to: string, book: BookSel, ch: boolean): Promise<SalesByRow[]> {
    const bk = this.book(book, ch);
    const label = { design: "p.design_no || ' · ' || p.name", colour: "coalesce(c.name, 'No colour')", size: "s.name", customer: "pa.name", agent: "coalesce(ag.name, 'Direct (no agent)')" }[dim];
    return this.db.q<SalesByRow>(
      `SELECT ${label} AS label, sum(${SIGN} * l.qty)::float8 AS qty, sum(${SIGN} * l.taxable)::float8 AS amount, CASE WHEN count(DISTINCT coalesce(p.unit_id::text, '')) = 1 THEN coalesce(max(u.name), '') ELSE '' END AS unit, CASE WHEN count(DISTINCT coalesce(p.unit_id::text, '')) = 1 THEN coalesce(max(u.code), '') ELSE '' END AS "unitCode"
       FROM sales_lines l JOIN sales_docs d ON d.id = l.doc_id JOIN product_variants v ON v.id = l.variant_id JOIN products p ON p.id = v.product_id LEFT JOIN units u ON u.id = p.unit_id
         JOIN sizes s ON s.id = v.size_id LEFT JOIN colours c ON c.id = v.colour_id JOIN parties pa ON pa.id = d.party_id LEFT JOIN parties ag ON ag.id = d.agent_id
       WHERE d.kind IN ('invoice','credit_note') AND d.status <> 'cancelled' AND d.doc_date BETWEEN $1::date AND $2::date AND ($3::text IS NULL OR d.book = $3)
       GROUP BY 1 ORDER BY amount DESC, 1 LIMIT 500`, [from, to, bk]);
  }

  /** What was bought from each vendor in the period: bills less debit notes, before GST. */
  purchaseByVendor(from: string, to: string, book: BookSel, ch: boolean): Promise<SalesByRow[]> {
    const bk = this.book(book, ch);
    return this.db.q<SalesByRow>(
      `SELECT pa.name AS label, sum(CASE WHEN d.kind = 'bill' THEN l.qty ELSE -l.qty END)::float8 AS qty, sum(CASE WHEN d.kind = 'bill' THEN l.taxable ELSE -l.taxable END)::float8 AS amount
       FROM sales_lines l JOIN sales_docs d ON d.id = l.doc_id JOIN parties pa ON pa.id = d.party_id
       WHERE d.kind IN ('bill','debit_note') AND d.status <> 'cancelled' AND d.doc_date BETWEEN $1::date AND $2::date AND ($3::text IS NULL OR d.book = $3)
       GROUP BY pa.id, pa.name ORDER BY amount DESC, 1 LIMIT 500`, [from, to, bk]);
  }

  /** Sales less the purchase cost of what was sold, less expenses. Cost is each design's current purchase cost, so it is an estimate. */
  /** Everything the trial balance and balance sheet need: the ledger totals plus stock valued at cost (what is on the shelves, now). */
  async trialBalance(book: BookSel, ch: boolean): Promise<LedgerTotals & { stock: number }> {
    const t = await this.ledgerTotals(book, ch);
    const s = await this.db.one<{ v: number }>(`SELECT coalesce(sum(l.qty * p.cost), 0)::float8 AS v FROM stock_levels l JOIN product_variants v ON v.id = l.variant_id JOIN products p ON p.id = v.product_id WHERE ${COUNTED}`);
    return { ...t, stock: r2(s?.v ?? 0) };
  }

  /** Compare the supplier invoices on the GST portal (GSTR-2B) with the vendor bills entered for the same dates. */
  async gstr2b(rows: Gstr2bRow[], from: string, to: string, book: BookSel, ch: boolean): Promise<Gstr2bResult> {
    const reg = await this.register("purchase", from, to, book, ch);
    const bills: Gstr2bBill[] = reg.rows.filter((r) => r.kind === "bill").map((r) => ({ id: r.id, number: r.number, vendorBillNo: r.vendorBillNo ?? "", party: r.party, gstin: r.gstin, date: r.date, taxable: r.taxable, cgst: r.cgst, sgst: r.sgst, igst: r.igst }));
    return matchGstr2b(rows, bills);
  }

  async profitLoss(from: string, to: string, book: BookSel, ch: boolean): Promise<ProfitLoss> {
    const bk = this.book(book, ch);
    const t = await this.db.one<{ sales: number; cogs: number }>(
      `SELECT coalesce(sum(${SIGN} * l.taxable), 0)::float8 AS sales, coalesce(sum(${SIGN} * l.qty * p.cost), 0)::float8 AS cogs
       FROM sales_lines l JOIN sales_docs d ON d.id = l.doc_id JOIN product_variants v ON v.id = l.variant_id JOIN products p ON p.id = v.product_id
       WHERE d.kind IN ('invoice','credit_note') AND d.status <> 'cancelled' AND d.doc_date BETWEEN $1::date AND $2::date AND ($3::text IS NULL OR d.book = $3)`, [from, to, bk]);
    const expenses = await this.db.q<{ category: string; amount: number }>(
      `SELECT category, sum(amount)::float8 AS amount FROM expenses WHERE exp_date BETWEEN $1::date AND $2::date AND ($3::text IS NULL OR book = $3) GROUP BY category ORDER BY amount DESC, category`, [from, to, bk]);
    // Costs that are owed but not paid yet. Paid salary and paid commission are already in the expenses above, so only the unpaid part is added.
    const accrued: { category: string; amount: number }[] = [];
    const today = istToday();
    let salary = 0;
    for (let m = from.slice(0, 7), n = 0; m <= to.slice(0, 7) && n < 24; n++) {
      const [y = 0, mo = 0] = m.split("-").map(Number);
      const last = `${m}-${String(new Date(Date.UTC(y, mo, 0)).getUTCDate()).padStart(2, "0")}`;
      if (last < today && last >= from && `${m}-01` <= to) salary += (await this.hr.payroll(m)).toPay;
      m = mo === 12 ? `${y + 1}-01` : `${y}-${String(mo + 1).padStart(2, "0")}`;
    }
    if (salary > 0.005) accrued.push({ category: "Salaries owed, not paid yet", amount: r2(salary) });
    const com = await this.db.one<{ earned: number; paid: number }>(
      `SELECT coalesce((SELECT sum(amount) FROM commission_entries WHERE entry_date BETWEEN $1::date AND $2::date), 0)::float8 AS earned,
              coalesce((SELECT sum(amount) FROM commission_payouts WHERE status = 'confirmed' AND expense_id IS NOT NULL AND pay_date BETWEEN $1::date AND $2::date), 0)::float8 AS paid`, [from, to]);
    const comOwed = r2((com?.earned ?? 0) - (com?.paid ?? 0));
    if (comOwed > 0.005) accrued.push({ category: "Agent commission earned, not paid yet", amount: comOwed });
    const all = [...expenses.map((e) => ({ category: e.category, amount: r2(e.amount) })), ...accrued];
    const sales = r2(t?.sales ?? 0), cogs = r2(t?.cogs ?? 0), expensesTotal = r2(all.reduce((a, e) => a + e.amount, 0));
    return { from, to, sales, cogs, grossProfit: r2(sales - cogs), expenses: all, expensesTotal, net: r2(sales - cogs - expensesTotal) };
  }

  /**
   * Cash flow for a period, from the same cash and bank movements the account balances use: confirmed receipts and payments,
   * expenses (sorted by category name), and transfers between the GST and CH books. Transfers between two accounts of the same book
   * net to nothing and are left out. Closing = opening + net; ledgerBalance is today's balance so the two can be compared.
   */
  async cashFlow(from: string, to: string, book: BookSel, ch: boolean): Promise<CashFlow> {
    const bk = this.book(book, ch);
    // One row per cash movement: day, signed amount, book, and the line it belongs to.
    const MV = `WITH mv AS (
        SELECT p.pay_date AS d, CASE WHEN p.kind = 'receipt' THEN p.amount ELSE -p.amount END::float8 AS amt, p.book AS bk,
               CASE WHEN p.kind = 'receipt' THEN 'customers' ELSE 'vendors' END AS line
          FROM payments p WHERE p.status = 'confirmed'
        UNION ALL
        SELECT e.exp_date, -e.amount::float8, e.book,
               CASE WHEN e.category ~* 'asset|machin|furnit|equipment|vehicle|building|computer|laptop|plant|land|generator|fixture' THEN 'fixed'
                    WHEN e.category ~* 'salar|wage|payroll|staff' THEN 'salary'
                    WHEN e.category ~* 'gst|tax|tds|tcs|duty' THEN 'tax'
                    ELSE 'expense' END
          FROM expenses e
        UNION ALL
        SELECT t.tr_date, -t.amount::float8, t.from_book, 'otherbook' FROM account_transfers t WHERE t.from_book <> t.to_book
        UNION ALL
        SELECT t.tr_date, t.amount::float8, t.to_book, 'otherbook' FROM account_transfers t WHERE t.from_book <> t.to_book
      )`;
    const open = await this.db.one<{ v: number }>(`${MV} SELECT (coalesce((SELECT sum(a.opening_amount) FROM accounts a WHERE NOT a.archived AND ($1::text IS NULL OR a.book = $1)), 0)
        + coalesce((SELECT sum(amt) FROM mv WHERE ($1::text IS NULL OR bk = $1) AND d < $2::date), 0))::float8 AS v`, [bk, from]);
    const lines = await this.db.q<{ line: string; v: number }>(`${MV} SELECT line, coalesce(sum(amt), 0)::float8 AS v FROM mv WHERE ($1::text IS NULL OR bk = $1) AND d BETWEEN $2::date AND $3::date GROUP BY line`, [bk, from, to]);
    const by = (k: string) => r2(lines.find((l) => l.line === k)?.v ?? 0);
    const bal = to >= istToday() ? (await this.pay.balances()).filter((b) => !bk || b.book === bk) : null;
    const operating: CashFlowLine[] = [
      { label: "Received from customers", amount: by("customers") },
      { label: "Paid to suppliers", amount: by("vendors") },
      { label: "Salaries and wages (from expenses)", amount: by("salary") },
      { label: "GST and taxes paid (from expenses)", amount: by("tax") },
      { label: "Other expenses", amount: by("expense") },
    ];
    const investing: CashFlowLine[] = [{ label: "Fixed assets bought (from expenses)", amount: by("fixed") }];
    const financing: CashFlowLine[] = [{ label: "Moved to or from the other book", amount: by("otherbook") }];
    const sum = (xs: CashFlowLine[]) => r2(xs.reduce((a, x) => a + x.amount, 0));
    const operatingTotal = sum(operating), investingTotal = sum(investing), financingTotal = sum(financing);
    const net = r2(operatingTotal + investingTotal + financingTotal);
    return {
      from, to, opening: r2(open?.v ?? 0), operating, operatingTotal, investing, investingTotal, financing, financingTotal, net,
      closing: r2((open?.v ?? 0) + net),
      ledgerBalance: bal ? r2(bal.reduce((a, b) => a + b.balance, 0)) : null,
    };
  }

  async stockSummary(): Promise<StockSummaryDesign[]> {
    const rows = await this.db.q<{ productId: string; designNo: string; name: string; godownId: string; qty: number }>(
      `SELECT p.id AS "productId", p.design_no AS "designNo", p.name, l.godown_id AS "godownId", sum(l.qty)::float8 AS qty
       FROM stock_levels l JOIN product_variants v ON v.id = l.variant_id JOIN products p ON p.id = v.product_id WHERE ${COUNTED} GROUP BY p.id, p.design_no, p.name, l.godown_id ORDER BY p.design_no LIMIT 5000`);
    const m = new Map<string, StockSummaryDesign>();
    for (const r of rows) {
      const e = m.get(r.productId) ?? { productId: r.productId, designNo: r.designNo, name: r.name, total: 0, byGodown: {} };
      e.byGodown[r.godownId] = r.qty; e.total += r.qty; m.set(r.productId, e);
    }
    return [...m.values()];
  }
}
