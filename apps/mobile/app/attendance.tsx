import { useEffect, useState } from "react";
import { useLocalSearchParams } from "expo-router";
import { Share, View } from "react-native";
import type { AttendanceGrid, MyDay, NoEmployee, PunchLinkInfo, TodayRow } from "@dhagabook/shared";
import { useAccess } from "../lib/access";
import { DayBar, DayPeople, DayStepper, DayTiles, isDayFilter, useDay } from "../lib/attendance-day";
import { api } from "../lib/client";
import { friendlyError } from "../lib/errors";
import { useLoad } from "../lib/hooks";
import { Segments } from "../lib/list";
import { todayIso } from "../lib/format";
import { Select, SheetFrame } from "../lib/ui-forms";
import { hrs } from "../lib/staff-logic";
import { Kpis, MonthStepper } from "../lib/staff-ui";
import { Async, Badge, Button, Card, IconButton, Note, Row, Screen, Txt, t } from "../lib/ui";

const TODAY = todayIso();
const LABEL: Record<string, [string, "good" | "warn" | "muted"]> = { not_in: ["Not punched in", "muted"], working: ["Working", "good"], on_break: ["On a break", "warn"], out: ["Done for today", "muted"], leave: ["On leave today", "warn"] };

/** Who came today, and the month in short. The owner marks here; an employee sees only their own card. */
export default function Attendance() {
  const start = useLocalSearchParams<{ f?: string }>().f, [show, setShow] = useState(isDayFilter(start) ? start! : "all"), a = useAccess();
  const [view, setView] = useState<"day" | "month">("day");
  const [day, setDay] = useState(TODAY);
  const [month, setMonth] = useState(TODAY.slice(0, 7));
  const [link, setLink] = useState(false);
  const m = view === "day" ? day.slice(0, 7) : month;
  const grid = useLoad(() => api.get<AttendanceGrid>("/attendance", { month: m }), [m]);
  /** Today, a punch or an approved leave counts until someone marks the day, as on Home. */
  const board = useLoad(() => (view === "day" && day === TODAY ? api.get<TodayRow[]>("/attendance/today").catch(() => []) : Promise.resolve([] as TodayRow[])), [view, day]);
  const roleLoad = useLoad(async () => { const me = await api.me(); return (await api.teams()).find((x) => x.id === me.teamId)?.role ?? ""; });
  const mine = useLoad(() => api.get<MyDay | NoEmployee>("/me/attendance").catch(() => ({ linked: false }) as NoEmployee));
  const role = roleLoad.data ?? "", onlyMine = role === "employee", edit = a.can("hr", "edit"), d = useDay(day, grid, board), days = view === "day";
  const reload = () => { grid.reload(); board.reload(); };
  return (
    <Screen title="Attendance" refresh={{ ...grid, reload: () => { reload(); mine.reload(); } }}
      right={role === "owner" || role === "manager" ? <IconButton glyph="share" label="Attendance link" onPress={() => setLink(true)} /> : undefined}
      top={onlyMine ? undefined : <>
        <Segments value={view} onChange={setView} items={[{ value: "day", label: "Day" }, { value: "month", label: "Month" }]} />
        {days ? <DayStepper day={day} onChange={setDay} /> : <MonthStepper month={month} onChange={setMonth} max={TODAY.slice(0, 7)} />}
        {days && grid.data ? <DayTiles d={d} show={show} onShow={setShow} /> : null}
      </>}
      bottom={!onlyMine && days && edit && grid.data ? <DayBar d={d} day={day} /> : undefined}>
      <PunchCard load={mine} />
      {onlyMine ? null : days ? <DayPeople d={d} day={day} show={show} onShow={setShow} grid={grid} edit={edit} onDone={reload} /> : (
        <Async load={grid}>{(g) => g.employees.length === 0 ? <Note>No working employees yet. Add them under Employees.</Note> : (
          <Card title={`${g.employees.length} ${g.employees.length === 1 ? "employee" : "employees"}`}>
            {g.employees.map((e, i) => {
              const vals = Object.values(e.marks), count = (k: string) => vals.filter((v) => v === k).length;
              return <Row key={e.id} first={i === 0} href={`/staff/${e.id}`} title={e.name} sub={`Present ${count("P")} · Half ${count("H")} · Leave ${count("L")} · Absent ${count("A")}`} right={<><Txt size={15} weight="700">{e.total}</Txt><Txt size={11} tone={t.muted}>paid days</Txt></>} />;
            })}
          </Card>
        )}</Async>
      )}
      <SheetFrame visible={link} title="Attendance link" onClose={() => setLink(false)}>{link ? <LinkCard /> : null}</SheetFrame>
    </Screen>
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
    <>
      <Note>Send this link to your team. They choose their name, enter their PIN and take a selfie. Set each PIN on the employee page.</Note>
      {url ? <Txt size={13}>{url}</Txt> : <Note>No link yet.</Note>}
      {info.data?.expiresAt ? <Note>{info.data.expiresAt < TODAY ? "This link has ended. Make a new one." : `This link ends on ${info.data.expiresAt}.`}</Note> : null}
      <Select label="Link ends" value={ends} onChange={(v) => setEnds(v || "never")} options={[{ value: "never", label: "Never" }, { value: "7", label: "In 7 days" }, { value: "30", label: "In 30 days" }, { value: "90", label: "In 90 days" }]} />
      {url ? <Button label="Share link" onPress={() => void Share.share({ message: url })} /> : null}
      <Button kind="ghost" label={url ? "Make a new link (stops the old one)" : "Make a link"} onPress={() => void make()} />
      {url ? <Button kind="ghost" label="Stop the link" onPress={() => void stop()} /> : null}
      {err ? <Note bad>{err}</Note> : null}
    </>
  );
}
