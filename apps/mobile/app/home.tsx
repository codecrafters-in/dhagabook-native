import { Pressable, View } from "react-native";
import type { Company, DashboardData, SalesDocPage } from "@dhagabook/shared";
import { api } from "../lib/client";
import { useLoad } from "../lib/hooks";
import { docStatus } from "../lib/forms";
import { rupees, shortDate } from "../lib/format";
import { Async, Badge, Card, Empty, IconButton, Row, Screen, Txt, go, t } from "../lib/ui";

const TILES = [["New bill", "/quick-sale", "▤"], ["Add party", "/party/new", "☺"], ["Receive payment", "/payment", "₹"], ["Add expense", "/expense/new", "−"]] as const;

export default function Home() {
  const load = useLoad(async () => {
    const [dash, company, recent, me] = await Promise.all([
      api.get<DashboardData>("/reports/dashboard"), api.get<Company>("/company"),
      api.get<SalesDocPage>("/sales/docs", { kind: "invoice", limit: 5 }), api.me(),
    ]);
    return { dash, company, recent: recent.items, me };
  });
  return (
    <Screen tab="Home" scroll>
      <Async load={load}>{({ dash, company, recent, me }) => (
        <>
          <View style={{ flexDirection: "row", alignItems: "center", gap: 10, marginHorizontal: -4 }}>
            <View style={{ width: 32, height: 32, borderRadius: 10, backgroundColor: t.primary, alignItems: "center", justifyContent: "center" }}><Txt weight="700" tone={t.primaryOnColor}>≈</Txt></View>
            <View style={{ flex: 1 }}>
              <Txt size={15} weight="700">{company.tradeName || company.legalName || "Your company"}</Txt>
              <Txt size={12} tone={t.muted}>Hi {me.email.split("@")[0]}</Txt>
            </View>
            <IconButton glyph="◉" label="Notifications" onPress={() => go("/notifications")} />
          </View>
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
