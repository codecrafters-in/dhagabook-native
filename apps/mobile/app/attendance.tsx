import { useEffect, useState } from "react";
import { useLocalSearchParams } from "expo-router";
import { Pressable, Share, View } from "react-native";
import type { AttendanceGrid, MyDay, NoEmployee, PunchLinkInfo, TodayRow } from "@dhagabook/shared";
import { api } from "../lib/client";
import { friendlyError } from "../lib/errors";
import { useLoad } from "../lib/hooks";
import { shortDate, todayIso } from "../lib/format";
import { addDays } from "../lib/forms";
import { dayMark } from "../lib/home-logic";
import { Ico } from "../lib/icons";
import { Select, SheetFrame } from "../lib/ui-forms";
import { hrs, MARK_NAME, monthName } from "../lib/staff-logic";
import { Kpis, MonthStepper } from "../lib/staff-ui";
import { Async, Badge, Button, Card, Chips, Field, Note, Row, Screen, Txt, go, t } from "../lib/ui";

const TODAY = todayIso();
const MARKS = ["P", "H", "L", "W", "A"] as const;
const LABEL: Record<string, [string, "good" | "warn" | "muted"]> = { not_in: ["Not punched in", "muted"], working: ["Working", "good"], on_break: ["On a break", "warn"], out: ["Done for today", "muted"], leave: ["On leave today", "warn"] };

const SHOW = [["all", "All"], ["P", "Present"], ["A", "Absent"], ["L", "On leave"], ["H", "Half day"], ["W", "Weekly off"], ["none", "Not marked"]] as const;

export default function Attendance() {
  const start = useLocalSearchParams<{ f?: string }>().f, [show, setShow] = useState<string>(SHOW.find(([v]) => v === start)?.[0] ?? "all");
  const [view, setView] = useState<"day" | "month">("day");
  const [day, setDay] = useState(TODAY);
  const [month, setMonth] = useState(TODAY.slice(0, 7));
  const m = view === "day" ? day.slice(0, 7) : month;
  const grid = useLoad(() => api.get<AttendanceGrid>("/attendance", { month: m }), [m]);
  /** Today, a punch or an approved leave counts until someone marks the day, as on Home. */
  const board = useLoad(() => (view === "day" && day === TODAY ? api.get<TodayRow[]>("/attendance/today").catch(() => []) : Promise.resolve([] as TodayRow[])), [view, day]);
  const roleLoad = useLoad(async () => { const me = await api.me(); return (await api.teams()).find((x) => x.id === me.teamId)?.role ?? ""; });
  const mine = useLoad(() => api.get<MyDay | NoEmployee>("/me/attendance").catch(() => ({ linked: false }) as NoEmployee));
  const [leaveFor, setLeaveFor] = useState<{ id: string; name: string } | null>(null);
  const [err, setErr] = useState("");
  const [busy, setBusy] = useState("");
  const role = roleLoad.data ?? "";
  const onlyMine = role === "employee";

  async function mark(id: string, mk: string) {
    setErr("");
    try { await api.put("/attendance", { employeeId: id, date: day, mark: mk || null }); grid.reload(); } catch (x) { setErr(friendlyError(x)); }
  }
  async function markToday() {
    setBusy("today"); setErr("");
    try { await api.post("/attendance/mark-today", {}); grid.reload(); } catch (x) { setErr(friendlyError(x)); } finally { setBusy(""); }
  }
  const markOf = (e: AttendanceGrid["employees"][number]) => dayMark(e, day, day === TODAY ? board.data?.find((b) => b.id === e.id)?.status : undefined);
  const inShow = (e: AttendanceGrid["employees"][number], v: string) => v === "all" || (markOf(e) || "none") === v;
  const refresh = { ...grid, reload: () => { grid.reload(); board.reload(); mine.reload(); } };
  return (
    <Screen title="Attendance" refresh={refresh}>
      <PunchCard load={mine} />
      {onlyMine ? null : (
        <>
          <Chips value={view} onChange={setView} items={[{ value: "day", label: "Day" }, { value: "month", label: "Month summary" }]} />
          {view === "day" ? <DayStepper day={day} onChange={setDay} /> : <MonthStepper month={month} onChange={setMonth} max={TODAY.slice(0, 7)} />}
          {view === "day" ? <Chips value={show} onChange={setShow} items={SHOW.map(([value, label]) => ({ value, label: `${label}${grid.data ? ` ${grid.data.employees.filter((e) => inShow(e, value)).length}` : ""}` }))} /> : null}
          {err ? <Note bad>{err}</Note> : null}
          <Async load={grid}>{(g) => view === "day" ? (
            <>
              {day === TODAY && g.employees.some((e) => !e.marks[String(Number(day.slice(8)))]) ? <Button label="Mark everyone not marked as present" kind="ghost" busy={busy === "today"} onPress={() => void markToday()} /> : null}
              {g.employees.length === 0 ? <Note>No working employees yet. Add them under Employees.</Note> : !g.employees.some((e) => inShow(e, show)) ? <Note>Nobody here on this day.</Note> : g.employees.filter((e) => inShow(e, show)).map((e, i) => {
                const cur = e.marks[String(Number(day.slice(8)))] ?? "";
                return (
                  <View key={e.id} style={{ gap: 8, paddingVertical: 8, borderTopWidth: i === 0 ? 0 : 1, borderTopColor: t.line }}>
                    <View style={{ flexDirection: "row", justifyContent: "space-between", alignItems: "center" }}>
                      <Pressable onPress={() => go(`/staff/${e.id}`)} style={{ minHeight: 32, justifyContent: "center" }}><Txt size={15} weight="600">{e.name}</Txt></Pressable>
                      <Txt size={12} tone={t.muted}>{cur || !markOf(e) ? MARK_NAME[cur] : markOf(e) === "L" ? "On approved leave" : "Punched in"}</Txt>
                    </View>
                    <View style={{ flexDirection: "row", gap: 6 }}>
                      {MARKS.map((k) => (
                        <Pressable key={k} accessibilityRole="button" accessibilityLabel={`${e.name}: ${MARK_NAME[k]}`} accessibilityState={{ selected: cur === k }} onPress={() => (k === "L" && cur !== "L" ? setLeaveFor({ id: e.id, name: e.name }) : void mark(e.id, cur === k ? "" : k))}
                          style={{ flex: 1, minHeight: 44, borderRadius: 12, alignItems: "center", justifyContent: "center", backgroundColor: cur === k ? t.primary : t.surface, borderWidth: 1, borderColor: cur === k ? t.primary : t.line }}>
                          <Txt weight="700" tone={cur === k ? t.primaryOnColor : t.ink}>{k}</Txt>
                        </Pressable>
                      ))}
                    </View>
                  </View>
                );
              })}
              <Note>P Present · H Half day · L Leave · W Weekly off · A Absent. Tap the same button again to clear.</Note>
            </>
          ) : (
            <>
              <Kpis items={[{ label: "Employees", value: String(g.employees.length), tone: "good" }, { label: "Month", value: monthName(g.month) }]} />
              {g.employees.map((e, i) => {
                const vals = Object.values(e.marks);
                const count = (k: string) => vals.filter((v) => v === k).length;
                return <Row key={e.id} first={i === 0} href={`/staff/${e.id}`} title={e.name} sub={`Present ${count("P")} · Half ${count("H")} · Leave ${count("L")} · Absent ${count("A")}`} right={<><Txt size={15} weight="700">{e.total}</Txt><Txt size={11} tone={t.muted}>paid days</Txt></>} />;
              })}
            </>
          )}</Async>
          {role === "owner" || role === "manager" ? <LinkCard /> : null}
        </>
      )}
      <LeaveDay who={leaveFor} date={day} onClose={() => setLeaveFor(null)} onDone={() => { setLeaveFor(null); grid.reload(); }} />
    </Screen>
  );
}

