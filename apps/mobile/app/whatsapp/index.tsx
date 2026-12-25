import { useCallback, useState } from "react";
import { View } from "react-native";
import { useFocusEffect } from "expo-router";
import type { WhatsappConversation, WhatsappStatus } from "@dhagabook/shared";
import { api } from "../../lib/client";
import { useDebounced, useLoad } from "../../lib/hooks";
import { initials, whenText } from "../../lib/format";
import { openWeb } from "../../lib/web-page";
import { Async, Button, Card, Empty, Field, Note, Row, Screen, Txt, t } from "../../lib/ui";

const KIND: Record<string, string> = { image: "Photo", video: "Video", audio: "Voice note", document: "Document" };

/** Customer messages, newest first. */
export default function Chats() {
  const [q, setQ] = useState(""), dq = useDebounced(q);
  const status = useLoad(() => api.get<WhatsappStatus>("/whatsapp/status").catch(() => null));
  const load = useLoad(() => api.get<{ items: WhatsappConversation[] }>("/whatsapp/conversations", { q: dq.trim() }), [dq]), reload = load.reload;
  useFocusEffect(useCallback(() => { reload(); const i = setInterval(reload, 20_000); return () => clearInterval(i); }, [reload]));
  return (
    <Screen title="WhatsApp chats" back="/menu" refresh={load}>
      {status.data && !status.data.connected ? <Card title="WhatsApp is not connected yet"><Note>Connect your business number once, on the web app. Chats then show here.</Note><Button label="Connect on the web app" onPress={() => openWeb("settings/whatsapp")} /></Card> : null}
      <Field value={q} onChangeText={setQ} placeholder="Search customer or number" returnKeyType="search" />
      <Async load={load}>{({ items }) => items.length === 0 ? <Empty title={q ? "No chat matches" : "No chats yet"} hint={q ? undefined : "Customer replies will show up here."} /> : <>{items.map((c, i) => (
        <Row key={c.peer} first={i === 0} href={`/whatsapp/${c.peer}`} title={c.partyName ?? `+${c.peer}`} sub={`${c.lastDirection === "out" ? "You: " : ""}${(c.lastBody || KIND[c.lastKind] || "Message").replace(/\s+/g, " ").slice(0, 70)}`}
          lead={<View style={{ width: 42, height: 42, borderRadius: 21, backgroundColor: t.primaryTint, alignItems: "center", justifyContent: "center" }}><Txt weight="700" tone={t.primary}>{initials(c.partyName ?? "#")}</Txt></View>}
          right={<><Txt size={11} tone={t.muted}>{whenText(c.lastAt).replace("Today, ", "")}</Txt>{c.unread > 0 ? <View accessibilityLabel={`${c.unread} unread`} style={{ minWidth: 22, height: 22, borderRadius: 11, paddingHorizontal: 6, backgroundColor: t.primary, alignItems: "center", justifyContent: "center" }}><Txt size={12} weight="700" tone={t.primaryOnColor}>{c.unread}</Txt></View> : null}</>} />
      ))}</>}</Async>
    </Screen>
  );
}
