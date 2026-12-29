"use client";
import { useEffect, useState } from "react";
import { LEAVE_TYPES, placesText, type DayStatus, type LeaveRow } from "@dhagabook/shared";
import { Btn, Card, Chip, Empty, Input, Kpi, PageHead, Sel, Tbl } from "../../components/ds";
import { hr } from "../../lib/ext-api";
import { punchWhere } from "../../lib/where";
import { useSession } from "../session";
import { AttendanceCalendar } from "../_ext/calendar";
import { Err, Modal, MonthPick, thisMonth, dmy, errMsg, hrs, useLoad } from "../_ext/ui";
import { todayIso } from "../../lib/dates";

const LABEL: Record<DayStatus, [string, "green" | "yellow" | "grey" | "blue"]> = { not_in: ["Not punched in", "grey"], working: ["Working", "green"], on_break: ["On a break", "yellow"], out: ["Done for today", "blue"], leave: ["On leave today", "yellow"] };
const EV: Record<string, string> = { in: "Punched in", break_start: "Break started", break_end: "Break ended", out: "Punched out" };
const MARK: Record<string, string> = { P: "Present", L: "Leave", W: "Weekly off", A: "Absent", "": "" };

/** The only screen an employee login sees: punch in, take a break, punch out. */
export default function MyAttendance() {
  const s = useSession();
  const [month, setMonth] = useState(thisMonth()), [view, setView] = useState<"list" | "calendar">("calendar");
  const { data: res, error, reload } = useLoad(() => hr.myDay(s.team.id, month), [s.team.id, month]);
  const d = res && "linked" in res ? undefined : res, unlinked = !!res && "linked" in res;
  const [err, setErr] = useState<string>(), [note, setNote] = useState<string>(), [busy, setBusy] = useState(false), [now, setNow] = useState(() => new Date());
  useEffect(() => { const i = setInterval(() => { setNow(new Date()); void reload(); }, 60_000); return () => clearInterval(i); }, [reload]);
  const go = async (kind: string) => { setBusy(true); setErr(undefined); setNote(undefined); try { const w = await punchWhere(kind, !!d?.punchPlaces?.length); if (w.stop) { setErr(w.stop); return; } await hr.punch(s.team.id, kind, w.at); setNote(w.note); await reload(); } catch (e) { setErr(errMsg(e)); } finally { setBusy(false); } };
  const st = d?.status ?? "not_in";
  const live = d?.workedMin ?? 0;
  return (
    <>
      <PageHead title="My attendance" sub={d ? `${d.employee.name} · ${dmy(d.date)}` : ""} />
      <Err>{error ?? err}</Err>
      {unlinked && <Card><Empty>No employee profile is linked to this login. This page is for staff who punch in; add yourself under Staff if you need it.</Empty></Card>}
      {d && (
        <>
          <Card>
            <div className="punch">
              <div className="punch-now" aria-live="polite">
                <div className="punch-time">{now.toLocaleTimeString("en-IN", { timeZone: "Asia/Kolkata", hour: "2-digit", minute: "2-digit", hour12: true })}</div>
                <Chip tone={LABEL[st][1]}>{LABEL[st][0]}</Chip>
                {d.inAt && <p className="sub" style={{ margin: "6px 0 0" }}>In {d.inAt}{d.outAt ? ` · Out ${d.outAt}` : ""} · Break {hrs(d.breakMin)} · Worked {hrs(live)}</p>}
              </div>
              <div className="punch-btns">
                {st === "not_in" && <Btn busy={busy} onClick={() => void go("in")}>Punch in</Btn>}
                {st === "working" && <>{d.fixedBreakMin === 0 && !d.breakTaken && <Btn kind="secondary" busy={busy} onClick={() => void go("break_start")}>Break out</Btn>}<Btn busy={busy} onClick={() => void go("out")}>Punch out</Btn></>}
                {st === "working" && d.fixedBreakMin > 0 && <p className="sub" style={{ margin: 0 }}>Break {hrs(d.fixedBreakMin)} is fixed and taken off automatically.{d.shiftMin > 0 ? ` Shift ${hrs(d.shiftMin)}.` : ""}</p>}
                {st === "working" && d.fixedBreakMin === 0 && d.breakTaken && <p className="sub" style={{ margin: 0 }}>Your break is done. Just punch out when you finish.</p>}
                {st === "on_break" && <Btn busy={busy} onClick={() => void go("break_end")}>Break in</Btn>}
                {st === "out" && <p className="sub" style={{ margin: 0 }}>You are done for today. See you tomorrow.</p>}
                {st === "leave" && <p className="sub" style={{ margin: 0 }}>You are on approved leave today.</p>}
              </div>
            </div>
            {st === "not_in" && !!d.punchPlaces?.length && <p style={{ margin: "10px 0 0" }}>You can punch in within {placesText(d.punchPlaces)}.</p>}
            {(st === "not_in" || st === "working") && <p className="sub" style={{ margin: "6px 0 0" }}>Your location is taken only when you punch in or out.</p>}
            {note && <p className="sub" role="status" style={{ margin: "6px 0 0" }}>{note}</p>}
            {d.events.length > 0 && <ul className="punch-log" aria-label="Today">{d.events.map((e, i) => <li key={i}><b>{e.t}</b> {EV[e.kind]}</li>)}</ul>}
          </Card>
          <div className="kpis">
            <Kpi tone="green" label="Days present" value={d.month.daysPresent} note="This month" testId="my-days" />
            <Kpi tone="blue" label="Hours worked" value={hrs(d.month.workedMin)} note="This month" />
          </div>
          <div className="hist-tabs" role="group" aria-label="View">
            <MonthPick value={month} onChange={setMonth} />
            <Btn kind={view === "calendar" ? "primary" : "secondary"} onClick={() => setView("calendar")}>Calendar</Btn>
            <Btn kind={view === "list" ? "primary" : "secondary"} onClick={() => setView("list")}>List</Btn>
          </div>
          {view === "calendar" ? <Card><AttendanceCalendar month={month} rows={d.month.rows} /></Card> : d.month.rows.length === 0 ? <Card><Empty>Your days will show here after you punch in.</Empty></Card> : (
            <Tbl cards min={560} head={[{ label: "Date" }, { label: "Status" }, { label: "In" }, { label: "Out" }, { label: "Break", right: true }, { label: "Worked", right: true }]}>
              {d.month.rows.map((r) => <tr key={r.date}><td className="b">{dmy(r.date)}</td><td>{MARK[r.mark]}</td><td>{r.inAt ?? "–"}</td><td>{r.outAt ?? "–"}</td><td className="r">{hrs(r.breakMin)}</td><td className="r">{hrs(r.workedMin)}</td></tr>)}
            </Tbl>
          )}
        </>
      )}
      {!unlinked && <MyLeave />}
    </>
  );
}