function DayStepper({ day, onChange }: { day: string; onChange: (d: string) => void }) {
  const b = { width: 44, height: 44, alignItems: "center", justifyContent: "center" } as const;
  return (
    <View style={{ flexDirection: "row", alignItems: "center", justifyContent: "space-between" }}>
      <Pressable accessibilityLabel="Previous day" style={b} onPress={() => onChange(addDays(day, -1))}><Ico n="back" size={22} color={t.ink} /></Pressable>
      <Txt weight="600">{day === TODAY ? "Today, " : ""}{shortDate(day, true)}</Txt>
      <Pressable accessibilityLabel="Next day" disabled={day >= TODAY} style={[b, { opacity: day >= TODAY ? 0.3 : 1 }]} onPress={() => onChange(addDays(day, 1))}><Ico n="next" size={22} color={t.ink} /></Pressable>
    </View>
  );
}

/** My own punch card (employees with a login; the owner has none and sees nothing). */
function PunchCard({ load }: { load: ReturnType<typeof useLoad<MyDay | NoEmployee>> }) {
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState("");
  const [, tick] = useState(0);
  useEffect(() => { const i = setInterval(() => { tick((x) => x + 1); load.reload(); }, 60_000); return () => clearInterval(i); }, [load.reload]);
  const d = load.data && !("linked" in load.data) ? load.data : null;
  if (!d) return null;
  async function punch(kind: string) {
    setBusy(true); setErr("");
    try { await api.post("/me/attendance/punch", { kind }); load.reload(); } catch (x) { setErr(friendlyError(x)); } finally { setBusy(false); }
  }
  const [label, tone] = LABEL[d.status] ?? ["", "muted"];
  return (
    <Card title="My attendance">
      <View style={{ flexDirection: "row", justifyContent: "space-between", alignItems: "center" }}><Txt weight="600">{d.employee.name}</Txt><Badge label={label} tone={tone} /></View>
      {d.inAt ? <Note>In {d.inAt}{d.outAt ? ` · Out ${d.outAt}` : ""} · Break {hrs(d.breakMin)} · Worked {hrs(d.workedMin)}</Note> : null}
      {d.status === "not_in" ? <Button label="Punch in" onPress={() => void punch("in")} busy={busy} /> : null}
      {d.status === "working" ? <>{d.fixedBreakMin > 0 ? <Note>Break {hrs(d.fixedBreakMin)} is fixed and taken off automatically.</Note> : d.breakTaken ? <Note>Your break is done. Just punch out when you finish.</Note> : <Button kind="ghost" label="Break out" onPress={() => void punch("break_start")} busy={busy} />}<Button label="Punch out" onPress={() => void punch("out")} busy={busy} /></> : null}
      {d.status === "on_break" ? <Button label="Break in" onPress={() => void punch("break_end")} busy={busy} /> : null}
      {d.status === "out" ? <Note>You are done for today. See you tomorrow.</Note> : null}
      {d.status === "leave" ? <Note>You are on approved leave today.</Note> : null}
      <Kpis items={[{ label: "Days present", value: String(d.month.daysPresent), note: "This month", tone: "good" }, { label: "Hours worked", value: hrs(d.month.workedMin), note: "This month" }]} />
      {err ? <Note bad>{err}</Note> : null}
    </Card>
  );
}

