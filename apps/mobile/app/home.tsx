import { Pressable, View } from "react-native";
import { useFocusEffect } from "expo-router";
import { useCallback } from "react";
import type { Company, DashboardData, SalesDocPage } from "@dhagabook/shared";
import { api } from "../lib/client";
import { useLoad } from "../lib/hooks";
import { unreadCount } from "../lib/alerts";
import { fetchAlerts } from "../lib/alerts-data";
import { addDays, docStatus } from "../lib/forms";
import { rupees, shortDate, todayIso } from "../lib/format";
import { Ico, type IconName } from "../lib/icons";
import { Async, Badge, Card, Empty, Row, Screen, Txt, go, t } from "../lib/ui";

const TILES: [string, string, IconName][] = [["New bill", "/quick-sale", "receipt"], ["Receive payment", "/payment", "wallet"], ["Add party", "/party/new", "users"], ["New purchase", "/purchase/new", "cart"], ["Add expense", "/expense/new", "tag"], ["Attendance", "/attendance", "staff"], ["Production", "/production", "factory"], ["More", "/menu", "menu"]];

/** Money due: unpaid invoices past their due date, and vendor bills overdue or due this week. */
async function loadDue() {
  const today = todayIso();
  const week = addDays(today, 7);
  const [inv, bills] = await Promise.all([
    api.get<SalesDocPage>("/sales/docs", { kind: "invoice", pay: "overdue", limit: 100 }).catch(() => null),
    api.get<SalesDocPage>("/purchase/docs", { pay: "unpaid", limit: 100 }).catch(() => null),
  ]);
  const sum = (xs: { outstanding: number }[]) => xs.reduce((a, x) => a + x.outstanding, 0);
  const owed = inv?.items ?? [];
  const bo = (bills?.items ?? []).filter((b) => b.dueDate && b.dueDate < today);
  const bw = (bills?.items ?? []).filter((b) => b.dueDate && b.dueDate >= today && b.dueDate <= week);
  return { overdueIn: sum(owed), overdueInN: owed.length, overdueOut: sum(bo), overdueOutN: bo.length, weekOut: sum(bw), weekOutN: bw.length };
}

