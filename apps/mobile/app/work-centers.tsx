import { ArchiveFold } from "../lib/archive-list";
import { useState } from "react";
import { View } from "react-native";
import type { EmployeeRow, WorkCenterRow } from "@dhagabook/shared";
import { useAccess } from "../lib/access";
import { toArchive } from "../lib/archive-words";
import { api } from "../lib/client";
import { friendlyError } from "../lib/errors";
import { useLoad } from "../lib/hooks";
import { ActionSheet, ConfirmSheet } from "../lib/sheets";
import { Avatar } from "../lib/steps";
import { Async, Button, Card, Field, Note, Row, Screen, Txt, t } from "../lib/ui";
import { SheetFrame } from "../lib/ui-forms";

const SUGGEST = ["Cutting", "Stitching", "Dyeing", "Printing", "Embroidery", "Washing", "Finishing and packing"];
const digits = (v: string) => v.replace(/\D/g, ""), PIN = /^\d{4,6}$/;

/** The sections of your own place, and who works in each. */
export default function WorkCenters() {
  const load = useLoad(() => api.get<WorkCenterRow[]>("/work-centers").then((l) => l.filter((x) => !x.archived))), a = useAccess(), edit = a.can("production", "edit"), add = a.can("production", "create");
  const [pick, setPick] = useState<WorkCenterRow | null>(null), [form, setForm] = useState<WorkCenterRow | "new" | null>(null), [people, setPeople] = useState<WorkCenterRow | null>(null), [err, setErr] = useState(""), [gone, setGone] = useState<WorkCenterRow | null>(null);
  const run = async (fn: () => Promise<unknown>) => { setErr(""); try { await fn(); load.reload(); } catch (x) { setErr(friendlyError(x)); } };
  return (
    <Screen title="Work centers" refresh={load}>
      <Note>The sections where the work is done. Only the people of a section can start and finish its work, each with their own PIN.</Note>
      {err ? <Note bad>{err}</Note> : null}
      <Async load={load}>{(rows) => (
        <>
          {rows.length === 0 ? (add ? <Card title="Start with your sections">{SUGGEST.map((n) => <Button key={n} kind="ghost" label={`Add ${n}`} onPress={() => void run(() => api.post("/work-centers", { name: n }))} />)}</Card> : <Note>No section yet.</Note>) : rows.map((r, i) => {
            const no = r.staff.filter((p) => !p.hasPin);
            return <Row key={r.id} first={i === 0} title={r.name} sub={`${r.staff.length ? r.staff.map((p) => p.name).join(", ") : "Nobody yet"}${no.length ? `\nNo PIN: ${no.map((p) => p.name).join(", ")}` : ""}${r.note ? `\n${r.note}` : ""}`} onPress={() => setPick(r)} />;
          })}
          {add ? <Button label="New work center" onPress={() => setForm("new")} /> : null}
        </>
      )}</Async>
      <ArchiveFold kinds="section" onChange={load.reload} />
      <ActionSheet visible={!!pick} title={pick?.name} onClose={() => setPick(null)} actions={pick ? [...(a.can("hr", "edit") ? [{ label: "People and PINs", onPress: () => setPeople(pick) }] : []), ...(edit ? [{ label: "Rename", onPress: () => setForm(pick) }, { label: "Delete", danger: true, onPress: () => setGone(pick) }] : [])] : []} />
      <ConfirmSheet visible={!!gone} onClose={() => setGone(null)} title={`Delete ${gone?.name ?? ""}?`} message={toArchive()} confirmLabel="Delete" onConfirm={async () => { await api.patch(`/work-centers/${gone!.id}`, { archived: true }); load.reload(); }} />
      {form ? <Center row={form === "new" ? undefined : form} onClose={() => setForm(null)} onSaved={() => { setForm(null); load.reload(); }} /> : null}
      {people ? <People center={people} onClose={() => { setPeople(null); load.reload(); }} /> : null}
    </Screen>
  );
}

function Center({ row, onClose, onSaved }: { row?: WorkCenterRow; onClose: () => void; onSaved: () => void }) {
  const [name, setName] = useState(row?.name ?? ""), [note, setNote] = useState(row?.note ?? ""), [err, setErr] = useState(""), [busy, setBusy] = useState(false);
  const save = async () => { if (!name.trim()) return setErr("Enter a name."); setBusy(true); setErr(""); try { const b = { name: name.trim(), note }; if (row) await api.patch(`/work-centers/${row.id}`, b); else await api.post("/work-centers", b); onSaved(); } catch (x) { setErr(friendlyError(x)); setBusy(false); } };
  return <SheetFrame visible title={row ? `Rename ${row.name}` : "New work center"} onClose={onClose}><Field label="Name" value={name} onChangeText={setName} maxLength={80} placeholder="Cutting" autoCapitalize="words" /><Field label="Note (optional)" value={note} onChangeText={setNote} maxLength={200} autoCapitalize="sentences" />{err ? <Note bad>{err}</Note> : null}<Button label="Save" busy={busy} onPress={() => void save()} /></SheetFrame>;
}

