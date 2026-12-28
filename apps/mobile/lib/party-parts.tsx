import { useState } from "react";
import { Image, Modal, Pressable } from "react-native";
import type { OpeningBill, PartyListItem } from "@dhagabook/shared";
import { toArchive } from "./archive-words";
import { api } from "./client";
import { friendlyError } from "./errors";
import { rupees, shortDate, todayIso } from "./format";
import { useDebounced, useLoad } from "./hooks";
import { pickAnyFile, pickPhoto } from "./pick-file";
import { Pair } from "./party-place-fields";
import { fromBase64 } from "./sales-pdf-util";
import { saveFile } from "./save-file";
import { ActionSheet, ConfirmSheet } from "./sheets";
import { BottomSheet, SearchBar, Select } from "./ui-items";
import { DateBox } from "./ui-forms";
import { Async, Button, Card, Field, Note, Row, Txt, t } from "./ui";

const Remove = ({ label, onPress }: { label: string; onPress: () => void }) => <Pressable accessibilityRole="button" accessibilityLabel={label} hitSlop={10} onPress={onPress}><Txt size={12} weight="700" tone={t.alert}>Remove</Txt></Pressable>;

/** Old unpaid bills from before this app, each with its own bill date and due date, so ageing and reminders are right. */
export function OldBills({ id, openings, vendorOnly, canEdit, canDelete, reload }: { id: string; openings: OpeningBill[]; vendorOnly: boolean; canEdit: boolean; canDelete: boolean; reload: () => void }) {
  const blank = { ref: "", billDate: "", dueDate: "", amount: "", type: vendorOnly ? "payable" : "receivable" };
  const [open, setOpen] = useState(false), [f, setF] = useState(blank), [err, setErr] = useState(""), [busy, setBusy] = useState(false), [drop, setDrop] = useState<OpeningBill | null>(null);
  if (!canEdit && !openings.length) return null;
  async function save() {
    if (!(Number(f.amount) > 0)) return setErr("Enter the amount.");
    if (!f.billDate) return setErr("Enter the bill date.");
    if (f.dueDate && f.dueDate < f.billDate) return setErr("The due date cannot be before the bill date.");
    setBusy(true); setErr("");
    try { await api.post(`/parties/${id}/openings`, { book: "gst", type: f.type, amount: Number(f.amount), billDate: f.billDate, dueDate: f.dueDate || null, ref: f.ref.trim() }); setOpen(false); reload(); } catch (x) { setErr(friendlyError(x)); } finally { setBusy(false); }
  }
  return (
    <Card title="Old bills (opening balance)" sub="Unpaid bills from before you started, each with its own date.">
      {openings.length ? openings.map((o, i) => (
        <Row key={o.id} first={i === 0} title={`${o.ref || "Opening balance"}${o.type === "payable" ? " (you owe)" : ""}`} sub={[shortDate(o.billDate, true), o.dueDate ? `due ${shortDate(o.dueDate, true)}` : "", o.settled ? `${rupees(o.settled)} paid` : ""].filter(Boolean).join(" · ")}
          right={<><Txt size={14} weight="700">{rupees(o.amount)}</Txt>{canDelete && !o.settled ? <Remove label={`Remove old bill ${o.ref}`} onPress={() => setDrop(o)} /> : null}</>} />
      )) : <Txt size={13} tone={t.muted}>No old bills.</Txt>}
      {canEdit ? <Button kind="ghost" icon="plus" label="Add old bill" onPress={() => { setF(blank); setErr(""); setOpen(true); }} /> : null}
      <BottomSheet visible={open} title="Add old bill" onClose={() => setOpen(false)} footer={<Button label="Save old bill" busy={busy} onPress={() => void save()} />}>
        <Pair a={<Field label="Bill number" value={f.ref} onChangeText={(ref) => setF({ ...f, ref })} maxLength={60} />} b={<Field label="Amount" value={f.amount} onChangeText={(v) => setF({ ...f, amount: v.replace(/[^\d.]/g, "") })} keyboardType="decimal-pad" placeholder="₹0" />} />
        <DateBox label="Bill date" value={f.billDate} max={todayIso()} onChange={(billDate) => setF({ ...f, billDate })} />
        <DateBox label="Due date" value={f.dueDate} min={f.billDate || undefined} optional onChange={(dueDate) => setF({ ...f, dueDate })} />
        <Select label="Type" value={f.type} onChange={(type) => setF({ ...f, type })} options={[{ value: "receivable", label: "They owe me" }, { value: "payable", label: "I owe them" }]} />
        {err ? <Note bad>{err}</Note> : null}
      </BottomSheet>
      <ConfirmSheet visible={!!drop} onClose={() => setDrop(null)} title="Delete this old bill?" message={drop ? `${drop.ref || "Opening balance"}, ${rupees(drop.amount)}. ${toArchive()}` : ""} confirmLabel="Delete" onConfirm={async () => { await api.del(`/openings/${drop!.id}`); reload(); }} />
    </Card>
  );
}

