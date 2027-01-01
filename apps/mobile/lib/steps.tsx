import { useEffect, useState } from "react";
import { Image, Pressable, View } from "react-native";
import type { ShopPerson, StepFile, StepPeople, WorkOrderRow } from "@dhagabook/shared";
import { useAccess } from "./access";
import { api } from "./client";
import { friendlyError } from "./errors";
import { initials } from "./format";
import { useLoad } from "./hooks";
import { Ico } from "./icons";
import { pickPhoto } from "./pick-file";
import { ALL_BAD, goodError, goodHint, stepTime, workedSec } from "./recipe-logic";
import { saveFile } from "./save-file";
import { StepPlace } from "./outside";
import { ConfirmSheet } from "./sheets";
import { Button, Field, Note, Txt, t } from "./ui";
import { Select, SheetFrame } from "./ui-forms";

export const Avatar = ({ name, size = 36 }: { name: string; size?: number }) => <View style={{ width: size, height: size, borderRadius: size / 2, backgroundColor: t.primaryTint, alignItems: "center", justifyContent: "center" }}><Txt size={size * 0.36} weight="700" tone={t.primary}>{initials(name)}</Txt></View>;

/** A clock that ticks while something is running. */
function useNow(on: boolean): number {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => { if (!on) return; const i = setInterval(() => setNow(Date.now()), 15_000); return () => clearInterval(i); }, [on]);
  return now;
}
/** Time worked, and a bar against the time it should take (red when it is over). */
export function StepClock({ w }: { w: WorkOrderRow }) {
  const now = useNow(!!w.runningSince), text = stepTime(w, now), part = w.minutes > 0 && w.status === "in_progress" ? workedSec(w, now) / (w.minutes * 60) : 0;
  if (!text) return null;
  return <View style={{ gap: 6 }}><Txt size={13} tone={part > 1 ? t.alert : t.muted}>{text}</Txt>{part > 0 ? <View style={{ height: 6, borderRadius: 3, backgroundColor: t.bg, overflow: "hidden" }}><View style={{ height: 6, width: `${Math.min(100, Math.round(part * 100))}%`, backgroundColor: part > 1 ? t.alert : t.primary }} /></View> : null}</View>;
}

/** Photos and PDFs of a step: tap to open; with `onFiles` a photo can be added or a file taken off. */
export function StepFiles({ files, onFiles }: { files: StepFile[]; onFiles?: (f: StepFile[]) => void }) {
  const [show, setShow] = useState<{ name: string; uri: string } | null>(null), [err, setErr] = useState(""), [busy, setBusy] = useState(false);
  const open = async (f: StepFile) => {
    setErr("");
    try {
      const d = await api.get<{ name: string; mime: string; data: string }>(`/attachments/${f.id}/file`);
      if (d.mime.startsWith("image/")) setShow({ name: d.name, uri: `data:${d.mime};base64,${d.data}` }); else await saveFile(d.name, Uint8Array.from(atob(d.data), (c) => c.charCodeAt(0)), d.mime);
    } catch (x) { setErr(friendlyError(x)); }
  };
  const add = async () => {
    setBusy(true); setErr("");
    try { const p = await pickPhoto(); if (p) { const r = await api.post<{ id: string }>("/attachments", { kind: "step", entityId: uuid(), name: p.name, mime: p.mime, data: p.base64 }); onFiles?.([...files, { id: r.id, name: p.name, mime: p.mime }]); } } catch (x) { setErr(friendlyError(x)); } finally { setBusy(false); }
  };
  if (!files.length && !onFiles) return null;
  return (
    <View style={{ gap: 6 }}>
      {files.map((f) => (
        <View key={f.id} style={{ flexDirection: "row", alignItems: "center" }}>
          <Pressable accessibilityRole="button" onPress={() => void open(f)} style={{ flex: 1, minHeight: 44, flexDirection: "row", alignItems: "center", gap: 8 }}><Ico n={f.mime.startsWith("image/") ? "image" : "receipt"} size={18} color={t.primary} /><Txt size={14} weight="600" tone={t.primary} lines={1} style={{ flex: 1 }}>{f.name}</Txt></Pressable>
          {onFiles ? <Pressable accessibilityRole="button" accessibilityLabel={`Remove ${f.name}`} onPress={() => onFiles(files.filter((x) => x.id !== f.id))} style={{ width: 44, height: 44, alignItems: "center", justifyContent: "center" }}><Ico n="close" size={18} color={t.muted} /></Pressable> : null}
        </View>
      ))}
      {onFiles && files.length < 5 ? <Button kind="ghost" label="Add a photo" busy={busy} onPress={() => void add()} /> : null}
      {err ? <Note bad>{err}</Note> : null}
      <SheetFrame visible={!!show} title={show?.name ?? ""} onClose={() => setShow(null)}>{show ? <Image accessibilityLabel={show.name} source={{ uri: show.uri }} style={{ width: "100%", height: 420 }} resizeMode="contain" /> : null}</SheetFrame>
    </View>
  );
}
const uuid = (): string => "xxxxxxxx-xxxx-4xxx-8xxx-xxxxxxxxxxxx".replace(/x/g, () => Math.floor(Math.random() * 16).toString(16));

