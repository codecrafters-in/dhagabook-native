import { router, type Href } from "expo-router";
import type { SalesDocItem } from "@dhagabook/shared";
import { billState } from "./purchase-calc";
import { todayIso, rupees, shortDate } from "./format";
import { Segments } from "./list";
import { DateField } from "./ui-forms";
import { DocRow } from "./ui-sales";
import { go } from "./ui";

export type BuyTab = "bill" | "po" | "debit";
const HREF: Record<BuyTab, string> = { bill: "/purchase", po: "/purchase/orders", debit: "/purchase/debit-notes" };

/** Vendor bills / Purchase orders / Debit notes switch at the top of each purchase list (same trio as web Buy tabs). */
export function BuyTabs({ current }: { current: BuyTab }) {
  return <Segments<BuyTab> value={current} onChange={(v) => { if (v !== current) router.replace(HREF[v] as Href); }} items={[{ value: "bill", label: "Bills" }, { value: "po", label: "Orders" }, { value: "debit", label: "Purchase returns" }]} />;
}

/** Payment screen for a vendor bill, prefilled (partial or full: the amount can be changed there). */
export const payHref = (d: { partyId: string; id: string; outstanding: number }): string => `/payment?kind=payment&partyId=${d.partyId}&againstId=${d.id}&amount=${d.outstanding}`;

/** One vendor bill in a list: vendor, numbers, dates, amount, status, and a Pay button when something is owed. */
export function BillRow({ d }: { d: SalesDocItem }) {
  const st = billState(d, todayIso()), draft = d.status === "draft", owed = !draft && d.status !== "cancelled" && d.outstanding > 0;
  return <DocRow number={draft ? "Draft" : d.number} party={d.partyName} amount={rupees(d.total)} badge={st.label} tone={st.tone}
    sub={[shortDate(d.date), d.vendorBillNo ? `Bill ${d.vendorBillNo}` : "", owed && d.dueDate ? `due ${shortDate(d.dueDate)}` : "", owed && d.outstanding < d.total ? `${rupees(d.outstanding)} to pay` : ""].filter(Boolean).join(" · ")}
    onPress={() => go(draft ? `/purchase/new?draft=${d.id}` : `/purchase/${d.id}`)} action={owed ? { label: "Pay", onPress: () => go(payHref(d)) } : undefined} />;
}

interface Dates { from: string; to: string; setFrom: (v: string) => void; setTo: (v: string) => void }
/** From and to dates inside a filter sheet. */
export const DateFilter = ({ from, to, setFrom, setTo }: Dates) => (
  <>
    <DateField label="From date" value={from} onChange={setFrom} quick={[0]} optional />
    <DateField label="To date" value={to} onChange={setTo} quick={[0]} optional />
  </>
);
export const dateTags = ({ from, to, setFrom, setTo }: Dates) => (from || to ? [{ label: `${from ? shortDate(from) : "Start"} to ${to ? shortDate(to) : "today"}`, clear: () => { setFrom(""); setTo(""); } }] : []);
