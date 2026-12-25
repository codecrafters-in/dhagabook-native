import { type ReactNode } from "react";
import { Pressable, View } from "react-native";
import type { DashboardData, DashboardExtra, DocSummary, JobWorkRow, PlanRow, PlanSuggestion, PurchaseOrderPage, SalesDocItem, SalesDocPage, ShopFloor } from "@dhagabook/shared";
import { api } from "./client";
import { docStatus } from "./forms";
import { rupees, shortDate, todayIso } from "./format";
import { makingNow, owedLate, toReceive } from "./home-logic";
import { useLoad } from "./hooks";
import type { IconName } from "./icons";
import { PLAN_LABEL, PLAN_TONE } from "./prod-logic";
import { billState } from "./purchase-calc";
import { Async, Badge, Card, Ico, Note, Row, Txt, go, t } from "./ui";

export type Dash = DashboardData & DashboardExtra;
const many = (n: number, one: string, more = `${one}s`) => `${n} ${n === 1 ? one : more}`;

/** One department: its name with a way in, then what is inside. */
function Dept({ icon, title, sub, href, children }: { icon: IconName; title: string; sub: string; href: string; children: ReactNode }) {
  return (
    <Card>
      <Pressable accessibilityRole="button" accessibilityLabel={`Open ${title}`} onPress={() => go(href)} style={{ minHeight: 44, flexDirection: "row", alignItems: "center", gap: 12 }}>
        <View style={{ width: 40, height: 40, borderRadius: 12, backgroundColor: t.primary, alignItems: "center", justifyContent: "center" }}><Ico n={icon} size={20} color={t.primaryOnColor} /></View>
        <View style={{ flex: 1 }}><Txt size={17} weight="700">{title}</Txt><Txt size={12} tone={t.muted}>{sub}</Txt></View>
        <Txt size={13} weight="700" tone={t.primary}>Open</Txt>
      </Pressable>
      {children}
    </Card>
  );
}

type Fig = { label: string; value: string | number; note?: string; bad?: boolean };
const Figures = ({ items }: { items: Fig[] }) => (
  <View style={{ flexDirection: "row", gap: 8 }}>{items.map((f) => (
    <View key={f.label} style={{ flex: 1, borderRadius: 14, backgroundColor: f.bad ? t.pay.bg : t.bg, paddingHorizontal: 12, paddingVertical: 10, gap: 1 }}>
      <Txt size={12} weight="600" tone={f.bad ? t.pay.text : t.muted}>{f.label}</Txt><Txt size={18} weight="700" lines={1}>{f.value}</Txt>{f.note ? <Txt size={12} tone={t.muted}>{f.note}</Txt> : null}
    </View>
  ))}</View>
);

/** Work that is waiting: one line each, all of the same height, so departments read alike. */
const Line = ({ label, note, value, bad, href }: { label: string; note?: string; value: string | number; bad?: boolean; href: string }) => (
  <Pressable accessibilityRole="button" onPress={() => go(href)} style={{ minHeight: 44, flexDirection: "row", alignItems: "center", gap: 8, borderBottomWidth: 1, borderBottomColor: t.line }}>
    <View style={{ flex: 1 }}><Txt size={14} weight="500">{label}</Txt>{note ? <Txt size={12} tone={t.muted}>{note}</Txt> : null}</View>
    <Txt size={14} weight="700" tone={bad ? t.alert : value === 0 || value === "₹0" ? t.muted : t.ink}>{value}</Txt><Ico n="next" size={15} color={t.muted} />
  </Pressable>
);
const Lines = ({ children }: { children: ReactNode }) => <View style={{ marginTop: -4 }}>{children}</View>;
const Latest = ({ title, none, children }: { title: string; none?: string; children: ReactNode }) => <View><Txt size={13} weight="700" tone={t.muted}>{title}</Txt>{none ? <Note>{none}</Note> : children}</View>;