/** What to take care of in a step. */
export function StepNote({ w }: { w: WorkOrderRow }) {
  if (!w.instructions && !w.files.length) return null;
  return (
    <View style={{ backgroundColor: t.bg, borderRadius: 12, padding: 12, gap: 6 }}>
      {w.unread ? <Txt size={13} weight="700" tone={t.pay.text}>Changed. {w.worker || "The worker"} has not read it yet</Txt> : null}
      {w.instructions ? <Txt size={14}>{w.instructions}</Txt> : null}
      <StepFiles files={w.files} />
    </View>
  );
}

const AWAY: Record<ShopPerson["today"], string> = { leave: "on leave today", absent: "absent today", left: "gone home", not_in: "not in yet today", here: "", unknown: "" };
/** Who does a step: the people of its section, or one person for this order alone. */
export function StepDoer({ people, center, value, onChange }: { people: ShopPerson[]; center: { id: string; name: string } | null; value: string; onChange: (id: string) => void }) {
  const own = center ? people.filter((p) => p.workCenterId === center.id) : [];
  return (
    <View style={{ gap: 6 }}>
      <Select label="Who does it" value={value} onChange={onChange} allowEmpty emptyLabel={center ? `The people of ${center.name}` : "Anyone with a PIN"} placeholder={own.length ? own.map((p) => p.name).join(", ") : center ? `Anyone (nobody is in ${center.name} yet)` : "Anyone with a PIN"}
        options={people.map((p) => ({ value: p.id, label: p.name, sub: [p.hasPin ? "" : "no PIN yet", AWAY[p.today]].filter(Boolean).join(", ") || undefined }))} />
      {value ? <Note>Only for this order, in place of the people of the section.</Note> : null}
    </View>
  );
}

/** Give a step to someone and write what to take care of, also while the order is being made. */
export function StepEditSheet({ w, onClose, onDone }: { w: WorkOrderRow; onClose: () => void; onDone: () => void }) {
  const people = useLoad(() => api.get<ShopPerson[]>("/shop-floor/people"));
  const [who, setWho] = useState(w.assignedId ?? ""), [text, setText] = useState(w.instructions), [files, setFiles] = useState(w.files), [out, setOut] = useState({ outside: !!w.outside, jobPartyId: w.jobPartyId ?? "", jobParty: w.jobParty ?? "", jobRate: w.jobRate ? String(w.jobRate) : "" }), [err, setErr] = useState(""), [busy, setBusy] = useState(false);
  const started = w.status === "in_progress", place = started ? {} : out.outside ? { outside: true, jobPartyId: out.jobPartyId || null, jobRate: Number(out.jobRate) || 0 } : { outside: false };
  const save = async () => { setBusy(true); setErr(""); try { await api.patch(`/work-orders/${w.id}`, { employeeId: who || null, instructions: text.trim(), files, ...place }); onDone(); } catch (x) { setErr(friendlyError(x)); setBusy(false); } };
  return (
    <SheetFrame visible title={`${w.seq}. ${w.name}`} onClose={onClose}>
      {started ? null : <StepPlace value={out} onChange={(p) => setOut({ ...out, ...p })} />}
      {out.outside ? null : <StepDoer people={people.data ?? []} center={w.workCenterId ? { id: w.workCenterId, name: w.workCenter } : null} value={who} onChange={setWho} />}
      <Field label="Instructions (optional)" value={text} onChangeText={setText} multiline maxLength={1000} autoCapitalize="sentences" placeholder="What to take care of in this step" style={{ minHeight: 90, paddingTop: 12, textAlignVertical: "top" }} />
      <StepFiles files={files} onFiles={setFiles} />
      {err ? <Note bad>{err}</Note> : null}
      <Button label="Save" busy={busy} onPress={() => void save()} />
    </SheetFrame>
  );
}

