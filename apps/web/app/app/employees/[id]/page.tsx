"use client";
import Link from "next/link";
import { useParams } from "next/navigation";
import { useState } from "react";
import { Btn, Card, Empty, Input, Kpi, PageHead, Tbl } from "../../../components/ds";
import { hr } from "../../../lib/ext-api";
import { useSession } from "../../session";
import { AttendanceCalendar } from "../../_ext/calendar";
import { Err, Modal, MonthPick, dmy, errMsg, hrs, monthName, thisMonth, useLoad } from "../../_ext/ui";

const KIND: Record<string, string> = { in: "Punched in", break_start: "Break started", break_end: "Break ended", out: "Punched out" };
const MARK: Record<string, string> = { P: "Present", L: "Leave", W: "Weekly off", A: "Absent", "": "" };

function LoginDialog({ id, current, onClose, onDone }: { id: string; current: string | null; onClose: () => void; onDone: () => void }) {
  const s = useSession();
  const [email, setEmail] = useState(current ?? ""), [pw, setPw] = useState(""), [err, setErr] = useState<string>(), [busy, setBusy] = useState(false);
  const save = async () => { setBusy(true); setErr(undefined); try { await hr.setLogin(s.team.id, id, { email, password: pw }); onDone(); } catch (e) { setErr(errMsg(e)); setBusy(false); } };
  return (
    <Modal title={current ? "Reset login" : "Give a login"} onClose={onClose} footer={<><Btn kind="secondary" onClick={onClose}>Cancel</Btn><Btn busy={busy} onClick={() => void save()}>Save login</Btn></>}>
      <p style={{ margin: 0 }}>The employee signs in with this email and password and can only punch in, take breaks and punch out. Share the password with them yourself.</p>
      <div className="fgrid">
        <Input label="Login email" type="email" value={email} onChange={(e) => setEmail(e.target.value)} />
        <Input label="Password (10 or more characters)" type="text" autoComplete="off" value={pw} onChange={(e) => setPw(e.target.value)} />
      </div>
      <Err>{err}</Err>
    </Modal>
  );
}

function PinDialog({ id, onClose, onDone }: { id: string; onClose: () => void; onDone: () => void }) {
  const s = useSession();
  const [pin, setPin] = useState(""), [err, setErr] = useState<string>(), [busy, setBusy] = useState(false);
  const save = async () => { setBusy(true); setErr(undefined); try { await hr.setPin(s.team.id, id, pin); onDone(); } catch (e) { setErr(errMsg(e)); setBusy(false); } };
  return (
    <Modal title="Attendance PIN" onClose={onClose} footer={<><Btn kind="secondary" onClick={onClose}>Cancel</Btn><Btn busy={busy} onClick={() => void save()}>Save PIN</Btn></>}>
      <p style={{ margin: 0 }}>They pick their name on the shop attendance link and enter this PIN. Tell it to them yourself.</p>
      <Input label="PIN (4 to 6 digits)" inputMode="numeric" maxLength={6} autoComplete="off" value={pin} onChange={(e) => setPin(e.target.value.replace(/\D/g, ""))} />
      <Err>{err}</Err>
    </Modal>
  );
}

function Photos({ id, day, onClose }: { id: string; day: string; onClose: () => void }) {
  const s = useSession();
  const { data, error } = useLoad(() => hr.photos(s.team.id, id, day), [s.team.id, id, day]);
  return (
    <Modal title={`Selfies, ${dmy(day)}`} onClose={onClose} footer={<Btn onClick={onClose}>Close</Btn>}>
      <Err>{error}</Err>
      {data && data.length === 0 && <Empty>No punches this day.</Empty>}
      <div className="photo-grid">{(data ?? []).map((p, i) => <figure key={i}>{p.photo ? <img src={p.photo} alt={`${KIND[p.kind]} at ${p.t}`} /> : <div className="nophoto">No photo</div>}<figcaption>{KIND[p.kind]} {p.t}</figcaption></figure>)}</div>
    </Modal>
  );
}