interface FileRow { id: string; name: string; mime: string; size: number; at: string }
interface NoteRow { id: string; body: string; at: string }
const MAX = 2 * 1024 * 1024;

/** Photos, PDFs and private notes on a record (up to 5 files of 2 MB). */
export function Files({ kind, id, canEdit, title = "Files and notes" }: { kind: "party" | "expense" | "employee" | "payment" | "sales_doc"; id: string; canEdit: boolean; title?: string }) {
  const load = useLoad(() => api.get<{ files: FileRow[]; notes: NoteRow[] }>("/attachments", { kind, entityId: id }), [kind, id]);
  const [add, setAdd] = useState(false), [note, setNote] = useState(""), [busy, setBusy] = useState(false), [err, setErr] = useState(""), [show, setShow] = useState<{ name: string; uri: string } | null>(null), [drop, setDrop] = useState<{ path: string; name: string } | null>(null);
  const run = async (fn: () => Promise<unknown>) => { setBusy(true); setErr(""); try { await fn(); load.reload(); } catch (x) { setErr(friendlyError(x)); } finally { setBusy(false); } };
  const send = (f: { name: string; mime: string; data: string }) => api.post("/attachments", { kind, entityId: id, ...f, name: f.name.slice(0, 120) });
  const photo = (from: "camera" | "gallery") => run(async () => { const p = await pickPhoto(from); if (p) await send({ name: p.name, mime: p.mime, data: p.base64 }); });
  const pdf = () => run(async () => {
    const f = await pickAnyFile(["application/pdf"], ".pdf");
    if (!f) return;
    if (f.size > MAX) throw new Error("The file must be 2 MB or smaller.");
    await send({ name: f.name, mime: "application/pdf", data: await f.base64() });
  });
  const open = async (f: FileRow) => {
    setErr("");
    try { const d = await api.get<{ name: string; mime: string; data: string }>(`/attachments/${f.id}/file`); if (d.mime.startsWith("image/")) setShow({ name: d.name, uri: `data:${d.mime};base64,${d.data}` }); else await saveFile(d.name, fromBase64(d.data), d.mime); } catch (x) { setErr(friendlyError(x)); }
  };
  const d = load.data;
  if (!d || (!canEdit && !d.files.length && !d.notes.length)) return null;
  return (
    <Card title={title} sub="Only your team sees these.">
      {d.files.map((f, i) => <Row key={f.id} first={i === 0} title={f.name} sub={`${Math.max(1, Math.round(f.size / 1024))} KB · ${shortDate(f.at.slice(0, 10), true)}`} onPress={() => void open(f)} right={canEdit ? <Remove label={`Remove ${f.name}`} onPress={() => setDrop({ path: `/attachments/${f.id}`, name: f.name })} /> : undefined} />)}
      {d.notes.map((n, i) => <Row key={n.id} first={i === 0 && !d.files.length} title={n.body} sub={shortDate(n.at.slice(0, 10), true)} right={canEdit ? <Remove label="Remove note" onPress={() => setDrop({ path: `/record-notes/${n.id}`, name: "this note" })} /> : undefined} />)}
      {canEdit ? (
        <>
          {d.files.length < 5 ? <Button kind="ghost" icon="upload" label="Add photo or PDF" busy={busy} onPress={() => setAdd(true)} /> : null}
          <Field value={note} onChangeText={setNote} placeholder="Write a private note" maxLength={1000} autoCapitalize="sentences" />
          {note.trim() ? <Button kind="ghost" label="Add note" busy={busy} onPress={() => void run(async () => { await api.post("/record-notes", { kind, entityId: id, body: note.trim() }); setNote(""); })} /> : null}
        </>
      ) : null}
      {err ? <Note bad>{err}</Note> : null}
      <ActionSheet visible={add} title="Add a file" onClose={() => setAdd(false)} actions={[{ label: "Take a photo", onPress: () => void photo("camera") }, { label: "Choose a photo", onPress: () => void photo("gallery") }, { label: "Choose a PDF", onPress: () => void pdf() }]} />
      <ConfirmSheet visible={!!drop} onClose={() => setDrop(null)} title={`Delete ${drop?.name ?? ""}?`} message={toArchive()} confirmLabel="Delete" onConfirm={async () => { await api.del(drop!.path); load.reload(); }} />
      <Modal visible={!!show} transparent animationType="fade" onRequestClose={() => setShow(null)}>
        <Pressable accessibilityLabel="Close" onPress={() => setShow(null)} style={{ flex: 1, backgroundColor: "rgba(0,0,0,0.9)", justifyContent: "center" }}>{show ? <Image source={{ uri: show.uri }} accessibilityLabel={show.name} resizeMode="contain" style={{ width: "100%", height: "80%" }} /> : null}</Pressable>
      </Modal>
    </Card>
  );
}

