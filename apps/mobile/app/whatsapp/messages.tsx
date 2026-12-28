import { useState } from "react";
import { useLocalSearchParams } from "expo-router";
import type { WhatsappLog } from "@dhagabook/shared";
import { api } from "../../lib/client";
import { friendlyError } from "../../lib/errors";
import { whenText } from "../../lib/format";
import { useDebounced, useLoad } from "../../lib/hooks";
import { ActionSheet } from "../../lib/sheets";
import { Async, Badge, Button, Chips, Empty, Field, Note, Row, Screen, go } from "../../lib/ui";

/** Every WhatsApp message sent, and why one failed. */
export default function Messages() {
  const [tab, setTab] = useState<"all" | "sent" | "failed">("all"), [q, setQ] = useState(useLocalSearchParams<{ q?: string }>().q ?? ""), dq = useDebounced(q), [n, setN] = useState(50), [pick, setPick] = useState<WhatsappLog["rows"][number] | null>(null), [msg, setMsg] = useState("");
  const load = useLoad(() => api.get<WhatsappLog>("/whatsapp/messages", { status: tab, q: dq.trim(), limit: n }), [tab, dq, n]);
  const again = async (id: string) => { setMsg(""); try { const r = await api.post<{ error?: string }>(`/whatsapp/messages/${id}/resend`); setMsg(r.error || "Sent again."); load.reload(); } catch (x) { setMsg(friendlyError(x)); } };
  return (
    <Screen title="Messages" refresh={load} top={<>
      <Field value={q} onChangeText={setQ} placeholder="Search customer, number or reason" returnKeyType="search" />
      <Chips value={tab} onChange={setTab} items={[{ value: "all", label: "All" }, { value: "sent", label: "Sent" }, { value: "failed", label: "Failed" }]} />
    </>}>
      {msg ? <Note>{msg}</Note> : null}
      <Async load={load}>{(d) => d.rows.length === 0 ? <Empty title="No messages here" /> : (
        <>
          {d.rows.map((r, i) => <Row key={r.id} first={i === 0} title={r.partyName ?? `+${r.peer}`} sub={`${(r.error || r.body || r.templateName).slice(0, 110)}\n${whenText(r.at)}`} right={<Badge label={r.status === "failed" ? "Failed" : r.status === "read" ? "Read" : r.status === "delivered" ? "Delivered" : "Sent"} tone={r.status === "failed" ? "bad" : r.status === "sent" ? "muted" : "good"} />} onPress={() => setPick(r)} />)}
          {d.total > d.rows.length && n < 200 ? <Button kind="ghost" label="Show more" onPress={() => setN(Math.min(200, n + 50))} /> : null}
        </>
      )}</Async>
      <ActionSheet visible={!!pick} title={pick ? pick.partyName ?? `+${pick.peer}` : ""} onClose={() => setPick(null)} actions={pick ? [{ label: "Open the chat", onPress: () => go(`/whatsapp/${pick.peer}`) }, ...(pick.status === "failed" ? [{ label: "Send again", onPress: () => void again(pick.id) }] : [])] : []} />
    </Screen>
  );
}