export default function Home() {
  const load = useLoad(async () => {
    const [dash, company, recent, me] = await Promise.all([
      api.get<DashboardData>("/reports/dashboard"), api.get<Company>("/company"),
      api.get<SalesDocPage>("/sales/docs", { kind: "invoice", limit: 5 }), api.me(),
    ]);
    return { dash, company, recent: recent.items, me };
  });
  const due = useLoad(loadDue);
  const alerts = useLoad(fetchAlerts);
  // Coming back from the Alerts screen: refresh the unread count.
  useFocusEffect(useCallback(() => { alerts.reload(); }, [alerts.reload]));
  const unread = alerts.data ? unreadCount(alerts.data.alerts, alerts.data.state.read) : 0;
  const refresh = { ...load, loading: load.loading || alerts.loading, reload: () => { load.reload(); alerts.reload(); due.reload(); } };
  return (
    <Screen tab="Home" scroll refresh={refresh}>
      <Async load={load}>{({ dash, company, recent, me }) => (
        <>
          <View style={{ flexDirection: "row", alignItems: "center", gap: 10, marginHorizontal: -4 }}>
            <View style={{ width: 32, height: 32, borderRadius: 10, backgroundColor: t.primary, alignItems: "center", justifyContent: "center" }}><Ico n="logo" size={20} color={t.primaryOnColor} /></View>
            <View style={{ flex: 1 }}>
              <Txt size={15} weight="700">{company.tradeName || company.legalName || "Your team"}</Txt>
              <Txt size={12} tone={t.muted}>Hi {me.email.split("@")[0]}</Txt>
            </View>
            <Pressable accessibilityRole="button" accessibilityLabel={unread ? `Alerts, ${unread} unread` : "Alerts"} onPress={() => go("/notifications")} style={{ width: 44, height: 44, alignItems: "center", justifyContent: "center" }}>
              <Ico n="bell" size={22} color={t.ink} />
              {unread > 0 ? <View style={{ position: "absolute", top: 2, right: 0, minWidth: 18, height: 18, borderRadius: 9, backgroundColor: t.alert, alignItems: "center", justifyContent: "center", paddingHorizontal: 4 }}><Txt size={11} weight="700" tone={t.primaryOnColor}>{unread > 9 ? "9+" : unread}</Txt></View> : null}
            </Pressable>
          </View>
          <Pressable accessibilityRole="search" accessibilityLabel="Search" onPress={() => go("/search")} style={{ minHeight: 48, borderRadius: 14, borderWidth: 1, borderColor: t.line, backgroundColor: t.surface, flexDirection: "row", alignItems: "center", gap: 10, paddingHorizontal: 14 }}>
            <Ico n="search" size={18} color={t.muted} /><Txt size={15} tone={t.muted}>Search customers, invoices, items</Txt>
          </Pressable>
          <View style={{ flexDirection: "row", gap: 10 }}>
            <Pressable accessibilityRole="button" onPress={() => go("/parties")} style={{ flex: 1, backgroundColor: t.receive.bg, borderRadius: 16, padding: 14 }}><Txt size={12} weight="600" tone={t.receive.text}>To receive</Txt><Txt size={22} weight="700">{rupees(dash.receivable)}</Txt></Pressable>
            <Pressable accessibilityRole="button" onPress={() => go("/parties?kind=vendor")} style={{ flex: 1, backgroundColor: t.pay.bg, borderRadius: 16, padding: 14 }}><Txt size={12} weight="600" tone={t.pay.text}>To pay</Txt><Txt size={22} weight="700">{rupees(dash.payable)}</Txt></Pressable>
          </View>
          <View style={{ flexDirection: "row", flexWrap: "wrap", rowGap: 12 }}>
            {TILES.map(([label, href, icon]) => (
              <Pressable key={label} accessibilityRole="button" onPress={() => go(href)} style={{ width: "25%", alignItems: "center", gap: 6, minHeight: 44 }}>
                <View style={{ width: 52, height: 52, borderRadius: 16, backgroundColor: t.primaryTint, alignItems: "center", justifyContent: "center" }}><Ico n={icon} size={22} color={t.primary} /></View>
                <Txt size={12} weight="600" style={{ textAlign: "center" }}>{label}</Txt>
              </Pressable>
            ))}
          </View>
          <Async load={due}>{(d) => (d.overdueInN + d.overdueOutN + d.weekOutN === 0 ? null : (
            <Card title="Due and overdue">
              {d.overdueInN > 0 ? <Row first title="Overdue from customers" sub={`${d.overdueInN} invoice${d.overdueInN === 1 ? "" : "s"} past due date`} right={<Txt size={14} weight="700" tone={t.alert}>{rupees(d.overdueIn)}</Txt>} href="/invoices" /> : null}
              {d.overdueOutN > 0 ? <Row first={d.overdueInN === 0} title="Overdue to vendors" sub={`${d.overdueOutN} bill${d.overdueOutN === 1 ? "" : "s"} past due date`} right={<Txt size={14} weight="700" tone={t.alert}>{rupees(d.overdueOut)}</Txt>} href="/purchase" /> : null}
              {d.weekOutN > 0 ? <Row first={d.overdueInN + d.overdueOutN === 0} title="To pay this week" sub={`${d.weekOutN} bill${d.weekOutN === 1 ? "" : "s"} due in 7 days`} right={<Txt size={14} weight="700">{rupees(d.weekOut)}</Txt>} href="/purchase" /> : null}
            </Card>))}</Async>
          <Card title="Recent invoices" action={recent.length ? { label: "See all", href: "/invoices" } : undefined}>
            {recent.length === 0 ? <Empty title="No invoices yet" hint="Make your first bill." action={{ label: "New bill", href: "/quick-sale" }} /> : recent.map((d, i) => {
              const st = docStatus(d);
              return <Row key={d.id} first={i === 0} href={`/invoice/${d.id}`} title={d.partyName} sub={`${d.number || "Draft"} · ${shortDate(d.date)}`} right={<><Txt size={14} weight="700">{rupees(d.total)}</Txt><Badge label={st} tone={st === "Paid" ? "good" : st === "Unpaid" ? "warn" : "muted"} /></>} />;
            })}
          </Card>
        </>
      )}</Async>
    </Screen>
  );
}
