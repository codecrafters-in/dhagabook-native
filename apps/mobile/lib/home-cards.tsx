import { Fragment } from "react";
import { Pressable, View } from "react-native";
import type { AttendanceGrid, DashboardData, DashboardExtra, DocSummary, JobWorkRow, LeaveRow, PaymentSummary, PlanRow, PlanSuggestion, PurchaseOrderItem, SalesDocItem, ShopFloor, StockOverview, TodayRow } from "@dhagabook/shared";
import { allRows } from "./all-rows";
import { api } from "./client";
import { rupees, shortDate, todayIso } from "./format";
import { dayCount, makingNow, toReceive } from "./home-logic";
import { useLoad, type Loaded } from "./hooks";
import type { IconName } from "./icons";
import { Async, Card, Ico, Txt, go, t } from "./ui";

export type Dash = DashboardData & DashboardExtra;
const many = (n: number, one: string, more = `${one}s`) => `${n} ${n === 1 ? one : more}`;
const monthStart = () => `${todayIso().slice(0, 7)}-01`;

/** One figure; tapping it opens the list behind it. `bad` marks what is late. */
interface Fig { label: string; value: string | number; note?: string; bad?: boolean; good?: boolean; href: string }
const Tile = ({ f }: { f: Fig }) => (
  <Pressable accessibilityRole="button" accessibilityLabel={`${f.label}: ${f.value}${f.note ? `, ${f.note}` : ""}`} onPress={() => go(f.href)} style={{ flex: 1, minHeight: 58, borderRadius: 14, backgroundColor: f.bad ? t.pay.bg : f.good ? t.receive.bg : t.bg, paddingHorizontal: 11, paddingVertical: 10, gap: 1 }}>
    <Txt size={12} weight="600" tone={f.bad ? t.pay.text : f.good ? t.receive.text : t.muted}>{f.label}</Txt>
    <Txt size={18} weight="700" lines={1}>{f.value}</Txt>
    {f.note ? <Txt size={12} tone={t.muted}>{f.note}</Txt> : null}
  </Pressable>
);

/** One department: its name with a way in, then rows of figures. */
function Dept<T>({ icon, title, sub, href, load, rows }: { icon: IconName; title: string; sub: string; href: string; load: Loaded<T>; rows: (d: NonNullable<T>) => Fig[][] }) {
  return (
    <Card>
      <Pressable accessibilityRole="button" accessibilityLabel={`Open ${title}`} onPress={() => go(href)} style={{ minHeight: 44, flexDirection: "row", alignItems: "center", gap: 12 }}>
        <View style={{ width: 40, height: 40, borderRadius: 12, backgroundColor: t.primary, alignItems: "center", justifyContent: "center" }}><Ico n={icon} size={20} color={t.primaryOnColor} /></View>
        <View style={{ flex: 1 }}><Txt size={17} weight="700">{title}</Txt><Txt size={12} tone={t.muted}>{sub}</Txt></View>
        <Ico n="next" size={18} color={t.muted} />
      </Pressable>
      <Async load={load}>{(d) => <View style={{ gap: 8 }}>{rows(d).map((r) => <Fragment key={r[0]?.label}><View style={{ flexDirection: "row", gap: 8 }}>{r.map((f) => <Tile key={f.label} f={f} />)}</View></Fragment>)}</View>}</Async>
    </Card>
  );
}

/** How many there are and what they add up to, over the same rows the list shows. */
async function count<T>(path: string, q: Record<string, string>, amount: (x: T) => number = () => 0) {
  const { all, more } = await allRows<T>(path, { archived: "0", ...q }), plus = more ? "+" : "";
  return { n: more ? `${all.length}+` : all.length, sum: `${rupees(all.reduce((a, x) => a + amount(x), 0))}${plus}`, any: all.length > 0, all };
}
const live = (r: SalesDocItem) => r.status !== "cancelled";
/** Credit or debit notes of this month, without the cancelled ones. */
async function returns(path: string, kind: string) { const r = (await count<SalesDocItem>(path, { kind, from: monthStart(), to: todayIso() })).all.filter(live); return { n: r.length, sum: rupees(r.reduce((a, x) => a + x.total, 0)) }; }

