import { Pressable, View } from "react-native";
import { useFocusEffect } from "expo-router";
import { useCallback } from "react";
import type { Company, DashboardData, SalesDocPage } from "@dhagabook/shared";
import { api } from "../lib/client";
import { useLoad } from "../lib/hooks";
import { unreadCount } from "../lib/alerts";
import { fetchAlerts } from "../lib/alerts-data";
import { docStatus } from "../lib/forms";
import { rupees, shortDate } from "../lib/format";
import { Async, Badge, Card, Empty, Row, Screen, Txt, go, t } from "../lib/ui";

const TILES = [["New bill", "/quick-sale", "▤"], ["Add party", "/party/new", "☺"], ["Receive payment", "/payment", "₹"], ["Add expense", "/expense/new", "−"]] as const;

export default function Home() {
  const load = useLoad(async () => {
    const [dash, company, recent, me] = await Promise.all([
      api.get<DashboardData>("/reports/dashboard"), api.get<Company>("/company"),
      api.get<SalesDocPage>("/sales/docs", { kind: "invoice", limit: 5 }), api.me(),
    ]);
    return { dash, company, recent: recent.items, me };
  });
  const alerts = useLoad(fetchAlerts);
  // Coming back from the Alerts screen: refresh the unread count.
  useFocusEffect(useCallback(() => { alerts.reload(); }, [alerts.reload]));
  const unread = alerts.data ? unreadCount(alerts.data.alerts, alerts.data.state.read) : 0;
  const refresh = { ...load, loading: load.loading || alerts.loading, reload: () => { load.reload(); alerts.reload(); } };
  return (
    <Screen tab="Home" scroll refresh={refresh}>
      <Async load={load}>{({ dash, company, recent, me }) => (
        <>
          <View style={{ flexDirection: "row", alignItems: "center", gap: 10, marginHorizontal: -4 }}>
            <View style={{ width: 32, height: 32, borderRadius: 10, backgroundColor: t.primary, alignItems: "center", justifyContent: "center" }}><Txt weight="700" tone={t.primaryOnColor}>≈</Txt></View>
            <View style={{ flex: 1 }}>
              <Txt size={15} weight="700">{company.tradeName || company.legalName || "Your company"}</Txt>
              <Txt size={12} tone={t.muted}>Hi {me.email.split("@")[0]}</Txt>
            </View>
            <Pressable accessibilityRole="button" accessibilityLabel={unread ? `Alerts, ${unread} unread` : "Alerts"} onPress={() => go("/notifications")} style={{ width: 44, height: 44, alignItems: "center", justifyContent: "center" }}>
              <Txt size={22}>🔔</Txt>
              {unread > 0 ? <View style={{ position: "absolute", top: 2, right: 0, minWidth: 18, height: 18, borderRadius: 9, backgroundColor: t.alert, alignItems: "center", justifyContent: "center", paddingHorizontal: 4 }}><Txt size={11} weight="700" tone={t.primaryOnColor}>{unread > 9 ? "9+" : unread}</Txt></View> : null}
            </Pressable>
          </View>
          <Pressable accessibilityRole="search" accessibilityLabel="Search" onPress={() => go("/search")} style={{ minHeight: 48, borderRadius: 14, borderWidth: 1, borderColor: t.line, backgroundColor: t.surface, flexDirection: "row", alignItems: "center", gap: 10, paddingHorizontal: 14 }}>
            <Txt size={16} tone={t.muted}>⌕</Txt><Txt size={15} tone={t.muted}>Search customers, invoices, items</Txt>
          </Pressable>
          <View style={{ flexDirection: "row", gap: 10 }}>
            <Pressable accessibilityRole="button" onPress={() => go("/parties")} style={{ flex: 1, backgroundColor: t.receive.bg, borderRadius: 16, padding: 14 }}><Txt size={12} weight="600" tone={t.receive.text}>To receive</Txt><Txt size={22} weight="700">{rupees(dash.receivable)}</Txt></Pressable>
            <Pressable accessibilityRole="button" onPress={() => go("/parties?kind=vendor")} style={{ flex: 1, backgroundColor: t.pay.bg, borderRadius: 16, padding: 14 }}><Txt size={12} weight="600" tone={t.pay.text}>To pay</Txt><Txt size={22} weight="700">{rupees(dash.payable)}</Txt></Pressable>
          </View>
          <View style={{ flexDirection: "row" }}>
            {TILES.map(([label, href, glyph]) => (
              <Pressable key={label} accessibilityRole="button" onPress={() => go(href)} style={{ flex: 1, alignItems: "center", gap: 6, minHeight: 44 }}>
                <View style={{ width: 56, height: 56, borderRadius: 18, backgroundColor: t.primaryTint, alignItems: "center", justifyContent: "center" }}><Txt size={24} tone={t.primary}>{glyph}</Txt></View>
                <Txt size={12} weight="600" style={{ textAlign: "center" }}>{label}</Txt>
              </Pressable>
            ))}
          </View>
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