/** Moves a duplicate party's documents, payments and balances onto the party that stays. */
export function MergeSheet({ id, name, visible, onClose, onDone }: { id: string; name: string; visible: boolean; onClose: () => void; onDone: (into: string) => void }) {
  const [q, setQ] = useState(""), dq = useDebounced(q.trim()), [pick, setPick] = useState<PartyListItem | null>(null), [busy, setBusy] = useState(false), [err, setErr] = useState("");
  const hits = useLoad(() => (visible && dq.length > 1 ? api.get<PartyListItem[]>("/parties/search", { q: dq }).then((r) => r.filter((x) => x.id !== id).slice(0, 8)) : Promise.resolve([])), [dq, visible, id]);
  const go = async () => { if (!pick) return; setBusy(true); setErr(""); try { await api.post(`/parties/${id}/merge`, { intoId: pick.id }); onDone(pick.id); } catch (x) { setErr(friendlyError(x)); } finally { setBusy(false); } };
  return (
    <BottomSheet visible={visible} title="Merge into another party" onClose={onClose} top={<SearchBar value={q} onChange={(v) => { setQ(v); setPick(null); }} placeholder="Search the party to keep" />} footer={<Button kind="danger" label={pick ? `Merge into ${pick.name}` : "Merge"} disabled={!pick} busy={busy} onPress={() => void go()} />}>
      <Txt size={13} tone={t.muted}>All bills, payments, orders and balances of {name} move to the party you choose. {name} is then archived. This cannot be undone.</Txt>
      <Async load={hits}>{(l) => <>{dq.length > 1 && !l.length ? <Txt size={13} tone={t.muted}>No match.</Txt> : l.map((h, i) => <Row key={h.id} first={i === 0} title={h.name} sub={[h.city, h.phone].filter(Boolean).join(" · ")} onPress={() => setPick(h)} right={pick?.id === h.id ? "Chosen" : undefined} />)}</>}</Async>
      {err ? <Note bad>{err}</Note> : null}
    </BottomSheet>
  );
}