export function SalesCard({ dash, tick }: { dash: Dash | null; tick: number }) {
  const load = useLoad(async () => {
    const of = (q: Record<string, string>, amount?: (x: SalesDocItem) => number) => count<SalesDocItem>("/sales/docs", { book: "gst", ...q }, amount);
    const [sum, pack, ready, quotes, unpaid, late, back] = await Promise.all([api.get<DocSummary>("/sales/summary"), of({ kind: "order", state: "to_pack" }), of({ kind: "order", state: "ready" }), of({ kind: "quotation", state: "open" }), of({ kind: "invoice", pay: "unpaid" }, (x) => x.outstanding), of({ kind: "invoice", pay: "overdue" }, (x) => x.outstanding), returns("/sales/docs", "credit_note")]);
    return { sum, pack, ready, quotes, unpaid, late, back };
  }, [tick]);
  return <Dept icon="receipt" title="Sales" sub="Orders, bills and returns" href="/invoices" load={load} rows={(d) => [
    [...(dash ? [{ label: "Sales today", value: rupees(dash.salesToday), note: `${many(dash.invoicesToday, "bill")}${dash.returnsToday.count > 0 ? `, less ${many(dash.returnsToday.count, "return")}` : ""}`, href: "/invoices?p=today" }] : []), { label: "Bills this month", value: rupees(d.sum.billed), note: many(d.sum.billedCount, "bill"), href: "/invoices?p=month" }],
    [{ label: "Orders to pack", value: d.pack.n, href: "/invoices?type=order&f=to_pack" }, { label: "Ready to send", value: d.ready.n, href: "/invoices?type=order&f=ready" }, { label: "Open estimates", value: d.quotes.n, href: "/invoices?type=quotation&f=open" }],
    [{ label: "Unpaid bills", value: d.unpaid.n, note: d.unpaid.sum, href: "/invoices?f=unpaid" }, { label: "Overdue bills", value: d.late.n, note: d.late.sum, bad: d.late.any, href: "/invoices?f=overdue" }],
    [{ label: "Returns this month", value: d.back.n, note: d.back.sum, href: "/credit-notes?month=1" }, ...(dash ? [{ label: "e-Way bills to make", value: dash.todo.ewayPending, note: "before goods travel", href: "/gst/eway?tab=draft" }] : [])],
  ]} />;
}

export function PurchaseCard({ tick }: { tick: number }) {
  const load = useLoad(async () => {
    const owed = (pay: string) => count<SalesDocItem>("/purchase/docs", { kind: "bill", pay }, (x) => x.outstanding), po = (status: string) => count<PurchaseOrderItem>("/purchase/orders", { status });
    const [sum, unpaid, late, sent, part, back] = await Promise.all([api.get<DocSummary>("/purchase/summary"), owed("unpaid"), owed("overdue"), po("sent"), po("part_received"), returns("/purchase/docs", "debit_note")]);
    return { sum, unpaid, late, come: toReceive([...sent.all, ...part.all]), back };
  }, [tick]);
  return <Dept icon="cart" title="Purchase" sub="Orders, purchase bills and returns" href="/purchase" load={load} rows={(d) => [
    [{ label: "Bills this month", value: rupees(d.sum.billed), note: many(d.sum.billedCount, "bill"), href: "/purchase?p=month" }, { label: "To pay in 7 days", value: rupees(d.sum.dueWeek), note: many(d.sum.dueWeekCount, "bill"), href: "/purchase?f=week" }],
    [{ label: "Unpaid bills", value: d.unpaid.n, note: d.unpaid.sum, href: "/purchase?f=unpaid" }, { label: "Overdue bills", value: d.late.n, note: d.late.sum, bad: d.late.any, href: "/purchase?f=overdue" }],
    [{ label: "Orders to receive", value: d.come, note: "goods still to come", href: "/purchase/orders?f=come" }, { label: "Returns this month", value: d.back.n, note: d.back.sum, href: "/purchase/debit-notes?month=1" }],
  ]} />;
}

