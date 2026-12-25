import { useCallback, useEffect, useRef, useState } from "react";
import { Image, KeyboardAvoidingView, Platform, Pressable, ScrollView, View } from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import { useLocalSearchParams } from "expo-router";
import { isMetaSample, templateNeedsInput, templateVarCount, type WhatsappChatMessage, type WhatsappTemplate, type WhatsappThread } from "@dhagabook/shared";
import { useAccess } from "../../lib/access";
import { api } from "../../lib/client";
import { friendlyError } from "../../lib/errors";
import { whenText } from "../../lib/format";
import { useLoad } from "../../lib/hooks";
import { Ico } from "../../lib/icons";
import { pickPhoto } from "../../lib/pick-file";
import { toBase64 } from "../../lib/sales-pdf";
import { Button, Field, MenuButton, Note, Skeleton, Txt, go, goBack, t } from "../../lib/ui";
import { Select, SheetFrame } from "../../lib/ui-forms";

const TICK: Record<string, string> = { queued: "Waiting", sent: "Sent", delivered: "Delivered", read: "Read", failed: "Not sent" };

/** One chat. Free replies for 24 hours after the customer wrote; after that only an approved template. */
export default function Chat() {
  const { peer } = useLocalSearchParams<{ peer: string }>();
  const [d, setD] = useState<WhatsappThread | null>(null), [text, setText] = useState(""), [busy, setBusy] = useState(false), [err, setErr] = useState(""), [tpl, setTpl] = useState(false), end = useRef<{ scrollToEnd: (o: { animated: boolean }) => void } | null>(null), seen = useRef(""), a = useAccess();
  const load = useCallback(async () => { try {
    const r = await api.get<WhatsappThread>(`/whatsapp/conversations/${peer}`), last = r.messages.filter((m) => m.direction === "in").at(-1)?.id ?? "";
    setD(r);
    if (last && last !== seen.current) { seen.current = last; void api.post(`/whatsapp/conversations/${peer}/read`).catch(() => undefined); }
  } catch (x) { setErr(friendlyError(x)); } }, [peer]);
  useEffect(() => { void load(); const i = setInterval(() => void load(), 15_000); return () => clearInterval(i); }, [load]);
  const send = async (file?: { filename: string; mime: string; base64: string }) => {
    if (busy || (!text.trim() && !file)) return;
    setBusy(true); setErr("");
    try { const r = await api.post<WhatsappThread>(`/whatsapp/conversations/${peer}/messages`, { text: text.trim(), file }); setD(r); if (r.error) setErr(r.error); else setText(""); } catch (x) { setErr(friendlyError(x)); } finally { setBusy(false); }
  };
  const photo = async () => { try { const f = await pickPhoto(); if (f) await send({ filename: f.name, mime: f.mime, base64: f.base64 }); } catch (x) { setErr(friendlyError(x)); } };
  return (
    <SafeAreaView style={{ flex: 1, backgroundColor: t.bg }} edges={["top", "bottom"]}>
      <KeyboardAvoidingView behavior={Platform.OS === "ios" ? "padding" : undefined} style={{ flex: 1 }}>
        <View style={{ flexDirection: "row", alignItems: "center", paddingRight: 14, paddingLeft: 6, minHeight: 60, backgroundColor: t.surface, borderBottomWidth: 1, borderBottomColor: t.line }}>
          <Pressable accessibilityLabel="Back" onPress={() => goBack("/whatsapp")} style={{ width: 44, height: 44, alignItems: "center", justifyContent: "center" }}><Ico n="back" size={24} color={t.ink} /></Pressable>
          <MenuButton />
          <View style={{ flex: 1 }}><Txt size={16} weight="700" lines={1}>{d?.partyName ?? `+${peer}`}</Txt><Txt size={12} tone={t.muted}>+{peer}{d?.optedOut ? " · Opted out" : ""}</Txt></View>
          {d?.partyId && a.can("parties", "view") ? <Pressable accessibilityRole="button" onPress={() => go(`/party/${d.partyId}`)} style={{ minHeight: 44, justifyContent: "center" }}><Txt weight="700" tone={t.primary}>Customer</Txt></Pressable> : null}
        </View>
        <ScrollView ref={(r) => { end.current = r as never; }} style={{ flex: 1 }} contentContainerStyle={{ padding: 14, gap: 8 }} onContentSizeChange={() => end.current?.scrollToEnd({ animated: false })}>
          {!d && !err ? <Skeleton /> : d?.messages.map((m) => <Bubble key={m.id} m={m} />)}
        </ScrollView>
        <View style={{ padding: 12, gap: 8, backgroundColor: t.surface, borderTopWidth: 1, borderTopColor: t.line }}>
          {err ? <Note bad>{err}</Note> : null}
          {d?.optedOut ? <Note>This customer asked for no more messages.</Note> : d && !d.windowOpen ? (
            <><Note>They have not written in the last 24 hours, so WhatsApp allows only an approved template now.</Note><Button label="Send a template" onPress={() => setTpl(true)} /></>
          ) : d ? (
            <View style={{ flexDirection: "row", alignItems: "flex-end", gap: 8 }}>
              <Pressable accessibilityLabel="Send a photo" accessibilityRole="button" onPress={() => void photo()} style={{ width: 44, height: 48, alignItems: "center", justifyContent: "center" }}><Ico n="image" size={22} color={t.muted} /></Pressable>
              <View style={{ flex: 1 }}><Field value={text} onChangeText={setText} placeholder="Type a message" autoCapitalize="sentences" multiline maxLength={1000} style={{ maxHeight: 120, paddingTop: 12, paddingBottom: 12 }} /></View>
              <Button label="Send" busy={busy} disabled={!text.trim()} onPress={() => void send()} />
            </View>
          ) : null}
        </View>
      </KeyboardAvoidingView>
      {tpl ? <Template peer={peer} name={d?.partyName ?? ""} onClose={() => setTpl(false)} onSent={(r) => { setTpl(false); setErr(""); setD(r); }} /> : null}
    </SafeAreaView>
  );
}