/** Who works in a section, and their PIN. A new person can be added with just a name and a PIN. */
function People({ center, onClose }: { center: WorkCenterRow; onClose: () => void }) {
  const load = useLoad(() => api.get<{ rows: EmployeeRow[] }>("/employees")), a = useAccess(), canPin = a.can("team", "create");
  const [err, setErr] = useState(""), [busy, setBusy] = useState(false), [pinFor, setPinFor] = useState(""), [pin, setPin] = useState(""), [name, setName] = useState(""), [newPin, setNewPin] = useState("");
  const rows = (load.data?.rows ?? []).filter((r) => r.active), here = rows.filter((r) => r.workCenterId === center.id), others = rows.filter((r) => r.workCenterId !== center.id);
  const run = async (fn: () => Promise<unknown>) => { setBusy(true); setErr(""); try { await fn(); return true; } catch (x) { setErr(friendlyError(x)); return false; } finally { load.reload(); setBusy(false); } };
  const savePin = async (id: string) => { if (!PIN.test(pin)) return setErr("The PIN is 4 to 6 digits."); if (await run(() => api.put(`/employees/${id}/pin`, { pin }))) { setPinFor(""); setPin(""); } };
  const add = async () => {
    if (!name.trim()) return setErr("Enter the name.");
    if (canPin && !PIN.test(newPin)) return setErr("The PIN is 4 to 6 digits.");
    if (await run(async () => { const made = await api.post<{ id: string }>("/employees", { name: name.trim(), workCenterId: center.id }); if (canPin) await api.put(`/employees/${made.id}/pin`, { pin: newPin }); })) { setName(""); setNewPin(""); }
  };
  return (
    <SheetFrame visible title={`People of ${center.name}`} onClose={onClose}>
      <Note>It is the same PIN they use for attendance.</Note>
      {err || load.error ? <Note bad>{err || load.error?.message}</Note> : null}
      {load.data && here.length === 0 ? <Note>Nobody is in this section yet, so any employee with a PIN can do its work.</Note> : null}
      {here.map((r) => (
        <View key={r.id} style={{ gap: 8, borderWidth: 1, borderColor: t.line, borderRadius: 14, padding: 12 }}>
          <View style={{ flexDirection: "row", alignItems: "center", gap: 10 }}><Avatar name={r.name} /><View style={{ flex: 1 }}><Txt size={15} weight="600">{r.name}</Txt><Txt size={12} tone={r.hasPin ? t.muted : t.alert}>{r.hasPin ? "PIN is set" : "No PIN, cannot work yet"}</Txt></View></View>
          {pinFor === r.id ? <><Field label={`New PIN for ${r.name}`} value={pin} onChangeText={(v) => setPin(digits(v))} keyboardType="number-pad" maxLength={6} /><Button label="Save PIN" busy={busy} onPress={() => void savePin(r.id)} /></>
            : <View style={{ flexDirection: "row", gap: 8 }}>{canPin ? <View style={{ flex: 1 }}><Button kind="ghost" label={r.hasPin ? "Change PIN" : "Set PIN"} onPress={() => { setPinFor(r.id); setPin(""); }} /></View> : null}<View style={{ flex: 1 }}><Button kind="ghost" label="Remove" disabled={busy} onPress={() => void run(() => api.patch(`/employees/${r.id}`, { workCenterId: null }))} /></View></View>}
        </View>
      ))}
      {others.length ? <Card title="Your other employees">{others.map((r, i) => <Row key={r.id} first={i === 0} title={r.name} sub={r.workCenter ? `Now in ${r.workCenter}` : r.role || "Not in a section"} right={<Txt size={13} weight="700" tone={t.primary}>{r.workCenter ? "Move here" : "Add here"}</Txt>} onPress={() => void run(() => api.patch(`/employees/${r.id}`, { workCenterId: center.id }))} />)}</Card> : null}
      {a.can("hr", "create") ? <Card title="New employee"><Field label="Name" value={name} onChangeText={setName} maxLength={120} autoCapitalize="words" />{canPin ? <Field label="PIN (4 to 6 digits)" value={newPin} onChangeText={(v) => setNewPin(digits(v))} keyboardType="number-pad" maxLength={6} /> : null}<Button label="Add employee" busy={busy} onPress={() => void add()} /></Card> : null}
    </SheetFrame>
  );
}