export function ProductionCard({ tick }: { tick: number }) {
  const load = useLoad(async () => {
    const [plans, floor, jobs, make] = await Promise.all([api.get<PlanRow[]>("/production-plans"), api.get<ShopFloor>("/shop-floor"), api.get<JobWorkRow[]>("/job-works"), api.get<PlanSuggestion[]>("/production-suggestions")]);
    return { ...makingNow(plans, floor, jobs, todayIso()), make: make.length };
  }, [tick]);
  return <Dept icon="factory" title="Production" sub="Orders, shop floor and job work" href="/production" load={load} rows={(d) => [
    [{ label: "Planned", value: d.planned, href: "/production?f=planned" }, { label: "Making", value: d.making, href: "/production?f=making" }, { label: "Late", value: d.late, bad: d.late > 0, href: "/production?f=late" }],
    [{ label: "Steps going on", value: d.doing, note: `${d.ready} ready to start`, href: "/shop-floor?f=in_progress" }, { label: "At job work", value: d.jobs, note: `${d.jobsLate} late`, bad: d.jobsLate > 0, href: "/jobwork" }],
    ...(d.make > 0 ? [[{ label: "Low stock to make", value: many(d.make, "product"), href: "/production?f=make" }]] : []),
  ]} />;
}

export function AttendanceCard({ tick }: { tick: number }) {
  const load = useLoad(async () => {
    const day = todayIso(), [grid, board, leaves] = await Promise.all([api.get<AttendanceGrid>("/attendance", { month: day.slice(0, 7) }), api.get<TodayRow[]>("/attendance/today"), api.get<LeaveRow[]>("/leave-requests")]);
    return { ...dayCount(grid, board, day), ask: leaves.filter((l) => l.status === "pending").length };
  }, [tick]);
  const all = load.data?.all;
  return <Dept icon="staff" title="Attendance" sub={`Today, ${shortDate(todayIso())}${all === undefined ? "" : ` · ${many(all, "employee")}`}`} href="/attendance" load={load} rows={(d) => [
    [{ label: "Present", value: d.P, good: d.P > 0, href: "/attendance?f=P" }, { label: "Absent", value: d.A, bad: d.A > 0, href: "/attendance?f=A" }, { label: "On leave", value: d.L, href: "/attendance?f=L" }],
    [{ label: "Half day", value: d.H, href: "/attendance?f=H" }, { label: "Weekly off", value: d.W, href: "/attendance?f=W" }, { label: "Not marked", value: d.none, href: "/attendance?f=none" }],
    ...(d.ask > 0 ? [[{ label: "Leave requests waiting", value: d.ask, bad: true, href: "/staff/leave" }]] : []),
  ]} />;
}

export function MoneyCard({ dash, tick }: { dash: Dash | null; tick: number }) {
  const load = useLoad(() => api.get<PaymentSummary>("/payments-summary", { from: monthStart(), to: todayIso() }), [tick]);
  return <Dept icon="wallet" title="Payments" sub="This month" href="/payments" load={load} rows={(d) => [
    [{ label: "Received", value: rupees(d.received), note: many(d.receivedCount, "receipt"), href: "/payments?p=month" }, { label: "Paid", value: rupees(d.paid), note: many(d.paidCount, "payment"), href: "/payments?tab=payment&p=month" }],
    [...(dash ? [{ label: "Cash and bank now", value: rupees(dash.cashAndBank), href: "/cash-bank" }] : []), { label: "Cheques to clear", value: d.chequesPendingCount, note: d.chequesPendingCount > 0 ? rupees(d.chequesPending) : undefined, href: "/payments?tab=cheque" }],
  ]} />;
}

export function StockCard({ tick }: { tick: number }) {
  const load = useLoad(async () => (await api.get<StockOverview>("/stock/overview", { limit: 1 })).kpis, [tick]);
  return <Dept icon="box" title="Stock" sub="All godowns" href="/stock" load={load} rows={(d) => [
    [{ label: "Stock value", value: rupees(d.stockValue), note: "at purchase cost", href: "/stock" }, { label: "Designs in stock", value: d.designs, href: "/stock" }],
    [{ label: "Running low", value: d.belowAlert, bad: d.belowAlert > 0, href: "/stock?low=1" }, { label: "Slow moving", value: d.slowMoving, href: "/stock?slow=1" }],
  ]} />;
}
