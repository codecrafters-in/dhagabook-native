import { useState } from "react";
import { View } from "react-native";
import { router, useLocalSearchParams } from "expo-router";
import type { TransferDetail } from "@dhagabook/shared";
import { useAccess } from "../../../lib/access";
import { api } from "../../../lib/client";
import { friendlyError } from "../../../lib/errors";
import { inr, shortDate } from "../../../lib/format";
import { useLoad } from "../../../lib/hooks";
import { ConfirmSheet } from "../../../lib/sheets";
import { Async, Badge, Button, Card, Field, Note, Screen, Txt, t } from "../../../lib/ui";

const LABEL = { transit: "On the way", received: "Received", cancelled: "Cancelled" } as const;

/** One stock transfer: receive all of it or a part, send it back, or cancel what is still on the way (as on web). */
export default function TransferView() {
  const { id } = useLocalSearchParams<{ id: string }>(), a = useAccess();
  const load = useLoad(() => api.get<TransferDetail>(`/stock/transfers/${id}`), [id]);
  const [got, setGot] = useState<Record<string, string>>({}), [ask, setAsk] = useState<"cancel" | "reverse" | null>(null), [busy, setBusy] = useState(false), [error, setError] = useState("");
  async function receive(d: TransferDetail) {
    const lines = d.lines.map((l) => ({ variantId: l.variantId, qty: Number(got[l.variantId] ?? l.due) || 0 })).filter((l) => l.qty > 0);
    if (!lines.length) return setError("Enter the quantity that arrived.");
    setBusy(true); setError("");
    try { await api.post(`/stock/transfers/${id}/receive`, { lines }); setGot({}); load.reload(); } catch (x) { setError(friendlyError(x)); } finally { setBusy(false); }
  }
  return (
    <Screen title={load.data?.number ?? "Transfer"} back="/stock" refresh={load}>
      <Async load={load}>{(d) => {
        const can = d.status === "transit" && a.can("stock", "create");
        return (
          <>
            <Card>
              <View style={{ flexDirection: "row", alignItems: "center", gap: 8 }}><Txt size={17} weight="700" style={{ flex: 1 }}>{`${d.from} to ${d.to}`}</Txt><Badge label={LABEL[d.status]} tone={d.status === "received" ? "good" : d.status === "transit" ? "warn" : "muted"} /></View>
              <Txt size={13} tone={t.muted}>{shortDate(d.date, true)}</Txt>
            </Card>
            <Card title="Products" sub={can ? "Type what arrived, or leave the full quantity to receive everything." : undefined}>
              {d.lines.map((l, i) => (
                <View key={l.variantId} style={{ flexDirection: "row", alignItems: "center", gap: 10, paddingTop: i ? 10 : 0, borderTopWidth: i ? 1 : 0, borderTopColor: t.line }}>
                  <View style={{ flex: 1, gap: 2 }}><Txt size={14} weight="600">{l.label}</Txt><Txt size={12} tone={t.muted}>{`Sent ${inr(l.sent)} · arrived ${inr(l.received)} · to come ${inr(l.due)}`}</Txt></View>
                  {can && l.due > 0 ? <View style={{ width: 90 }}><Field accessibilityLabel={`Arrived now, ${l.label}`} value={got[l.variantId] ?? ""} onChangeText={(v) => setGot({ ...got, [l.variantId]: v.replace(/[^\d.]/g, "") })} keyboardType="decimal-pad" placeholder={String(l.due)} /></View> : null}
                </View>
              ))}
            </Card>
            {error ? <Note bad>{error}</Note> : null}
            {can ? <Button label="Receive" onPress={() => void receive(d)} busy={busy} /> : null}
            {d.status === "received" && a.can("stock", "create") ? <Button kind="ghost" label="Send back" onPress={() => setAsk("reverse")} /> : null}
            {d.status === "transit" && a.can("stock", "edit") ? <Button kind="danger" label="Cancel transfer" onPress={() => setAsk("cancel")} /> : null}
            {d.status === "cancelled" ? <Note>{`Stock that had not arrived went back to ${d.from}.`}</Note> : null}
            <ConfirmSheet visible={ask === "cancel"} onClose={() => setAsk(null)} title={`Cancel ${d.number}?`} message={`What has not arrived yet goes back to ${d.from}.`} confirmLabel="Cancel transfer" onConfirm={async () => { await api.post(`/stock/transfers/${id}/cancel`, {}); load.reload(); }} />
            <ConfirmSheet visible={ask === "reverse"} onClose={() => setAsk(null)} title={`Send ${d.number} back?`} message={`A new transfer from ${d.to} to ${d.from} is made with the same items.`} confirmLabel="Send back" danger={false} onConfirm={async () => { await api.post(`/stock/transfers/${id}/reverse`, {}); router.replace("/stock"); }} />
          </>
        );
      }}</Async>
    </Screen>
  );
}