const TONE: Record<LeaveRow["status"], "yellow" | "green" | "grey"> = { pending: "yellow", approved: "green", rejected: "grey", cancelled: "grey" };
const cap = (x: string) => x[0]!.toUpperCase() + x.slice(1);

/** Ask for leave; the owner approves it under Leave. */
function MyLeave() {
  const s = useSession();
  const { data, error, reload } = useLoad(() => hr.myLeaves(s.team.id), [s.team.id]);
  const [open, setOpen] = useState(false);
  return (
    <>
      <PageHead title="My leave" sub="Ask for leave; your manager approves it"><Btn icon="plus" onClick={() => setOpen(true)}>Apply for leave</Btn></PageHead>
      <Err>{error}</Err>
      {data && data.length === 0 ? <Card><Empty>You have not asked for any leave yet.</Empty></Card> : (
        <Tbl cards min={520} head={[{ label: "Dates" }, { label: "Type" }, { label: "Days", right: true }, { label: "Status" }]}>
          {(data ?? []).map((l) => <tr key={l.id}><td className="b">{dmy(l.fromDate)}{l.toDate !== l.fromDate ? ` to ${dmy(l.toDate)}` : ""}</td><td>{cap(l.type)}</td><td className="r">{l.days}</td><td><Chip tone={TONE[l.status]}>{cap(l.status)}</Chip></td></tr>)}
        </Tbl>
      )}
      {open && <ApplyLeave onClose={() => setOpen(false)} onSaved={() => { setOpen(false); void reload(); }} />}
    </>
  );
}
function ApplyLeave({ onClose, onSaved }: { onClose: () => void; onSaved: () => void }) {
  const s = useSession();
  const [f, setF] = useState({ type: "casual", fromDate: todayIso(), toDate: todayIso(), reason: "" });
  const [err, setErr] = useState<string>(), [busy, setBusy] = useState(false);
  const save = async () => { setBusy(true); setErr(undefined); try { await hr.applyLeave(s.team.id, f); onSaved(); } catch (e) { setErr(errMsg(e)); } finally { setBusy(false); } };
  return (
    <Modal title="Apply for leave" onClose={onClose} footer={<><Btn kind="secondary" onClick={onClose}>Cancel</Btn><Btn busy={busy} onClick={() => void save()}>Send request</Btn></>}>
      <div className="fgrid">
        <Sel label="Type" value={f.type} onChange={(e) => setF({ ...f, type: e.target.value })}>{LEAVE_TYPES.map((t) => <option key={t} value={t}>{cap(t)}{t === "unpaid" ? " (no salary)" : ""}</option>)}</Sel>
        <Input label="From" type="date" value={f.fromDate} onChange={(e) => setF({ ...f, fromDate: e.target.value, toDate: e.target.value > f.toDate ? e.target.value : f.toDate })} />
        <Input label="To" type="date" value={f.toDate} min={f.fromDate} onChange={(e) => setF({ ...f, toDate: e.target.value })} />
        <Input label="Reason" value={f.reason} maxLength={200} onChange={(e) => setF({ ...f, reason: e.target.value })} />
      </div>
      <Err>{err}</Err>
    </Modal>
  );
}