type What = "start" | "pause" | "done";
/** Start, pause and finish a step, each with the name and PIN of the one doing it. `watch`: only look on; a manager can still put it back. */
export function StepButtons({ w, watch, onChange }: { w: WorkOrderRow; watch?: boolean; onChange: () => void }) {
  const a = useAccess(), edit = a.can("production", "edit"), [ask, setAsk] = useState<What | null>(null), [undo, setUndo] = useState(false);
  const over = w.planStatus === "done" || w.planStatus === "cancelled", doing = w.status === "in_progress";
  const back = edit && (w.status === "done" ? !watch && w.planStatus !== "cancelled" : doing && !over);
  const work: [string, What, boolean][] = watch || over || w.status === "waiting" || w.status === "done" ? [] : w.status === "ready" ? [["Start", "start", true]] : w.runningSince ? [["Finish", "done", true], ["Pause", "pause", false]] : [["Carry on", "start", true], ["Finish", "done", false]];
  if (!work.length && !back) return null;
  return (
    <View style={{ flexDirection: "row", flexWrap: "wrap", gap: 8 }}>
      {work.map(([label, what, main]) => <View key={label} style={{ flexGrow: 1, minWidth: 100 }}><Button kind={main ? "primary" : "ghost"} label={label} onPress={() => setAsk(what)} /></View>)}
      {back ? <View style={{ flexGrow: 1, minWidth: 100 }}><Button kind="ghost" label={w.status === "done" ? "Correct the count" : "Undo"} onPress={() => setUndo(true)} /></View> : null}
      {ask ? <WorkSheet w={w} what={ask} onClose={() => setAsk(null)} onDone={() => { setAsk(null); onChange(); }} /> : null}
      <ConfirmSheet visible={undo} danger={false} title={w.status === "done" ? `Open ${w.name} again?` : `Put ${w.name} back?`} confirmLabel={w.status === "done" ? "Open again" : "Put back"} onClose={() => setUndo(false)}
        message={w.status === "done" ? `The person and time stay; press Finish again with the right count.${w.planStatus === "done" ? " Until then the finished pieces are taken out of stock." : ""}` : "It goes back to not started. Its time and count are cleared."}
        onConfirm={async () => { await api.post(`/work-orders/${w.id}/undo`, {}); onChange(); }} />
    </View>
  );
}