/** Sales of the last seven days; the dark bar is today. */
function Week({ trend }: { trend: Dash["trend"] }) {
  const week = trend.slice(-7), max = Math.max(1, ...week.map((d) => d.total)), sum = week.reduce((a, d) => a + d.total, 0);
  const day = (iso: string) => ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"][new Date(`${iso}T00:00:00Z`).getUTCDay()];
  return (
    <View accessible accessibilityLabel={`Sales in the last 7 days: ${rupees(sum)}`} style={{ gap: 8 }}>
      <View style={{ flexDirection: "row", justifyContent: "space-between" }}><Txt size={13} weight="700" tone={t.muted}>Last 7 days</Txt><Txt size={13} weight="700">{rupees(sum)}</Txt></View>
      <View style={{ flexDirection: "row", gap: 8 }}>{week.map((d, i) => (
        <View key={d.date} style={{ flex: 1, alignItems: "center", gap: 4 }}>
          <View style={{ height: 56, width: "100%", justifyContent: "flex-end" }}><View style={{ height: Math.max(4, Math.round((Math.max(0, d.total) / max) * 56)), borderRadius: 6, backgroundColor: i === week.length - 1 ? t.primary : d.total > 0 ? "#A9D3C2" : t.line }} /></View>
          <Txt size={11} weight={i === week.length - 1 ? "700" : "400"} tone={t.muted}>{day(d.date)}</Txt>
        </View>
      ))}</View>
    </View>
  );
}

const DocLine = ({ d, first, href, badge }: { d: SalesDocItem; first: boolean; href: string; badge: ReactNode }) => <Row first={first} href={href} title={d.partyName} sub={`${d.number || "Draft"} · ${shortDate(d.date)}`} right={<><Txt size={14} weight="700">{rupees(d.total)}</Txt>{badge}</>} />;

export function SalesCard({ dash, tick }: { dash: Dash | null; tick: number }) {
  const load = useLoad(async () => {
    const [inv, quotes] = await Promise.all([api.get<SalesDocPage>("/sales/docs", { kind: "invoice", limit: 3 }), api.get<SalesDocPage>("/sales/docs", { kind: "quotation", state: "open", limit: 100 })]);
    return { inv: inv.items, quotes: quotes.items.length, more: !!quotes.nextCursor };
  }, [tick]);
  return (
    <Dept icon="receipt" title="Sales" sub="Quotations, orders and invoices" href="/invoices">
      {dash ? <><Figures items={[{ label: "Today", value: rupees(dash.salesToday), note: many(dash.invoicesToday, "invoice") }, { label: "This month", value: rupees(dash.salesMonth), note: "after returns" }]} /><Week trend={dash.trend} /></> : null}
      <Async load={load}>{(d) => (
        <>
          <Lines>
            {dash ? <Line label="Overdue from customers" note={dash.overdue.parties > 0 ? many(dash.overdue.parties, "customer") : undefined} value={rupees(dash.overdue.amount)} bad={dash.overdue.amount > 0} href="/reports/ageing" /> : null}
            {dash ? <Line label="Orders to pack" value={dash.todo.ordersToPack} href="/invoices?type=order&f=to_pack" /> : null}
            <Line label="Open quotations" value={d.more ? "100+" : d.quotes} href="/invoices?type=quotation&f=open" />
          </Lines>
          <Latest title="Latest invoices" none={d.inv.length ? undefined : "No invoices yet. Tap + to make the first."}>{d.inv.map((x, i) => { const st = docStatus(x); return <DocLine key={x.id} d={x} first={i === 0} href={`/invoice/${x.id}`} badge={<Badge label={st} tone={st === "Paid" ? "good" : st === "Unpaid" ? "warn" : "muted"} />} />; })}</Latest>
        </>
      )}</Async>
    </Dept>
  );
}

