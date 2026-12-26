import { usePaper } from "../../../lib/archive-list";
import { useState } from "react";
import { Linking, Share, View } from "react-native";
import { useLocalSearchParams } from "expo-router";
import type { SalesDoc } from "@dhagabook/shared";
import { PartyLink } from "../../../lib/doc-links";
import { api } from "../../../lib/client";
import { friendlyError } from "../../../lib/errors";
import { useLoad } from "../../../lib/hooks";
import { inr, rupees, shortDate } from "../../../lib/format";
import { ActionSheet, ConfirmSheet, InfoSheet } from "../../../lib/sheets";
import { Async, Badge, Button, Card, IconButton, Note, Row, Screen, Txt, go, t } from "../../../lib/ui";

/** One debit note: what was returned or claimed, and the bill it is against. */
export default function DebitNote() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const load = useLoad(() => api.get<SalesDoc>(`/purchase/docs/${id}`), [id]);
  const [menu, setMenu] = useState(false);
  const [cancel, setCancel] = useState(false);
  const [blocked, setBlocked] = useState("");
  async function startCancel() {
    try {
      const { blockers } = await api.get<{ blockers: { text: string }[] }>(`/sales/docs/${id}/delete-check`);
      if (blockers.length > 0) return setBlocked(blockers.slice(0, 3).map((b) => b.text).join("\n\n"));
      setCancel(true);
    } catch (x) { setBlocked(friendlyError(x)); }
  }
  const d0 = load.data;
  const paper = usePaper("debit_note", "purchase", d0, load.reload);
  return (
    <Screen title={d0?.number || "Purchase return"} back="/purchase/debit-notes" refresh={load}
      right={d0 ? <IconButton glyph="more" label="More actions" onPress={() => setMenu(true)} /> : undefined}>
      <ActionSheet visible={menu} onClose={() => setMenu(false)} title={d0?.number} actions={[
        { label: "Print", onPress: () => void Linking.openURL(`${process.env.EXPO_PUBLIC_WEB_URL ?? "https://dhagabook-web.vercel.app"}/app/debit-notes/${id}/print`) },
        ...paper.actions,
        ...(d0?.status !== "cancelled" ? [{ label: "Cancel purchase return", danger: true, onPress: () => void startCancel() }] : []),
      ]} />
      <ConfirmSheet visible={cancel} onClose={() => setCancel(false)} title={`Cancel purchase return ${d0?.number ?? ""}?`} message="Returned stock comes back and the amount is added back to what you owe." confirmLabel="Cancel purchase return"
        reason={{ label: "Why are you cancelling?", required: true }} onConfirm={async (reason) => { await api.post(`/sales/docs/${id}/cancel`, { reason }); load.reload(); }} />
      <InfoSheet visible={!!blocked} title="Cannot cancel yet" message={blocked} onClose={() => setBlocked("")} />
      {paper.note}
      <Async load={load}>{(d) => (
        <>
          <Card>
            <View style={{ flexDirection: "row", alignItems: "center", gap: 8 }}>
              <View style={{ flex: 1 }}><PartyLink id={d.partyId} name={d.partyName} /><Txt size={13} tone={t.muted}>{d.number} · {shortDate(d.date, true)}</Txt></View>
              {d.status === "cancelled" ? <Badge label="Cancelled" tone="muted" /> : null}
            </View>
            <Txt size={22} weight="700">{rupees(d.total)}</Txt>
            {d.againstId ? <Row first title={`Against bill ${d.against ?? ""}`} sub={d.againstDate ? shortDate(d.againstDate, true) : undefined} href={`/purchase/${d.againstId}`} /> : null}
            {d.cancelReason ? <Note bad>Cancelled: {d.cancelReason}</Note> : null}
            {d.note ? <Note>Reason: {d.note}</Note> : null}
          </Card>
          <Card title={`Items returned (${d.lines.length})`}>
            {d.lines.map((l, i) => <Row key={l.id} first={i === 0} title={l.label || l.name} sub={`${inr(l.qty)}${l.unit ? ` ${l.unit}` : ""} x ${rupees(l.rate)} · GST ${l.taxPct}%`} right={rupees(l.taxable + l.tax)} />)}
            <Line l="Taxable value" v={rupees(d.subtotal)} /><Line l="GST" v={rupees(d.tax)} />{d.roundOff !== 0 ? <Line l="Round off" v={rupees(d.roundOff)} /> : null}<Line l="Total" v={rupees(d.total)} big />
          </Card>
          <Button kind="ghost" label="Share" onPress={() => void Share.share({ message: `Purchase return ${d.number} to ${d.partyName}, ${shortDate(d.date, true)}, ${rupees(d.total)}.` })} />
          {d.againstId ? <Button kind="ghost" label="Open the bill" onPress={() => go(`/purchase/${d.againstId}`)} /> : null}
        </>
      )}</Async>
    </Screen>
  );
}
const Line = ({ l, v, big }: { l: string; v: string; big?: boolean }) => (
  <View style={{ flexDirection: "row", justifyContent: "space-between", minHeight: 28, alignItems: "center" }}>
    <Txt size={big ? 16 : 14} weight={big ? "700" : "400"} tone={big ? t.ink : t.muted}>{l}</Txt><Txt size={big ? 20 : 14} weight="700">{v}</Txt>
  </View>
);
