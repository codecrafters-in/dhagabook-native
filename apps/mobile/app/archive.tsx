import { useState } from "react";
import { View } from "react-native";
import type { ArchivePage, ArchiveRow } from "@dhagabook/shared";
import { api } from "../lib/client";
import { friendlyError } from "../lib/errors";
import { shortDate, todayIso } from "../lib/format";
import { useDebounced, useLoad } from "../lib/hooks";
import { ConfirmSheet } from "../lib/sheets";
import { SearchBar } from "../lib/ui-items";
import { Async, Button, Card, Chips, Empty, Note, Screen, Txt, t } from "../lib/ui";

/** Everything that was deleted anywhere in the app. Bring it back, or delete it for good. */
export default function Archive() {
  const [q, setQ] = useState(""), dq = useDebounced(q), [kind, setKind] = useState("");
  const load = useLoad(() => api.get<ArchivePage>("/archive", { q: dq || undefined, kind: kind || undefined }), [dq, kind]);
  const [gone, setGone] = useState<ArchiveRow | null>(null), [busy, setBusy] = useState(""), [msg, setMsg] = useState<{ text: string; bad?: boolean } | null>(null);
  const kinds = load.data?.kinds ?? [];
  async function restore(r: ArchiveRow) {
    setBusy(r.id); setMsg(null);
    try { await api.post(`/archive/${r.kind}/${r.id}/restore`, {}); setMsg({ text: `${r.title} is back.` }); load.reload(); } catch (x) { setMsg({ text: friendlyError(x), bad: true }); } finally { setBusy(""); }
  }
  return (
    <Screen title="Archive" refresh={load}>
      <Txt size={13} tone={t.muted}>Everything you delete comes here first. Bring it back any time, or delete it for good.</Txt>
      <SearchBar value={q} onChange={setQ} placeholder="Search the Archive" />
      {kinds.length > 1 ? <View style={{ marginHorizontal: -16 }}><Chips inset={16} value={kind} onChange={setKind} items={[{ value: "", label: "All" }, ...kinds.map((k) => ({ value: k.kind, label: `${k.type} (${k.n})` }))]} /></View> : null}
      {msg ? <Note bad={msg.bad}>{msg.text}</Note> : null}
      <Async load={load}>{(d) => d.items.length === 0 ? <Empty title={dq || kind ? "Nothing found" : "The Archive is empty"} hint={dq || kind ? "Try another word." : "Things you delete will show here."} /> : (
        <>
          {d.items.map((r) => (
            <Card key={`${r.kind}${r.id}`}>
              <View style={{ gap: 2 }}>
                <Txt size={12} weight="600" tone={t.muted}>{r.type}</Txt>
                <Txt size={16} weight="700">{r.title}</Txt>
                {r.detail ? <Txt size={13} tone={t.muted}>{r.detail}</Txt> : null}
                {r.at ? <Txt size={12} tone={t.muted}>{`Deleted ${shortDate(todayIso(new Date(r.at)), true)}${r.by ? ` by ${r.by}` : ""}`}</Txt> : null}
              </View>
              {r.canRestore || r.canRemove ? (
                <View style={{ flexDirection: "row", gap: 10 }}>
                  {r.canRestore ? <View style={{ flex: 1 }}><Button kind="ghost" label="Restore" onPress={() => void restore(r)} busy={busy === r.id} disabled={!!busy} /></View> : null}
                  {r.canRemove ? <View style={{ flex: 1 }}><Button kind="danger" label="Delete for good" onPress={() => { setMsg(null); setGone(r); }} disabled={!!busy} /></View> : null}
                </View>
              ) : null}
            </Card>
          ))}
          {d.items.length >= 300 ? <Note>Showing the newest 300. Search to find older ones.</Note> : null}
        </>
      )}</Async>
      <ConfirmSheet visible={!!gone} onClose={() => setGone(null)} title={`Delete ${gone?.title ?? ""} for good?`} message="It cannot be brought back. Bills that already have it keep showing its name." confirmLabel="Delete for good"
        onConfirm={async () => { if (!gone) return; await api.del(`/archive/${gone.kind}/${gone.id}`); setMsg({ text: `${gone.title} is deleted for good.` }); load.reload(); }} />
    </Screen>
  );
}
