import { Pressable, View } from "react-native";
import { groupAlerts, unreadCount, type Alert } from "../lib/alerts";
import { fetchAlerts, saveState } from "../lib/alerts-data";
import { useLoad } from "../lib/hooks";
import { Async, Button, Card, Empty, Screen, Txt, go, t } from "../lib/ui";

/** Overdue invoices, bills to pay, low stock and e-invoices waiting. Built from the books; "read" is remembered on this phone. */
export default function Notifications() {
  const load = useLoad(fetchAlerts);
  return (
    <Screen title="Alerts" back="/home" refresh={load}>
      <Async load={load}>{({ alerts, state, today }) => {
        if (alerts.length === 0) return <Empty title="You are all caught up" hint="Overdue payments, bills to pay and low stock will show here." action={{ label: "Back to Home", href: "/home" }} />;
        const g = groupAlerts(alerts, state.seen, today);
        const open = async (a: Alert) => { await saveState({ ...state, read: [...new Set([...state.read, a.id])] }); go(a.href); };
        const section = (title: string, list: Alert[]) => list.length === 0 ? null : (
          <Card title={title}>
            {list.map((a, i) => {
              const unread = !state.read.includes(a.id);
              return (
                <Pressable key={a.id} accessibilityRole="button" onPress={() => void open(a)} style={{ flexDirection: "row", gap: 10, minHeight: 60, paddingVertical: 10, borderTopWidth: i === 0 ? 0 : 1, borderTopColor: t.line, alignItems: "center" }}>
                  <View style={{ width: 10, height: 10, borderRadius: 5, backgroundColor: unread ? t.alert : "transparent" }} />
                  <View style={{ flex: 1, gap: 2 }}>
                    <Txt size={15} weight={unread ? "700" : "500"}>{a.title}</Txt>
                    <Txt size={13} tone={t.muted}>{a.text}</Txt>
                  </View>
                  <Txt tone={t.muted} size={18}>›</Txt>
                </Pressable>
              );
            })}
          </Card>
        );
        return (
          <>
            <Txt size={13} tone={t.muted}>{unreadCount(alerts, state.read)} unread of {alerts.length}</Txt>
            {section("Today", g.today)}
            {section("Earlier", g.earlier)}
            {unreadCount(alerts, state.read) > 0 ? <Button kind="ghost" label="Mark all as read" onPress={() => void saveState({ ...state, read: alerts.map((a) => a.id) }).then(load.reload)} /> : null}
          </>
        );
      }}</Async>
    </Screen>
  );
}
