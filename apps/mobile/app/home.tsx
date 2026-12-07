import { Pressable, View } from "react-native";
import type { Company, DashboardData, DashboardExtra, DocSummary } from "@dhagabook/shared";
import { api } from "../lib/client";
import { useLoad } from "../lib/hooks";
import { inr, rupees } from "../lib/format";
import { Async, Card, IconButton, Row, Screen, Txt, go, t } from "../lib/ui";

const TILES = [["New bill", "/quick-sale", "▤"], ["Scan", "/scan", "▣"], ["Payment", "/payment", "₹"], ["Labels", "/labels", "◈"]] as const;

export default function Home() {
  const load = useLoad(async () => {
    const [dash, company, sum, me] = await Promise.all([
      api.get<DashboardData & DashboardExtra>("/reports/dashboard"), api.get<Company>("/company"),
      api.get<DocSummary>("/sales/summary"), api.me(),
    ]);
    return { dash, company, sum, me };
  });
  return (
    <Screen tab="Home" scroll>
      <Async load={load}>{({ dash, company, sum, me }) => {
        const bars = dash.trend.slice(-7);
        const max = Math.max(1, ...bars.map((b) => b.total));
        return (
          <>
            <View style={{ flexDirection: "row", alignItems: "center", gap: 10, marginHorizontal: -4 }}>
              <View style={{ width: 32, height: 32, borderRadius: 10, backgroundColor: t.primary, alignItems: "center", justifyContent: "center" }}><Txt weight="700" tone={t.primaryOnColor}>≈</Txt></View>
              <View style={{ flex: 1 }}>
                <Txt size={15} weight="700">{company.tradeName || company.legalName || "Your company"}</Txt>
                <Txt size={12} tone={t.muted}>Hi {me.email.split("@")[0]}</Txt>
              </View>
              <IconButton glyph="⌕" label="Search" onPress={() => go("/catalog")} />
              <IconButton glyph="◉" label="Notifications" onPress={() => go("/notifications")} />
            </View>
            <View style={{ flexDirection: "row", gap: 10 }}>
              <View style={{ flex: 1, backgroundColor: t.receive.bg, borderRadius: 16, padding: 14 }}><Txt size={12} weight="600" tone={t.receive.text}>To receive</Txt><Txt size={22} weight="700">{rupees(dash.receivable)}</Txt></View>
              <View style={{ flex: 1, backgroundColor: t.pay.bg, borderRadius: 16, padding: 14 }}><Txt size={12} weight="600" tone={t.pay.text}>To pay</Txt><Txt size={22} weight="700">{rupees(dash.payable)}</Txt></View>
            </View>
            <View style={{ flexDirection: "row" }}>
              {TILES.map(([label, href, glyph]) => (
                <Pressable key={label} onPress={() => go(href)} style={{ flex: 1, alignItems: "center", gap: 6 }}>
                  <View style={{ width: 56, height: 56, borderRadius: 18, backgroundColor: t.primaryTint, alignItems: "center", justifyContent: "center" }}><Txt size={24} tone={t.primary}>{glyph}</Txt></View>
                  <Txt size={12} weight="600">{label}</Txt>
                </Pressable>
              ))}
            </View>
            <Card title="Today's sales" action={{ label: "Report", href: "/reports" }}>
              <Txt size={26} weight="700">{rupees(dash.salesToday)}</Txt>
              <Txt size={13} tone={t.muted}>{dash.invoicesToday} invoices today, {rupees(dash.salesMonth)} this month</Txt>
              <View style={{ flexDirection: "row", alignItems: "flex-end", gap: 6, height: 56 }}>
                {bars.map((b, i) => <View key={b.date} style={{ flex: 1, height: Math.max(4, (b.total / max) * 56), borderRadius: 6, backgroundColor: i === bars.length - 1 ? t.primary : t.chartBar }} />)}
              </View>
            </Card>
            <Card title="Needs attention">
              {sum.einvPending > 0 ? <Row first title={`${sum.einvPending} invoices to create e-invoice`} sub="Tap to create IRN" href="/gst" /> : null}
              {dash.low.map((l, i) => <Row key={l.productId} first={i === 0 && sum.einvPending === 0} title={`${l.name} is low`} sub={`${inr(l.qty)} m left`} href={`/product/${l.productId}`} />)}
              {sum.einvPending === 0 && dash.low.length === 0 ? <Txt size={13} tone={t.muted}>Nothing needs attention.</Txt> : null}
            </Card>
          </>
        );
      }}</Async>
    </Screen>
  );
}