function Bubble({ m }: { m: WhatsappChatMessage }) {
  const out = m.direction === "out", [src, setSrc] = useState(""), photo = m.hasMedia && !out && m.kind === "image";
  useEffect(() => { if (photo) void api.bytes(`/whatsapp/media/${m.id}`).then((f) => setSrc(`data:${f.type};base64,${toBase64(f.data)}`), () => undefined); }, [photo, m.id]);
  return (
    <View style={{ alignSelf: out ? "flex-end" : "flex-start", maxWidth: "84%", backgroundColor: out ? t.primaryTint : t.surface, borderRadius: 16, borderBottomRightRadius: out ? 4 : 16, borderBottomLeftRadius: out ? 16 : 4, borderWidth: 1, borderColor: t.line, padding: 10, gap: 4 }}>
      {src ? <Image accessibilityLabel={m.body || "Photo from customer"} source={{ uri: src }} style={{ width: 220, height: 220, borderRadius: 10 }} resizeMode="cover" /> : null}
      {!src && m.kind !== "text" && (m.hasMedia || m.filename) ? <Txt size={13} weight="600" tone={t.muted}>{m.filename || ({ image: "Photo", video: "Video", audio: "Voice note" } as Record<string, string>)[m.kind] || "File"}</Txt> : null}
      {m.body ? <Txt size={15}>{m.body}</Txt> : null}
      <Txt size={11} tone={m.status === "failed" ? t.alert : t.muted} style={{ textAlign: "right" }}>{whenText(m.at)}{out ? ` · ${TICK[m.status] ?? m.status}` : ""}</Txt>
      {m.error ? <Txt size={12} tone={t.alert}>{m.error}</Txt> : null}
    </View>
  );
}

function Template({ peer, name, onClose, onSent }: { peer: string; name: string; onClose: () => void; onSent: (t: WhatsappThread) => void }) {
  const list = useLoad(() => api.get<WhatsappTemplate[]>("/whatsapp/templates").then((l) => l.filter((x) => !isMetaSample(x.name) && x.status === "approved" && !x.unsupported && !templateNeedsInput(x))));
  const [id, setId] = useState(""), [vars, setVars] = useState<string[]>([]), [err, setErr] = useState(""), [busy, setBusy] = useState(false), x = list.data?.find((v) => v.id === id);
  const send = async () => { setBusy(true); setErr(""); try { const r = await api.post<WhatsappThread & { error?: string }>(`/whatsapp/conversations/${peer}/template`, { templateId: id, vars }); if (r.error) setErr(r.error); else onSent(r); } catch (e) { setErr(friendlyError(e)); } finally { setBusy(false); } };
  return (
    <SheetFrame visible title="Send a template" onClose={onClose}>
      {list.data?.length === 0 ? <Note>No approved template yet. Make one on the web app, under WhatsApp, Templates.</Note> : <Select label="Template" value={id} onChange={(v) => { setId(v); const y = list.data?.find((k) => k.id === v); setVars(y ? Array.from({ length: templateVarCount(y.body) }, (_, i) => (i === 0 ? name : "")) : []); }} options={(list.data ?? []).map((v) => ({ value: v.id, label: v.name }))} />}
      {vars.map((v, i) => <Field key={i} label={`Value ${i + 1}`} value={v} onChangeText={(n) => setVars(vars.map((o, k) => (k === i ? n : o)))} autoCapitalize="sentences" />)}
      {x ? <View style={{ backgroundColor: t.primaryTint, borderRadius: 14, padding: 12 }}><Txt>{x.body.replace(/\{\{(\d+)\}\}/g, (all, n) => vars[Number(n) - 1]?.trim() || all)}</Txt></View> : null}
      {err || list.error ? <Note bad>{err || list.error?.message}</Note> : null}
      <Button label="Send" busy={busy} disabled={!x || vars.some((v) => !v.trim())} onPress={() => void send()} />
    </SheetFrame>
  );
}
