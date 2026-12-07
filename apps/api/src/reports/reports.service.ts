import { ForbiddenException, Injectable } from "@nestjs/common";
import { r2, type DashboardData, type SalesByRow, type StockSummaryDesign } from "@dhagabook/shared";
import { Db } from "../db/db.service";
import { PaymentsService } from "../payments/payments.service";

export type BookSel = "gst" | "ch" | "both";
const SIGN = `CASE WHEN d.kind = 'invoice' THEN 1 ELSE -1 END`;

@Injectable()
export class ReportsService {
  constructor(private readonly db: Db, private readonly pay: PaymentsService) {}

  /** CH needs the CH right. "Both" for a member without it simply means GST (the database hides CH rows). */
  private book(b: BookSel, ch: boolean): string | null {
    if (b === "ch" && !ch) throw new ForbiddenException("The CH book needs the CH right");
    return b === "both" ? null : b;
  }

  async dashboard(book: BookSel, ch: boolean, today: string): Promise<DashboardData> {
    const bk = this.book(book, ch);
    const month = `${today.slice(0, 7)}-01`;
    const sales = async (from: string, to: string) => (await this.db.one<{ v: number }>(
      `SELECT coalesce(sum(${SIGN} * d.total), 0)::float8 AS v FROM sales_docs d WHERE d.kind IN ('invoice','credit_note') AND d.status <> 'cancelled' AND d.doc_date BETWEEN $1::date AND $2::date AND ($3::text IS NULL OR d.book = $3)`, [from, to, bk]))!.v;
    const owed = async (type: "receivable" | "payable") => (await this.db.one<{ v: number }>(
      `SELECT coalesce(sum(x.left), 0)::float8 AS v FROM (
         SELECT o.amount - coalesce((SELECT sum(a.amount) FROM payment_allocations a JOIN payments p ON p.id = a.payment_id WHERE a.opening_id = o.id AND p.status = 'confirmed'), 0) AS left
           FROM opening_bills o WHERE o.type = $1 AND ($2::text IS NULL OR o.book = $2)
         UNION ALL
         SELECT d.total - coalesce((SELECT sum(c.total) FROM sales_docs c WHERE c.parent_id = d.id AND c.kind IN ('credit_note','debit_note') AND c.status <> 'cancelled'), 0)
                  - coalesce((SELECT sum(a.amount) FROM payment_allocations a JOIN payments p ON p.id = a.payment_id WHERE a.invoice_id = d.id AND p.status = 'confirmed'), 0)
           FROM sales_docs d WHERE d.kind = CASE WHEN $1 = 'receivable' THEN 'invoice' ELSE 'bill' END AND d.status <> 'cancelled' AND ($2::text IS NULL OR d.book = $2)) x WHERE x.left > 0`, [type, bk]))!.v;
    const salesToday = await sales(today, today), salesMonth = await sales(month, today), receivable = await owed("receivable"), payable = await owed("payable"), balances = await this.pay.balances();
    const neg = await this.db.one<{ n: number }>("SELECT count(*)::int AS n FROM stock_levels WHERE qty < 0");
    const trend = await this.db.q<{ date: string; total: number }>(
        `SELECT to_char(g, 'YYYY-MM-DD') AS date, coalesce(sum(${SIGN} * d.total), 0)::float8 AS total FROM generate_series($1::date - 29, $1::date, '1 day') g
         LEFT JOIN sales_docs d ON d.doc_date = g AND d.kind IN ('invoice','credit_note') AND d.status <> 'cancelled' AND ($2::text IS NULL OR d.book = $2) GROUP BY g ORDER BY g`, [today, bk]);
    const top = await this.db.q<DashboardData["topDesigns"][number]>(
        `SELECT p.design_no AS "designNo", p.name, sum(${SIGN} * l.qty)::int AS qty, sum(${SIGN} * l.taxable)::float8 AS amount
         FROM sales_lines l JOIN sales_docs d ON d.id = l.doc_id JOIN product_variants v ON v.id = l.variant_id JOIN products p ON p.id = v.product_id
         WHERE d.kind IN ('invoice','credit_note') AND d.status <> 'cancelled' AND d.doc_date BETWEEN $1::date AND $2::date AND ($3::text IS NULL OR d.book = $3)
         GROUP BY p.id, p.design_no, p.name HAVING sum(${SIGN} * l.qty) > 0 ORDER BY amount DESC LIMIT 5`, [month, today, bk]);
    const visible = balances.filter((b) => !bk || b.book === bk);
    return { salesToday, salesMonth, receivable, payable, cashAndBank: r2(visible.reduce((s, b) => s + b.balance, 0)), negativeStock: neg!.n, trend, topDesigns: top };
  }

  salesBy(dim: "design" | "colour" | "size" | "customer", from: string, to: string, book: BookSel, ch: boolean): Promise<SalesByRow[]> {
    const bk = this.book(book, ch);
    const label = { design: "p.design_no || ' · ' || p.name", colour: "coalesce(c.name, 'No colour')", size: "s.name", customer: "pa.name" }[dim];
    return this.db.q<SalesByRow>(
      `SELECT ${label} AS label, sum(${SIGN} * l.qty)::int AS qty, sum(${SIGN} * l.taxable)::float8 AS amount
       FROM sales_lines l JOIN sales_docs d ON d.id = l.doc_id JOIN product_variants v ON v.id = l.variant_id JOIN products p ON p.id = v.product_id
         JOIN sizes s ON s.id = v.size_id LEFT JOIN colours c ON c.id = v.colour_id JOIN parties pa ON pa.id = d.party_id
       WHERE d.kind IN ('invoice','credit_note') AND d.status <> 'cancelled' AND d.doc_date BETWEEN $1::date AND $2::date AND ($3::text IS NULL OR d.book = $3)
       GROUP BY 1 ORDER BY amount DESC, 1 LIMIT 500`, [from, to, bk]);
  }

  async stockSummary(): Promise<StockSummaryDesign[]> {
    const rows = await this.db.q<{ productId: string; designNo: string; name: string; godownId: string; qty: number }>(
      `SELECT p.id AS "productId", p.design_no AS "designNo", p.name, l.godown_id AS "godownId", sum(l.qty)::int AS qty
       FROM stock_levels l JOIN product_variants v ON v.id = l.variant_id JOIN products p ON p.id = v.product_id GROUP BY p.id, p.design_no, p.name, l.godown_id ORDER BY p.design_no LIMIT 5000`);
    const m = new Map<string, StockSummaryDesign>();
    for (const r of rows) {
      const e = m.get(r.productId) ?? { productId: r.productId, designNo: r.designNo, name: r.name, total: 0, byGodown: {} };
      e.byGodown[r.godownId] = r.qty; e.total += r.qty; m.set(r.productId, e);
    }
    return [...m.values()];
  }
}
