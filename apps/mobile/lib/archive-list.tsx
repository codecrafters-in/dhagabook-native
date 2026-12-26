import { useState } from "react";
import { View } from "react-native";
import type { ArchivePage, ArchiveRow, Module } from "@dhagabook/shared";
import { useAccess } from "./access";
import { archivePath, PAPER_NOTE, paperKinds } from "./archive-words";
import { api } from "./client";
import { friendlyError } from "./errors";
import { shortDate, todayIso } from "./format";
import { useDebounced, useLoad } from "./hooks";
import { ConfirmSheet } from "./sheets";
import { Thumb } from "./ui-items";
import { Async, Button, Card, Empty, Note, Row, Txt, t } from "./ui";

/** What is in the Archive, newest first, each with Restore and, when nothing depends on it, Delete for good. `kinds`: such as "invoice,sales_draft"; empty for all. */
export function ArchiveRows({ kinds, q = "", onChange, onData }: { kinds: string; q?: string; /** Something came back: the list behind it loads again. */ onChange?: () => void; onData?: (d: ArchivePage) => void }) {
  const dq = useDebounced(q.trim());
  const load = useLoad(() => api.get<ArchivePage>("/archive", { q: dq || undefined, kind: kinds || undefined }).then((d) => { onData?.(d); return d; }), [dq, kinds]);
  const [gone, setGone] = useState<ArchiveRow | null>(null), [busy, setBusy] = useState(""), [msg, setMsg] = useState<{ text: string; bad?: boolean } | null>(null);
  async function restore(r: ArchiveRow) {
    setBusy(r.id); setMsg(null);
    try { await api.post(`/archive/${r.kind}/${r.id}/restore`, {}); setMsg({ text: `${r.title} is back.` }); load.reload(); onChange?.(); } catch (x) { setMsg({ text: friendlyError(x), bad: true }); } finally { setBusy(""); }
  }
  return (
    <>
      {paperKinds(kinds) ? <Txt size={12} tone={t.muted}>{PAPER_NOTE}</Txt> : null}
      {msg ? <Note bad={msg.bad}>{msg.text}</Note> : null}
      <Async load={load}>{(d) => d.items.length === 0 ? <Empty title={dq ? "Nothing found" : kinds ? "Nothing is archived here" : "The Archive is empty"} hint={dq ? "Try another word." : "Things you delete or archive will show here."} /> : (
        <>
          {d.items.map((r) => {
            const to = archivePath(r.kind, r.id);
            return (
              <Card key={`${r.kind}${r.id}`}>
                <Row first href={to ?? undefined} title={r.title} lead={r.kind === "product" ? <Thumb uri={r.thumbUrl} size={56} /> : undefined}
                  sub={[kinds && !kinds.includes(",") ? "" : r.type, r.detail, r.at ? `Archived ${shortDate(todayIso(new Date(r.at)), true)}${r.by ? ` by ${r.by}` : ""}` : ""].filter(Boolean).join("\n")} />
                {r.canRestore || r.canRemove ? (
                  <View style={{ flexDirection: "row", gap: 10 }}>
                    {r.canRestore ? <View style={{ flex: 1 }}><Button kind="ghost" label="Restore" onPress={() => void restore(r)} busy={busy === r.id} disabled={!!busy} /></View> : null}
                    {r.canRemove ? <View style={{ flex: 1 }}><Button kind="danger" label="Delete for good" onPress={() => { setMsg(null); setGone(r); }} disabled={!!busy} /></View> : null}
                  </View>
                ) : null}
              </Card>
            );
          })}
          {d.items.length >= 300 ? <Note>Showing the newest 300. Search to find older ones.</Note> : null}
        </>
      )}</Async>
      <ConfirmSheet visible={!!gone} onClose={() => setGone(null)} title={`Delete ${gone?.title ?? ""} for good?`} message="It cannot be brought back. Bills that already have it keep showing its name." confirmLabel="Delete for good"
        onConfirm={async () => { if (!gone) return; await api.del(`/archive/${gone.kind}/${gone.id}`); setMsg({ text: `${gone.title} is deleted for good.` }); load.reload(); onChange?.(); }} />
    </>
  );
}

/** For screens that are not one plain list: a button, and what is in the Archive under it. */
export function ArchiveFold({ kinds, onChange }: { kinds: string; onChange?: () => void }) {
  const [on, setOn] = useState(false);
  return <View style={{ gap: 10 }}><Button kind="ghost" label={on ? "Hide archived" : "Show archived"} onPress={() => setOn(!on)} />{on ? <ArchiveRows kinds={kinds} onChange={onChange} /> : null}</View>;
}

/** A saved bill, order, return, payment or challan: the Archive or Restore action for its menu, and the line that says it is archived. */
export function usePaper(kind: string, module: Module, doc: { id: string; archived?: boolean } | null | undefined, reload: () => void) {
  const a = useAccess(), [bad, setBad] = useState("");
  const run = async (fn: () => Promise<unknown>) => { setBad(""); try { await fn(); reload(); } catch (x) { setBad(friendlyError(x)); } };
  const actions = !doc ? [] : doc.archived ? (a.can(module, "edit") ? [{ label: "Restore from the Archive", onPress: () => void run(() => api.post(`/archive/${kind}/${doc.id}/restore`, {})) }] : [])
    : a.can(module, "delete") ? [{ label: "Archive", onPress: () => void run(() => api.post(`/archive/${kind}/${doc.id}`, {})) }] : [];
  return { actions, note: bad ? <Note bad>{bad}</Note> : doc?.archived ? <Note>This is archived: hidden from the list, still counted.</Note> : null };
}