export function PurchaseCard({ tick }: { tick: number }) {
  const load = useLoad(async () => {
    const po = (status: string) => api.get<PurchaseOrderPage>("/purchase/orders", { status, limit: 100 });
    const [sum, late, bills, sent, part] = await Promise.all([api.get<DocSummary>("/purchase/summary"), api.get<SalesDocPage>("/purchase/docs", { kind: "bill", pay: "overdue", limit: 100 }), api.get<SalesDocPage>("/purchase/docs", { kind: "bill", limit: 3 }), po("sent"), po("part_received")]);
    return { sum, late: owedLate(late.items), bills: bills.items, come: toReceive([...sent.items, ...part.items]) };
  }, [tick]);
  return (
    <Dept icon="cart" title="Purchase" sub="Purchase orders and vendor bills" href="/purchase">
      <Async load={load}>{(d) => (
        <>
          <Figures items={[{ label: "This month", value: rupees(d.sum.billed), note: many(d.sum.billedCount, "bill") }, { label: "To pay in 7 days", value: rupees(d.sum.dueWeek), note: many(d.sum.dueWeekCount, "bill") }]} />
          <Lines>
            <Line label="Overdue to vendors" note={d.late.n > 0 ? many(d.late.n, "bill") : undefined} value={rupees(d.late.amount)} bad={d.late.amount > 0} href="/purchase?f=overdue" />
            <Line label="Orders to receive" value={d.come} href="/purchase/orders" />
          </Lines>
          <Latest title="Latest vendor bills" none={d.bills.length ? undefined : "No vendor bills yet. Tap + to add one."}>{d.bills.map((x, i) => { const st = billState(x, todayIso()); return <DocLine key={x.id} d={x} first={i === 0} href={`/purchase/${x.id}`} badge={<Badge label={st.label} tone={st.tone} />} />; })}</Latest>
        </>
      )}</Async>
    </Dept>
  );
}

export function ProductionCard({ tick }: { tick: number }) {
  const load = useLoad(async () => {
    const [plans, floor, jobs, make] = await Promise.all([api.get<PlanRow[]>("/production-plans"), api.get<ShopFloor>("/shop-floor"), api.get<JobWorkRow[]>("/job-works"), api.get<PlanSuggestion[]>("/production-suggestions")]);
    return { m: makingNow(plans, floor, jobs, todayIso()), make: make.length };
  }, [tick]);
  return (
    <Dept icon="factory" title="Production" sub="Orders, shop floor and job work" href="/production">
      <Async load={load}>{({ m, make }) => (
        <>
          <Figures items={[{ label: "Planned", value: m.planned }, { label: "Making", value: m.making }, { label: "Late", value: m.late, bad: m.late > 0 }]} />
          <Lines>
            <Line label="Work going on now" note={m.ready > 0 ? `${many(m.ready, "step")} ready to start` : undefined} value={m.doing} href="/shop-floor" />
            <Line label="Job work with parties" note={m.jobsLate > 0 ? `${m.jobsLate} late` : undefined} value={m.jobs} bad={m.jobsLate > 0} href="/jobwork" />
            <Line label="Low stock to make" value={make} href="/production" />
          </Lines>
          <Latest title="Next to finish" none={m.next.length ? undefined : "Nothing is being made. Tap + to start."}>{m.next.map((p, i) => <Row key={p.id} first={i === 0} href={`/production/${p.id}`} title={p.item} sub={[p.number, `Qty ${p.qty}`, p.step, p.dueDate ? `Due ${shortDate(p.dueDate)}` : ""].filter(Boolean).join(" · ")} right={<Badge label={PLAN_LABEL[p.status]} tone={PLAN_TONE[p.status]} />} />)}</Latest>
        </>
      )}</Async>
    </Dept>
  );
}

/** For someone who only looks after stock. */
export const StockCard = () => <Dept icon="box" title="Stock" sub="What you have and where" href="/stock"><Lines><Line label="Products" value="" href="/catalog" /><Line label="Stock count" value="" href="/stock-count" /></Lines></Dept>;