const LEAVE_KINDS = [{ value: "casual", label: "Casual leave (paid)" }, { value: "sick", label: "Sick leave (paid)" }, { value: "earned", label: "Earned leave (paid)" }, { value: "unpaid", label: "Unpaid leave" }];
/** Leave for one day is a real approved leave request, so payroll knows whether it is paid. */
function LeaveDay({ who, date, onClose, onDone }: { who: { id: string; name: string } | null; date: string; onClose: () => void; onDone: () => void }) {
  const [type, setType] = useState("casual");
  const [reason, setReason] = useState("");
  const [err, setErr] = useState("");
  const [busy, setBusy] = useState(false);
  async function go2() {
    if (!who) return;
    setBusy(true); setErr("");
    let made: { id?: string } | undefined;
    try { made = await api.post<{ id?: string }>("/leave-requests", { employeeId: who.id, fromDate: date, toDate: date, type, reason }); await api.post(`/leave-requests/${made?.id}/decision`, { status: "approved" }); onDone(); }
    catch (x) { if (made?.id) await api.post(`/leave-requests/${made.id}/decision`, { status: "rejected" }).catch(() => undefined); setErr(friendlyError(x)); } finally { setBusy(false); }
  }
  return (
    <SheetFrame visible={!!who} title={who ? `Leave for ${who.name}, ${shortDate(date)}` : "Leave"} onClose={onClose}>
      <Select label="Kind of leave" value={type} onChange={(v) => setType(v || "casual")} options={LEAVE_KINDS} />
      <Field label="Reason (optional)" value={reason} onChangeText={setReason} maxLength={200} autoCapitalize="sentences" />
      <Note>{type === "unpaid" ? "This day is not paid." : "This day is paid."} It is saved as an approved leave.</Note>
      {err ? <Note bad>{err}</Note> : null}
      <Button label="Give leave" onPress={() => void go2()} busy={busy} />
    </SheetFrame>
  );
}

const WEB = process.env.EXPO_PUBLIC_WEB_URL ?? "https://dhagabook-web.vercel.app";
/** The shop link employees open on any phone: name, PIN, selfie. */
function LinkCard() {
  const info = useLoad(() => api.get<PunchLinkInfo>("/punch-link"));
  const [ends, setEnds] = useState("never");
  const [err, setErr] = useState("");
  const url = info.data?.key ? `${WEB}/attendance/${info.data.key}` : "";
  async function make() { setErr(""); try { await api.post("/punch-link", ends === "never" ? {} : { days: Number(ends) }); info.reload(); } catch (x) { setErr(friendlyError(x)); } }
  async function stop() { setErr(""); try { await api.del("/punch-link"); info.reload(); } catch (x) { setErr(friendlyError(x)); } }
  return (
    <Card title="Attendance link">
      <Note>Send this link to your team. They choose their name, enter their PIN and take a selfie. Set each PIN on the employee page.</Note>
      {url ? <Txt size={13}>{url}</Txt> : <Note>No link yet.</Note>}
      {info.data?.expiresAt ? <Note>{info.data.expiresAt < TODAY ? "This link has ended. Make a new one." : `This link ends on ${info.data.expiresAt}.`}</Note> : null}
      <Select label="Link ends" value={ends} onChange={(v) => setEnds(v || "never")} options={[{ value: "never", label: "Never" }, { value: "7", label: "In 7 days" }, { value: "30", label: "In 30 days" }, { value: "90", label: "In 90 days" }]} />
      {url ? <Button label="Share link" onPress={() => void Share.share({ message: url })} /> : null}
      <Button kind="ghost" label={url ? "Make a new link (stops the old one)" : "Make a link"} onPress={() => void make()} />
      {url ? <Button kind="ghost" label="Stop the link" onPress={() => void stop()} /> : null}
      {err ? <Note bad>{err}</Note> : null}
    </Card>
  );
}
