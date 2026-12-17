import { Pressable, View } from "react-native";
import { router, type Href } from "expo-router";
import type { SalesDocItem } from "@dhagabook/shared";
import { billState } from "./purchase-calc";
import { todayIso, rupees, shortDate } from "./format";
import { Badge, Chips, Row, Txt, t } from "./ui";

export type BuyTab = "bill" | "po" | "debit";
const HREF: Record<BuyTab, string> = { bill: "/purchase", po: "/purchase/orders", debit: "/purchase/debit-notes" };

/** Vendor bills / Purchase orders / Debit notes switch at the top of each purchase list (same trio as web Buy tabs). */
export function BuyTabs({ current }: { current: BuyTab }) {
  return <Chips<BuyTab> value={current} onChange={(v) => { if (v !== current) router.replace(HREF[v] as Href); }} items={[{ value: "bill", label: "Vendor bills" }, { value: "po", label: "Purchase orders" }, { value: "debit", label: "Debit notes" }]} />;
}

/** Payment screen for a vendor bill, prefilled (partial or full: the amount can be changed there). */
export const payHref = (d: { partyId: string; id: string; outstanding: number }): string => `/payment?kind=payment&partyId=${d.partyId}&againstId=${d.id}&amount=${d.outstanding}`;

/** One vendor bill in a list: number, vendor bill no, date, due date, amount, status, and a Pay button when something is owed. */
export function BillRow({ d, first }: { d: SalesDocItem; first?: boolean }) {
  const st = billState(d, todayIso());
  const draft = d.status === "draft";
  return (
    <View>
      <Row first={first} title={d.partyName} sub={[draft ? "Draft" : d.number, d.vendorBillNo ? `Bill ${d.vendorBillNo}` : "", shortDate(d.date)].filter(Boolean).join(" · ")}
        right={<><Txt size={14} weight="700">{rupees(d.total)}</Txt><Badge label={st.label} tone={st.tone} /></>}
        rightSub={d.dueDate && !draft && d.status !== "cancelled" && d.outstanding > 0 ? `Due ${shortDate(d.dueDate)}` : d.outstanding > 0 && !draft && d.status !== "cancelled" ? `${rupees(d.outstanding)} to pay` : undefined}
        onPress={() => router.push((draft ? `/purchase/new?draft=${d.id}` : `/purchase/${d.id}`) as Href)} />
      {!draft && d.status !== "cancelled" && d.outstanding > 0 ? (
        <Pressable accessibilityRole="button" onPress={() => router.push(payHref(d) as Href)} style={{ alignSelf: "flex-end", minHeight: 44, justifyContent: "center", paddingHorizontal: 6, marginTop: -8 }}>
          <Txt size={13} weight="700" tone={t.primary}>Pay {rupees(d.outstanding)}</Txt>
        </Pressable>
      ) : null}
    </View>
  );
}
