import { useState } from "react";
import { View } from "react-native";
import { useAccess } from "../../lib/access";
import { Ico, type IconName } from "../../lib/icons";
import { openWeb } from "../../lib/web-page";
import { Card, Empty, Field, Row, Screen, t } from "../../lib/ui";

type Item = { name: string; desc: string; href: string; icon: IconName; part?: "staff"; web?: boolean };
const R = "/reports";
const GROUPS: { title: string; items: Item[] }[] = [
  { title: "Sales", items: [
    { name: "Sales register", desc: "Every invoice with taxable value and GST", href: `${R}/register`, icon: "receipt" },
    { name: "Sales by party", desc: "Who bought the most, before GST", href: `${R}/sales-by?kind=party`, icon: "users" },
    { name: "Sales by agent", desc: "What each agent brought in", href: `${R}/sales-by?kind=agent`, icon: "staff" },
    { name: "Sales by design and color", desc: "Which designs and colors sell best", href: `${R}/design`, icon: "chart" },
  ] },
  { title: "Purchase", items: [
    { name: "Purchase register", desc: "Every vendor bill with input GST", href: `${R}/register?side=purchase`, icon: "receipt" },
    { name: "Purchase by vendor", desc: "Who you bought from, before GST", href: `${R}/sales-by?kind=vendor`, icon: "cart" },
  ] },
  { title: "GST returns", items: [
    { name: "GSTR-1", desc: "Sales for the month", href: "/gst/gstr-1", icon: "gst" }, { name: "GSTR-3B", desc: "Tax to pay and input credit", href: "/gst/gstr-3b", icon: "gst" },
    { name: "HSN summary", desc: "Goods sold by HSN code", href: "/gst/hsn", icon: "gst" },
    { name: "GSTR-2B match", desc: "Needs the file from the GST portal: opens in the browser", href: "reports/gstr2b", icon: "globe", web: true },
  ] },
  { title: "Stock", items: [
    { name: "Stock summary", desc: "What is on hand, by category", href: `${R}/stock`, icon: "box" }, { name: "Low stock", desc: "Items that need re-ordering", href: "/stock?low=1", icon: "layers" },
  ] },
  { title: "Money", items: [
    { name: "Party ledger", desc: "Every entry for a customer or vendor", href: "/ledger", icon: "receipt" },
    { name: "Receivable ageing", desc: "Who owes you, and for how long", href: `${R}/ageing`, icon: "wallet" },
    { name: "Payable ageing", desc: "What you owe, and for how long", href: `${R}/ageing?type=payable`, icon: "cart" },
    { name: "Profit and loss", desc: "Sales less cost and expenses", href: `${R}/profit-loss`, icon: "chart" },
    { name: "Cash flow", desc: "Cash and bank in and out", href: `${R}/cash-flow`, icon: "chart" },
    { name: "Trial balance and balance sheet", desc: "Where the books stand today", href: `${R}/trial-balance`, icon: "chart" },
  ] },
  { title: "Staff and agents", items: [
    { name: "Attendance sheet", desc: "Who came in, day by day", href: "/attendance", icon: "calendar", part: "staff" }, { name: "Salary register", desc: "Pay for the month", href: "/staff/payroll", icon: "wallet", part: "staff" },
    { name: "Agent commission", desc: "Paid and due, per agent", href: "/agents", icon: "tag" },
  ] },
];

/** Every report of the web app. */
export default function Reports() {
  const [q, setQ] = useState(""), a = useAccess(), w = q.trim().toLowerCase();
  const groups = GROUPS.map((g) => ({ ...g, items: g.items.filter((i) => (!i.part || a.mods[i.part]) && (!w || `${i.name} ${i.desc}`.toLowerCase().includes(w))) })).filter((g) => g.items.length);
  return (
    <Screen title="Reports" back="/menu">
      <Field value={q} onChangeText={setQ} placeholder="Search reports" returnKeyType="search" />
      {groups.length === 0 ? <Empty title="No report matches" hint="Try another word." /> : groups.map((g) => (
        <Card key={g.title} title={g.title}>
          {g.items.map((i, k) => <Row key={i.name} first={k === 0} title={i.name} sub={i.desc} href={i.href} onPress={i.web ? () => openWeb(i.href) : undefined}
            lead={<View style={{ width: 40, height: 40, borderRadius: 12, backgroundColor: t.primaryTint, alignItems: "center", justifyContent: "center" }}><Ico n={i.icon} size={20} color={t.primary} /></View>} />)}
        </Card>
      ))}
    </Screen>
  );
}
