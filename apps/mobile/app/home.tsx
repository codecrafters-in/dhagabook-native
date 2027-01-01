import { useEffect, useState } from "react";
import { Pressable, View } from "react-native";
import { router } from "expo-router";
import { planLines, type Company } from "@dhagabook/shared";
import { refreshAccess, useAccess } from "../lib/access";
import { ApiError } from "../lib/api";
import { unreadCount } from "../lib/alerts";
import { fetchAlerts } from "../lib/alerts-data";
import { api } from "../lib/client";
import { rupees } from "../lib/format";
import { AttendanceCard, MoneyCard, ProductionCard, PurchaseCard, SalesCard, StockCard, type Dash } from "../lib/home-cards";
import { useLoad } from "../lib/hooks";
import { Async, Ico, MenuButton, Screen, Txt, go, t } from "../lib/ui";

/** Someone whose role may not see a figure gets Home without it, not an error. */
const mayFail = <T,>(p: Promise<T>): Promise<T | null> => p.catch((x: unknown) => { if (x instanceof ApiError && x.status === 403) return null; throw x; });
const icon = { width: 44, height: 44, alignItems: "center", justifyContent: "center" } as const;

/** Home: money to come and go, then a short summary of each department. Making something new is under +. */
export default function Home() {
  const a = useAccess(), [tick, setTick] = useState(0);
  const load = useLoad(async () => {
    const [dash, company, me] = await Promise.all([mayFail(api.get<Dash>("/reports/dashboard")), mayFail(api.get<Company>("/company")), api.me()]);
    return { dash, company, me };
  }, [tick]);
  const alerts = useLoad(fetchAlerts, [tick]);
  useEffect(() => { if (a.role === "employee") router.replace("/my-attendance"); }, [a.role]);
  const unread = alerts.data ? unreadCount(alerts.data.alerts, alerts.data.state.read) : 0;
  const plan = planLines(a);
  const sales = a.can("sales", "view"), purchase = a.can("purchase", "view"), making = a.mods.production && a.can("production", "view");
  const money = (label: string, value: number, note: string, href: string, c: { bg: string; text: string }) => (
    <Pressable accessibilityRole="button" onPress={() => go(href)} style={{ flex: 1, backgroundColor: c.bg, borderRadius: 18, padding: 14, gap: 2 }}><Txt size={13} weight="600" tone={c.text}>{label}</Txt><Txt size={22} weight="700" lines={1}>{rupees(value)}</Txt><Txt size={12} tone={t.muted}>{note}</Txt></Pressable>
  );
  return (
    <Screen tab="Home" scroll refresh={{ ...load, reload: () => { void refreshAccess(); setTick((n) => n + 1); } }}>
      <Async load={load}>{({ dash, company, me }) => (
        <>
          <View style={{ flexDirection: "row", alignItems: "center", gap: 6, marginHorizontal: -10 }}>
            <MenuButton />
            <View style={{ flex: 1 }}>
              <Txt size={16} weight="700" lines={1}>{company?.tradeName || company?.legalName || a.teamName || "Your team"}</Txt>
              <Txt size={12} tone={t.muted} lines={1}>Hi {me.name || me.email.split("@")[0]}</Txt>
            </View>
            <Pressable accessibilityRole="button" accessibilityLabel="Search" onPress={() => go("/search")} style={icon}><Ico n="search" size={21} color={t.ink} /></Pressable>
            <Pressable accessibilityRole="button" accessibilityLabel={unread ? `Alerts, ${unread} unread` : "Alerts"} onPress={() => go("/notifications")} style={icon}>
              <Ico n="bell" size={21} color={t.ink} />
              {unread > 0 ? <View style={{ position: "absolute", top: 2, right: 0, minWidth: 18, height: 18, borderRadius: 9, backgroundColor: t.alert, alignItems: "center", justifyContent: "center", paddingHorizontal: 4 }}><Txt size={11} weight="700" tone={t.primaryOnColor}>{unread > 9 ? "9+" : unread}</Txt></View> : null}
            </Pressable>
          </View>
          {/* No button or link to pay here: Google Play does not allow one. */}
          {plan ? (
            <View accessibilityRole="alert" style={{ backgroundColor: (plan.bad ? t.pay : t.receive).bg, borderRadius: 18, padding: 14, gap: 2 }}>
              <Txt weight="700" tone={(plan.bad ? t.pay : t.receive).text}>{plan.title}</Txt>
              <Txt size={13}>{plan.text}</Txt>
            </View>
          ) : null}
          {dash ? <View style={{ flexDirection: "row", gap: 10 }}>
            {money("To receive", dash.receivable, `from ${dash.receivableParties} ${dash.receivableParties === 1 ? "party" : "parties"}`, "/parties?bal=1", t.receive)}
            {money("To pay", dash.payable, `to ${dash.payableParties} ${dash.payableParties === 1 ? "supplier" : "suppliers"}`, "/parties?kind=vendor&bal=1", t.pay)}
          </View> : null}
          {sales ? <SalesCard dash={dash} tick={tick} /> : null}
          {purchase ? <PurchaseCard tick={tick} /> : null}
          {making ? <ProductionCard tick={tick} /> : null}
          {a.mods.staff && a.can("hr", "view") ? <AttendanceCard tick={tick} /> : null}
          {a.can("payments", "view") ? <MoneyCard dash={dash} tick={tick} /> : null}
          {a.can("stock", "view") ? <StockCard tick={tick} /> : null}
        </>
      )}</Async>
    </Screen>
  );
}