export default function EmployeeDetail() {
  const { id } = useParams<{ id: string }>();
  const s = useSession();
  const [month, setMonth] = useState(thisMonth()), [login, setLogin] = useState(false), [pinOpen, setPinOpen] = useState(false), [photoDay, setPhotoDay] = useState<string>(), [view, setView] = useState<"list" | "calendar">("calendar"), [err, setErr] = useState<string>();
  const { data: d, error, reload } = useLoad(() => hr.employeeLog(s.team.id, id, month), [s.team.id, id, month]);
  const canLogin = s.can("team", "create");
  const remove = async () => { setErr(undefined); try { await hr.removeLogin(s.team.id, id); await reload(); } catch (e) { setErr(errMsg(e)); } };
  return (
    <>
      <PageHead title={d?.employee.name ?? "Employee"} sub={`Attendance for ${monthName(month)}`}>
        <Link href="/app/employees" className="btn secondary">All employees</Link>
        <MonthPick value={month} onChange={setMonth} />
      </PageHead>
      <Err>{error ?? err}</Err>
      {d && (
        <>
          <Card title="App login" sub="Lets this person punch in, take breaks and punch out from their own phone.">
            {d.employee.loginEmail ? <p style={{ margin: "0 0 12px" }}>Signs in as <b>{d.employee.loginEmail}</b></p> : <p style={{ margin: "0 0 12px" }}>No login yet. Without one, you mark their attendance yourself.</p>}
            {canLogin ? <div style={{ display: "flex", gap: 8, flexWrap: "wrap" }}><Btn kind="secondary" onClick={() => setLogin(true)}>{d.employee.loginEmail ? "Reset password" : "Give a login"}</Btn>{d.employee.loginEmail && <Btn kind="secondary" onClick={() => void remove()}>Remove login</Btn>}</div> : <p className="sub" style={{ margin: 0 }}>Only the owner or a manager can set logins.</p>}
          </Card>
          <Card title="Shop attendance PIN" sub="For the shop attendance link: name, PIN and a selfie. No account needed.">
            <p style={{ margin: "0 0 12px" }}>{d.employee.hasPin ? "A PIN is set." : "No PIN yet, so they cannot use the shop link."}</p>
            {canLogin && <Btn kind="secondary" onClick={() => setPinOpen(true)}>{d.employee.hasPin ? "Change PIN" : "Set PIN"}</Btn>}
          </Card>
          <div className="kpis">
            <Kpi tone="green" label="Days present" value={d.daysPresent} note={monthName(month)} testId="emp-days" />
            <Kpi tone="blue" label="Hours worked" value={hrs(d.workedMin)} note="From punches" />
          </div>
          <div className="hist-tabs" role="group" aria-label="View">
            <Btn kind={view === "calendar" ? "primary" : "secondary"} onClick={() => setView("calendar")}>Calendar</Btn>
            <Btn kind={view === "list" ? "primary" : "secondary"} onClick={() => setView("list")}>List</Btn>
          </div>
          {view === "calendar" ? <Card><AttendanceCalendar month={month} rows={d.rows} onDay={setPhotoDay} /></Card> : d.rows.length === 0 ? <Card><Empty>No attendance for this month yet.</Empty></Card> : (
            <Tbl cards min={560} head={[{ label: "Date" }, { label: "Status" }, { label: "In" }, { label: "Out" }, { label: "Break", right: true }, { label: "Worked", right: true }, { label: "Selfies" }]}>
              {d.rows.map((r) => <tr key={r.date}><td className="b">{dmy(r.date)}</td><td>{MARK[r.mark]}</td><td>{r.inAt ?? "-"}</td><td>{r.outAt ?? "-"}</td><td className="r">{r.inAt ? hrs(r.breakMin) : "-"}</td><td className="r">{r.inAt ? hrs(r.workedMin) : "-"}</td><td>{r.inAt ? <button type="button" className="xt-act" onClick={() => setPhotoDay(r.date)}>View</button> : null}</td></tr>)}
            </Tbl>
          )}
        </>
      )}
      {pinOpen && <PinDialog id={id} onClose={() => setPinOpen(false)} onDone={() => { setPinOpen(false); void reload(); }} />}
      {photoDay && <Photos id={id} day={photoDay} onClose={() => setPhotoDay(undefined)} />}
      {login && <LoginDialog id={id} current={d?.employee.loginEmail ?? null} onClose={() => setLogin(false)} onDone={() => { setLogin(false); void reload(); }} />}
    </>
  );
}
