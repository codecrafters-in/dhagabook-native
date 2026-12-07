import { Fragment, useState } from "react";
import type { DashboardData, EmployeeList, Gstr3b, LedgerTotals, StockOverview } from "@dhagabook/shared";
import { api } from "../lib/client";
import { useLoad } from "../lib/hooks";
import { Async, Field, Note, Row, Screen, Txt, t } from "../lib/ui";
import { inr, monthOf, rupees, todayIso } from "../lib/format";

type Pair = [string, string];
const SECTIONS: { title: string; load: () => Promise<Pair[]> }[] = [
  { title: "Sales", load: async () => { const d = await api.get<DashboardData>("/reports/dashboard"); return [["Today", rupees(d.salesToday)], ["This month", rupees(d.salesMonth)], ["To receive", rupees(d.receivable)]]; } },
  { title: "Stock", load: async () => { const s = await api.get<StockOverview>("/stock/overview", { limit: 1 }); return [["Stock value", rupees(s.kpis.stockValue)], ["On hand", `${inr(s.kpis.totalOnHand)} m`], ["Below alert", String(s.kpis.belowAlert)]]; } },
  { title: "Money", load: async () => { const l = await api.get<LedgerTotals>("/reports/ledger-totals"); return [["Cash", rupees(l.cash)], ["Bank", rupees(l.bank)], ["Debtors", rupees(l.debtors)], ["Creditors", rupees(l.creditors)]]; } },
  { title: "GST", load: async () => { const g = await api.get<Gstr3b>("/reports/gstr3b", { month: monthOf(todayIso()) }); return [["Output tax", rupees(g.outward.cgst + g.outward.sgst + g.outward.igst)], ["Input credit", rupees(g.itc.cgst + g.itc.sgst + g.itc.igst)], ["Payable", rupees(g.payable.total)]]; } },
  { title: "Staff", load: async () => { const e = await api.get<EmployeeList>("/employees", { today: todayIso() }); return [["Staff", String(e.total)], ["Present today", String(e.presentToday)], ["On leave", String(e.onLeaveToday)]]; } },
];

function Summary({ load }: { load: () => Promise<Pair[]> }) {
  const l = useLoad(load);
  return <Async load={l}>{(rows) => <>{rows.map(([k, v]) => <Row key={k} title={k} right={v} />)}</>}</Async>;
}

export default function Reports() {
  const [q, setQ] = useState("");
  const [open, setOpen] = useState<string | null>(null);
  return (
    <Screen title="Reports" back="/menu">
      <Field value={q} onChangeText={setQ} placeholder="Search reports" />
      {SECTIONS.filter((s) => s.title.toLowerCase().includes(q.trim().toLowerCase()) || q.length === 0).map((s) => (
        <Fragment key={s.title}>
          <Txt size={13} weight="700" tone={t.muted}>{s.title}</Txt>
          <Row first title={`${s.title} summary`} sub="This month" onPress={() => setOpen(open === s.title ? null : s.title)} right={open === s.title ? "▲" : "▼"} />
          {open === s.title ? <Summary load={s.load} /> : null}
          <Row title={`${s.title} details`} sub="Pick dates and filters on the web app" />
        </Fragment>
      ))}
      <Note>Detailed reports with dates and filters are on the web app.</Note>
    </Screen>
  );
}
