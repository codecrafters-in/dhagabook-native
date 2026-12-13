import { useState } from "react";
import { View } from "react-native";
import type { PlanRow, PlanSuggestion } from "@dhagabook/shared";
import { api } from "../../lib/client";
import { useLoad } from "../../lib/hooks";
import { shortDate } from "../../lib/format";
import { filterPlans, PLAN_LABEL, PLAN_TONE, type PlanTab } from "../../lib/prod-logic";
import { Async, Badge, Card, Chips, Empty, Field, Row, Screen, Txt, go, t } from "../../lib/ui";

const KPI = [["planned", "Planned"], ["in_progress", "In progress"], ["done", "Done"]] as const;

/** Production plan: what to make, how much and by when. */
export default function Production() {
  const [tab, setTab] = useState<PlanTab>("open");
  const [q, setQ] = useState("");
  const plans = useLoad(() => api.get<PlanRow[]>("/production-plans"));
  const sug = useLoad(() => api.get<PlanSuggestion[]>("/production-suggestions").catch(() => [] as PlanSuggestion[]));
  const fab = { label: "New plan", href: "/production/new" };
  return (
    <Screen title="Production plan" back="/menu" fab={fab} refresh={plans}>
      <Async load={plans}>{(rows) => {
        const shown = filterPlans(rows, tab, q);
        return (
          <>
            <View style={{ flexDirection: "row", gap: 8 }}>
              {KPI.map(([st, label]) => <View key={st} style={{ flex: 1, backgroundColor: t.surface, borderWidth: 1, borderColor: t.line, borderRadius: 14, padding: 10 }}><Txt size={12} tone={t.muted}>{label}</Txt><Txt size={20} weight="700">{rows.filter((r) => r.status === st).length}</Txt></View>)}
            </View>
            {(sug.data?.length ?? 0) > 0 ? (
              <Card title="Suggested to make">
                <Txt size={12} tone={t.muted}>Products out of stock or low that have a bill of materials.</Txt>
                {sug.data!.map((x, i) => {
                  const short = x.components.filter((c) => c.short);
                  return <Row key={x.bomId} first={i === 0} title={x.item} sub={`${x.reason === "out" ? "Out of stock" : `Low: ${x.onHand} left, alert at ${x.alertBelow}`}${x.openQty > 0 ? ` · ${x.openQty} already planned` : ""} · ${short.length ? `Short of ${short.map((c) => c.name).join(", ")}` : x.components.length ? "Materials in stock" : "No materials listed"}`}
                    right={<><Txt size={13} weight="700">Make {x.suggestQty}</Txt><Badge label="Plan" tone="good" /></>}
                    onPress={() => go(`/production/new?bomId=${x.bomId}&variantId=${x.variantId}&item=${encodeURIComponent(x.item)}&qty=${x.suggestQty}`)} />;
                })}
              </Card>
            ) : null}
            <Field value={q} onChangeText={setQ} placeholder="Search plan or item" returnKeyType="search" />
            <Chips value={tab} onChange={setTab} items={[{ value: "open", label: "Open" }, { value: "done", label: "Done" }, { value: "all", label: "All" }]} />
            {shown.length === 0 ? <Empty title="No production plans here yet" hint="Plan what to make and by when." action={q ? undefined : fab} /> : shown.map((r, i) => (
              <Row key={r.id} first={i === 0} href={`/production/${r.id}`} title={r.item} sub={`${r.number} · Qty ${r.qty}${r.dueDate ? ` · Due ${shortDate(r.dueDate)}` : ""}${r.status === "done" && !r.stockPosted ? " · Stock not updated" : ""}`}
                right={<Badge label={PLAN_LABEL[r.status]} tone={PLAN_TONE[r.status]} />} />
            ))}
          </>
        );
      }}</Async>
    </Screen>
  );
}
