/** Extra figures the Home screen shows, on top of DashboardData. */
export interface DashboardExtra {
  invoicesToday: number; receivableParties: number; payableParties: number; stockValue: number;
  overdue: { amount: number; parties: number }; dueWeek: { amount: number; bills: number };
  recent: { id: string; number: string; party: string; total: number; status: "paid" | "due" | "draft" | "cancelled" }[];
  low: { productId: string; name: string; designNo: string; qty: number; alertBelow: number; thumbUrl: string | null; lqip: string | null }[];
  lowCount: number;
}
export interface SalesByDesignColour { designId: string; label: string; colour: string; hex: string | null; qty: number; amount: number; share: number; unit?: string; unitCode?: string }
export interface StockByCategory { category: string; onHand: number; value: number; sold30: number; days: number | null; unit?: string; unitCode?: string }
export interface LedgerGroupRow { label: string; href?: string; vals: number[]; /** a balancing line, not a party */ adj?: boolean }
export interface LedgerGroup { head: string[]; rows: LedgerGroupRow[] }
export interface LedgerTotals { debtors: number; creditors: number; cash: number; bank: number; sales: number; purchases: number; expenses: number; gst: number }
