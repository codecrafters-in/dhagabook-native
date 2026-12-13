/** Extra figures the Home screen shows, on top of DashboardData. */
export interface DashboardExtra {
  invoicesToday: number; /** Credit notes of today: the Sales today figure is after taking these off. */ returnsToday: { count: number; amount: number }; /** Sales work waiting: orders to pack, unfinished invoice drafts, e-way bills not yet made. */ todo: { ordersToPack: number; drafts: number; ewayPending: number }; receivableParties: number; payableParties: number; stockValue: number;
  overdue: { amount: number; parties: number }; dueWeek: { amount: number; bills: number };
  recent: { id: string; number: string; party: string; total: number; status: "paid" | "due" | "draft" | "cancelled" }[];
  low: { productId: string; name: string; designNo: string; qty: number; alertBelow: number; thumbUrl: string | null; lqip: string | null }[];
  lowCount: number;
}
export interface SalesByDesignColour { designId: string; label: string; colour: string; hex: string | null; qty: number; amount: number; share: number; unit?: string; unitCode?: string }
export interface StockByCategory { category: string; onHand: number; value: number; sold30: number; days: number | null; unit?: string; unitCode?: string }
export interface LedgerGroupRow { label: string; href?: string; vals: number[]; /** a balancing line, not a party */ adj?: boolean }
export interface LedgerGroup { head: string[]; rows: LedgerGroupRow[] }
export interface LedgerTotals { debtors: number; creditors: number; cash: number; bank: number; sales: number; purchases: number; expenses: number; /** All-time GST collected less input credit less paid. */ gst: number; /** The month the GSTR-3B figure is for (YYYY-MM), and its net tax to pay: the same number the return shows. */ gstMonth: string; gstMonthPayable: number }

/** One bill of the sales or purchase register, with its tax split, for the accountant. Credit and debit notes are negative. */
export interface RegisterRow { id: string; kind: "invoice" | "credit_note" | "bill" | "debit_note"; number: string; date: string; party: string; gstin: string; place: string; taxable: number; cgst: number; sgst: number; igst: number; total: number; vendorBillNo: string; due: number }
export interface Register { from: string; to: string; side: "sales" | "purchase"; rows: RegisterRow[]; totals: { taxable: number; cgst: number; sgst: number; igst: number; total: number } }
