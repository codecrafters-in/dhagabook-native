import type { LedgerTotals } from "@dhagabook/shared";

export type TbRow = [string, number];
const add = (rows: TbRow[]) => rows.reduce((a, r) => a + r[1], 0);
/** The same sums as the web page: "Owner's funds" is what is left after everything owed is taken from everything owned. */
export function trialBalance(t: LedgerTotals & { stock: number }) {
  const claim = Math.max(-t.gst, 0), pay = Math.max(t.gst, 0);
  const assets: TbRow[] = [["Cash in hand", t.cash], ["Bank accounts", t.bank], ["Customers owe you", t.debtors], ["Stock at cost", t.stock], ...(claim > 0 ? [["GST to claim back", claim] as TbRow] : [])];
  const owed: TbRow[] = [["You owe suppliers", t.creditors], ...(pay > 0 ? [["GST to pay", pay] as TbRow] : [])];
  const debit: TbRow[] = [...assets, ["Purchases", t.purchases], ["Expenses", t.expenses]], credit: TbRow[] = [...owed, ["Sales", t.sales]];
  const totalAssets = add(assets), totalDebit = add(debit);
  return { assets, owed, totalAssets, funds: totalAssets - add(owed), debit, credit, totalDebit, balancing: totalDebit - add(credit) };
}
