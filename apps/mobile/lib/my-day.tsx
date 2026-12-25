import { useEffect, useState } from "react";
import { View } from "react-native";
import { LEAVE_TYPES, type LeaveRow, type MyDay } from "@dhagabook/shared";
import { api } from "./client";
import { friendlyError } from "./errors";
import { shortDate, todayIso } from "./format";
import { useLoad } from "./hooks";
import { hrs } from "./staff-logic";
import { Badge, Button, Card, Field, Note, Row, Txt, t } from "./ui";
import { DateBox, Select, SheetFrame } from "./ui-forms";

export type Unlinked = { linked: boolean };
const LABEL: Record<MyDay["status"], [string, "good" | "warn" | "muted"]> = { not_in: ["Not punched in", "muted"], working: ["Working", "good"], on_break: ["On a break", "warn"], out: ["Done for today", "muted"], leave: ["On leave today", "warn"] };
const cap = (x: string) => x.charAt(0).toUpperCase() + x.slice(1);

/** The big punch card: the time now, and only the button that fits. */
export function Punch({ d, reload }: { d: MyDay; reload: () => void }) {
  const [now, setNow] = useState(() => new Date()), [busy, setBusy] = useState(false), [err, setErr] = useState("");
  useEffect(() => { const i = setInterval(() => { setNow(new Date()); reload(); }, 60_000); return () => clearInterval(i); }, [reload]);
  const punch = async (kind: string) => { setBusy(true); setErr(""); try { await api.post("/me/attendance/punch", { kind }); reload(); } catch (x) { setErr(friendlyError(x)); } finally { setBusy(false); } };
  const [label, tone] = LABEL[d.status];
  return (
    <Card>
      <View style={{ alignItems: "center", gap: 8, paddingVertical: 8 }}>
        <Txt size={40} weight="700">{now.toLocaleTimeString("en-IN", { hour: "numeric", minute: "2-digit", hour12: true })}</Txt>
        <Badge label={label} tone={tone} />
        {d.inAt ? <Txt size={13} tone={t.muted}>In {d.inAt}{d.outAt ? ` · out ${d.outAt}` : ""} · worked {hrs(d.workedMin)}{d.breakMin ? ` · break ${hrs(d.breakMin)}` : ""}</Txt> : null}
      </View>
      {d.status === "not_in" ? <Button label="Punch in" busy={busy} onPress={() => void punch("in")} /> : null}
      {d.status === "working" ? <>{d.fixedBreakMin === 0 && !d.breakTaken ? <Button kind="ghost" label="Start break" disabled={busy} onPress={() => void punch("break_start")} /> : null}<Button label="Punch out" busy={busy} onPress={() => void punch("out")} />{d.fixedBreakMin > 0 ? <Note>Break {hrs(d.fixedBreakMin)} is fixed and taken off automatically.</Note> : null}</> : null}
      {d.status === "on_break" ? <Button label="End break" busy={busy} onPress={() => void punch("break_end")} /> : null}
      {d.status === "out" ? <Note>You are done for today. See you tomorrow.</Note> : d.status === "leave" ? <Note>You are on approved leave today.</Note> : null}
      {err ? <Note bad>{err}</Note> : null}
    </Card>
  );
}

/** Ask for leave, and see what was answered. */
export function MyLeave() {
  const load = useLoad(() => api.get<LeaveRow[]>("/me/leave-requests")), [open, setOpen] = useState(false), today = todayIso();
  const [f, setF] = useState({ type: "casual", fromDate: today, toDate: today, reason: "" }), [err, setErr] = useState(""), [busy, setBusy] = useState(false);
  const save = async () => { setBusy(true); setErr(""); try { await api.post("/me/leave-requests", f); setOpen(false); load.reload(); } catch (x) { setErr(friendlyError(x)); } finally { setBusy(false); } };
  return (
    <Card title="My leave" sub="Your manager approves it.">
      {(load.data ?? []).slice(0, 10).map((l, i) => <Row key={l.id} first={i === 0} title={`${shortDate(l.fromDate)}${l.toDate !== l.fromDate ? ` to ${shortDate(l.toDate)}` : ""}`} sub={`${cap(l.type)} · ${l.days} day${l.days === 1 ? "" : "s"}`} right={<Badge label={cap(l.status)} tone={l.status === "approved" ? "good" : l.status === "pending" ? "warn" : "muted"} />} />)}
      {load.data?.length === 0 ? <Note>You have not asked for any leave yet.</Note> : null}
      <Button kind="ghost" label="Ask for leave" onPress={() => setOpen(true)} />
      <SheetFrame visible={open} title="Ask for leave" onClose={() => setOpen(false)}>
        <Select label="Type" value={f.type} onChange={(type) => type && setF({ ...f, type })} options={LEAVE_TYPES.map((x) => ({ value: x, label: `${cap(x)}${x === "unpaid" ? " (no salary)" : ""}` }))} />
        <View style={{ flexDirection: "row", gap: 10 }}><View style={{ flex: 1 }}><DateBox label="From" value={f.fromDate} onChange={(v) => setF({ ...f, fromDate: v, toDate: v > f.toDate ? v : f.toDate })} /></View><View style={{ flex: 1 }}><DateBox label="To" value={f.toDate} min={f.fromDate} onChange={(v) => setF({ ...f, toDate: v })} /></View></View>
        <Field label="Reason" value={f.reason} onChangeText={(reason) => setF({ ...f, reason })} maxLength={200} autoCapitalize="sentences" />
        {err ? <Note bad>{err}</Note> : null}
        <Button label="Send request" busy={busy} onPress={() => void save()} />
      </SheetFrame>
    </Card>
  );
}