function WorkSheet({ w, what, onClose, onDone }: { w: WorkOrderRow; what: What; onClose: () => void; onDone: () => void }) {
  const load = useLoad(() => api.get<StepPeople>(`/work-orders/${w.id}/people`)), d = load.data;
  const [picked, setPicked] = useState(""), [pin, setPin] = useState(""), [good, setGood] = useState(String(w.inQty)), [note, setNote] = useState(""), [err, setErr] = useState(""), [busy, setBusy] = useState(false);
  // Only the one doing a step finishes it, so nobody else is offered then.
  const people = (d?.people ?? []).filter((p) => what !== "done" || !w.workerId || p.id === w.workerId);
  const who = picked || (people.length === 1 ? people[0]!.id : people.find((p) => p.id === (what === "pause" ? w.workerId : d?.me))?.id), person = people.find((p) => p.id === who);
  const verb = what === "start" ? (w.status === "in_progress" ? "Carry on" : "Start") : what === "pause" ? "Pause" : "Finish";
  const save = async () => {
    if (!who) return setErr("Choose your name.");
    if (!/^\d{4,6}$/.test(pin)) return setErr("Enter your PIN.");
    const bad = what === "done" ? goodError(good, w.inQty, w.unit) : "";
    if (bad) return setErr(bad);
    setBusy(true); setErr("");
    try { await api.post(`/work-orders/${w.id}/${what}`, { employeeId: who, pin, ...(what === "done" ? { goodQty: Number(good), note: note.trim() } : {}) }); onDone(); } catch (x) { setErr(friendlyError(x)); setPin(""); setBusy(false); }
  };
  return (
    <SheetFrame visible title={`${verb}: ${w.name}`} onClose={onClose}>
      <Note>{w.item} · {w.inQty} {w.unit} · {w.planNumber}</Note>
      {what === "start" && w.short.length ? <Note bad>Not enough in stock: {w.short.join(", ")}.</Note> : null}
      {d && people.length === 0 ? <Note bad>{what === "done" && w.worker ? `${w.worker} is doing this step but is no longer in this section. Pause it, and let someone else carry on.` : "Nobody can do this step yet. Add the people who work here in Work centers."}</Note> : null}
      {people.map((p) => (
        <Pressable key={p.id} accessibilityRole="radio" accessibilityState={{ checked: p.id === who }} onPress={() => { setPicked(p.id); setPin(""); setErr(""); }} style={{ minHeight: 56, flexDirection: "row", alignItems: "center", gap: 10, paddingHorizontal: 12, borderRadius: 14, borderWidth: p.id === who ? 2 : 1, borderColor: p.id === who ? t.primary : t.line }}>
          <Avatar name={p.name} /><View style={{ flex: 1 }}><Txt size={15} weight="600">{p.name}</Txt>{!p.hasPin ? <Txt size={12} tone={t.muted}>No PIN yet</Txt> : null}</View>{p.id === who ? <Ico n="check" size={20} color={t.primary} /> : null}
        </Pressable>
      ))}
      {person && !person.hasPin ? <Note bad>{person.name} has no PIN, so they cannot work on a step. Set it in Work centers.</Note> : null}
      {person?.hasPin ? <Field key={who} label={`PIN of ${person.name}`} value={pin} onChangeText={(v) => setPin(v.replace(/\D/g, ""))} secureTextEntry keyboardType="number-pad" maxLength={6} /> : null}
      {what === "done" && person?.hasPin ? <GoodBox good={good} onGood={setGood} came={w.inQty} unit={w.unit} note={w.seq === w.steps ? "This finishes the order: the good pieces go into stock." : "The good pieces go on to the next step."} /> : null}
      {what === "done" && person?.hasPin ? <Field label="Note (optional)" value={note} onChangeText={setNote} maxLength={300} autoCapitalize="sentences" placeholder="Why some were rejected" /> : null}
      {err || load.error ? <Note bad>{err || load.error?.message}</Note> : null}
      <Button label={verb} busy={busy} disabled={!person?.hasPin} onPress={() => void save()} />
    </SheetFrame>
  );
}

const GoodBox = ({ good, onGood, came, unit, note }: { good: string; onGood: (v: string) => void; came: number; unit: string; note: string }) => (
  <View style={{ gap: 6 }}><Field label={`How many are good? (${unit})`} value={good} onChangeText={onGood} keyboardType="decimal-pad" /><Note>{goodHint(good, came, unit)}. {good.trim() && Number(good) === 0 ? ALL_BAD : note}</Note></View>
);

/** Finish an order that has no steps: how many came out good. */
export function FinishSheet({ title, came, unit, onClose, onSave }: { title: string; came: number; unit: string; onClose: () => void; onSave: (good: number) => Promise<void> }) {
  const [good, setGood] = useState(String(came)), [err, setErr] = useState(""), [busy, setBusy] = useState(false);
  const save = async () => { const bad = goodError(good, came, unit); if (bad) return setErr(bad); setBusy(true); setErr(""); try { await onSave(Number(good)); } catch (x) { setErr(friendlyError(x)); setBusy(false); } };
  return <SheetFrame visible title={title} onClose={onClose}><GoodBox good={good} onGood={setGood} came={came} unit={unit} note="The good pieces go into stock." />{err ? <Note bad>{err}</Note> : null}<Button label="Finish" busy={busy} onPress={() => void save()} /></SheetFrame>;
}
