"use client";
import { toArchive } from "../../../lib/archive-words";
import { useParams } from "next/navigation";
import { useState } from "react";
import { accessForJob, bankLine, roleChoices, roleTitle, type AccountBalance, type DayLog } from "@dhagabook/shared";
import { Attachments } from "../../../components/attachments";
import { Spot } from "../../../components/spot";
import { PunchImg } from "../../../components/punch-photo";
import { payments } from "../../../lib/api";
import { Btn, Card, Empty, Input, Kpi, ListSkel, PageHead, Sel, Tbl } from "../../../components/ds";
import { hr } from "../../../lib/ext-api";
import { sx } from "../../settings/api";
import { useSession } from "../../session";
import { AttendanceCalendar } from "../../_ext/calendar";
import { Err, Modal, MonthPick, dmy, errMsg, hrs, monthName, rs, thisMonth, useLoad } from "../../_ext/ui";

const KIND: Record<string, string> = { in: "Punched in", break_start: "Break started", break_end: "Break ended", out: "Punched out" };
const MARK: Record<string, string> = { P: "Present", L: "Leave", W: "Weekly off", A: "Absent", "": "" };

function LoginDialog({ id, current, access, choices, onClose, onDone }: { id: string; current: string | null; access: string; choices: ReturnType<typeof roleChoices>; onClose: () => void; onDone: () => void }) {
  const s = useSession();
  const [email, setEmail] = useState(current ?? ""), [pw, setPw] = useState(""), [role, setRole] = useState(access), [err, setErr] = useState<string>(), [busy, setBusy] = useState(false);
  const save = async () => { setBusy(true); setErr(undefined); try { await hr.setLogin(s.team.id, id, { email, password: pw, role }); onDone(); } catch (e) { setErr(errMsg(e)); setBusy(false); } };
  return (
    <Modal title={current ? "Reset login" : "Give a login"} onClose={onClose} footer={<><Btn kind="secondary" onClick={onClose}>Cancel</Btn><Btn busy={busy} onClick={() => void save()}>Save login</Btn></>}>
      <p style={{ margin: 0 }}>They sign in with this email and password. Share the password with them yourself.</p>
      <div className="fgrid">
        <Input label="Login email" type="email" value={email} onChange={(e) => setEmail(e.target.value)} />
        <Input label="Password (10 or more characters)" type="text" autoComplete="off" value={pw} onChange={(e) => setPw(e.target.value)} />
        {(!current || s.team.role === "owner") && <Sel label="App access" value={role} hint={choices.find((c) => c.value === role)?.info} onChange={(e) => setRole(e.target.value)}>{choices.map((c) => <option key={c.value} value={c.value}>{c.label}</option>)}</Sel>}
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

function Photos({ id, day, row, onClose }: { id: string; day: string; row?: DayLog; onClose: () => void }) {
  const s = useSession();
  const { data, error } = useLoad(() => hr.photos(s.team.id, id, day), [s.team.id, id, day]);
  return (
    <Modal title={`Selfies and location, ${dmy(day)}`} onClose={onClose} footer={<Btn onClick={onClose}>Close</Btn>}>
      <Err>{error}</Err>
      {row?.inSpot && <p style={{ margin: "0 0 4px" }}>Punched in {row.inAt}: <Spot spot={row.inSpot} /></p>}
      {row?.outSpot && <p style={{ margin: "0 0 4px" }}>Punched out {row.outAt}: <Spot spot={row.outSpot} /></p>}
      {data && data.length === 0 && <Empty>No punches this day.</Empty>}
      <div className="photo-grid">{(data ?? []).map((p, i) => <figure key={i}>{p.photoId ? <PunchImg tid={s.team.id} id={p.photoId} alt={`${KIND[p.kind]} at ${p.t}`} /> : <div className="nophoto">No photo</div>}<figcaption>{KIND[p.kind]} {p.t}</figcaption></figure>)}</div>
    </Modal>
  );
}

function AdvanceCard({ id, outstanding, canEdit }: { id: string; outstanding: number; canEdit: boolean }) {
  const s = useSession();
  const { data, reload } = useLoad(() => hr.advances(s.team.id, id), [s.team.id, id]);
  const [open, setOpen] = useState(false), [accts, setAccts] = useState<AccountBalance[]>([]), [err, setErr] = useState<string>(), [busy, setBusy] = useState(false);
  const [f, setF] = useState({ amount: "", accountId: "", date: new Date().toISOString().slice(0, 10), note: "" });
  const start = () => { setOpen(true); void payments.balances(s.team.id).then((a) => { const ok = a.filter((x) => x.book === "gst" || s.team.ch); setAccts(ok); setF((x) => ({ ...x, accountId: x.accountId || ok[0]?.id || "" })); }, () => undefined); };
  const save = async () => {
    if (!(Number(f.amount) > 0)) return setErr("Enter the amount");
    setBusy(true); setErr(undefined);
    try { await hr.giveAdvance(s.team.id, id, { amount: Number(f.amount), accountId: f.accountId, date: f.date, note: f.note }); setOpen(false); setF({ ...f, amount: "", note: "" }); await reload(); }
    catch (e) { setErr(errMsg(e)); } finally { setBusy(false); }
  };
  return (
    <Card title="Salary advances" sub={`Still to be cut from salary: ${rs(outstanding)}. Payroll cuts it automatically.`} action={canEdit ? <Btn kind="secondary" onClick={start}>Give advance</Btn> : undefined}>
      {!data ? <ListSkel cols={4} rows={3} compact bare /> : data.length === 0 ? <Empty>No advances given yet.</Empty> : (
        <Tbl cards min={420} head={[{ label: "Date" }, { label: "Amount", right: true }, { label: "Note" }, { label: <span className="sr">Actions</span>, w: 80 }]}>
          {data.map((a) => <tr key={a.id}><td className="b">{dmy(a.date)}</td><td className="r">{rs(a.amount)}</td><td>{a.note}</td>
            <td className="r">{canEdit && <Btn kind="secondary" onClick={() => { if (window.confirm(`Undo the ${rs(a.amount)} advance? The money goes back into the account. ${toArchive()}`)) void hr.undoAdvance(s.team.id, a.id).then(() => reload(), (e) => setErr(errMsg(e))); }}>Undo</Btn>}</td></tr>)}
        </Tbl>
      )}
      <Err>{err}</Err>
      {open && (
        <Modal title="Give advance" onClose={() => setOpen(false)} footer={<><Btn kind="secondary" onClick={() => setOpen(false)}>Cancel</Btn><Btn busy={busy} onClick={() => void save()}>Save advance</Btn></>}>
          <div className="fgrid">
            <Input label="Amount" type="number" min={0} step="1" value={f.amount} onChange={(e) => setF({ ...f, amount: e.target.value })} />
            <Input label="Date" type="date" value={f.date} onChange={(e) => setF({ ...f, date: e.target.value })} />
            <Sel label="Paid from" value={f.accountId} onChange={(e) => setF({ ...f, accountId: e.target.value })}>{accts.map((a) => <option key={a.id} value={a.id}>{a.name}</option>)}</Sel>
            <Input label="Note" value={f.note} maxLength={150} onChange={(e) => setF({ ...f, note: e.target.value })} />
          </div>
          <Err>{err}</Err>
        </Modal>
      )}
    </Card>
  );
}

export default function EmployeeDetail() {
  const { id } = useParams<{ id: string }>();
  const s = useSession();
  const [month, setMonth] = useState(thisMonth()), [login, setLogin] = useState(false), [pinOpen, setPinOpen] = useState(false), [photoDay, setPhotoDay] = useState<string>(), [view, setView] = useState<"list" | "calendar">("calendar"), [err, setErr] = useState<string>();
  const { data: d, error, reload } = useLoad(() => hr.employeeLog(s.team.id, id, month), [s.team.id, id, month]);
  const emps = useLoad(() => hr.employees(s.team.id), [s.team.id]);
  const prof = emps.data?.rows.find((r) => r.id === id);
  const own = useLoad(() => sx.roles(s.team.id), [s.team.id]).data ?? [], choices = roleChoices(own);
  const canLogin = s.can("team", "create"), mayReset = prof?.access !== "owner" && (s.team.role === "owner" || !prof?.access || prof.access === "employee");
  const remove = async () => { setErr(undefined); try { await hr.removeLogin(s.team.id, id); await Promise.all([reload(), emps.reload()]); } catch (e) { setErr(errMsg(e)); } };
  return (
    <>
      <PageHead title={d?.employee.name ?? "Employee"} sub={`Attendance for ${monthName(month)}`} more={[{ label: "Edit details", href: `/app/employees/${id}/edit`, keep: true, hidden: !s.can("hr", "edit") }, { label: "All employees", href: "/app/employees" }]}><MonthPick value={month} onChange={setMonth} /></PageHead>
      <Err>{error ?? err}</Err>
      {d && (
        <>
          {prof && <Card title="Profile and salary">
            <div className="sl-rows">
              <div className="tr"><span>Role</span><strong>{prof.role || "–"}</strong></div>
              <div className="tr"><span>Place</span><strong>{prof.place || "–"}</strong></div>
              <div className="tr"><span>Phone</span><strong>{prof.phone || "–"}</strong></div>
              <div className="tr"><span>Joined</span><strong>{prof.joinedOn ? dmy(prof.joinedOn) : "–"}</strong></div>
              <div className="tr"><span>Basic salary (per month)</span><strong>{rs(prof.basic)}</strong></div>
              <div className="tr"><span>Advance to be cut</span><strong>{rs(prof.advance)}</strong></div>
              <div className="tr"><span>Bank account</span><strong>{bankLine(prof) || (s.can("hr", "edit") ? <a href={`/app/employees/${id}/edit`}>Add bank details</a> : "–")}</strong></div>
              {prof.bankAccountName && <div className="tr"><span>Name on the account</span><strong>{prof.bankAccountName}</strong></div>}
              {prof.bankAccountNo && prof.upiId && <div className="tr"><span>UPI ID</span><strong>{prof.upiId}</strong></div>}
              <div className="tr"><span>Daily hours</span><strong>{prof.shiftHours} h, break {prof.breakMin} min</strong></div>
              <div className="tr"><span>Status</span><strong>{prof.active ? "Working" : "Left"}</strong></div>
            </div>
          </Card>}
          <Card title="App login" sub="What this person can open when they sign in. They show under Users too.">
            {d.employee.loginEmail ? <p style={{ margin: "0 0 12px" }}>Signs in as <b>{d.employee.loginEmail}</b>{prof?.access ? <>, with <b>{roleTitle(prof.access, prof.accessName)}</b> access{choices.some((c) => c.value === prof.access) ? `: ${choices.find((c) => c.value === prof.access)!.info}` : ""}</> : null}</p> : <p style={{ margin: "0 0 12px" }}>No login yet. Without one, you mark their attendance yourself.</p>}
            {canLogin && mayReset ? <div style={{ display: "flex", gap: 8, flexWrap: "wrap" }}><Btn kind="secondary" onClick={() => setLogin(true)}>{d.employee.loginEmail ? "Reset password" : "Give a login"}</Btn>{d.employee.loginEmail && <Btn kind="secondary" onClick={() => void remove()}>Remove login</Btn>}</div> : <p className="sub" style={{ margin: 0 }}>{canLogin ? "Only the owner can change this login." : "Only the owner or a manager can set logins."}</p>}
          </Card>
          <Card title="Shop attendance PIN" sub="For the shop attendance link: name, PIN and a selfie. No account needed.">
            <p style={{ margin: "0 0 12px" }}>{d.employee.hasPin ? "A PIN is set." : "No PIN yet, so they cannot use the shop link."}</p>
            {canLogin && <Btn kind="secondary" onClick={() => setPinOpen(true)}>{d.employee.hasPin ? "Change PIN" : "Set PIN"}</Btn>}
          </Card>
          <AdvanceCard id={id} outstanding={d.employee.advance} canEdit={s.can("hr", "edit")} />
          <Attachments tid={s.team.id} kind="employee" entityId={id} canEdit={s.can("hr", "edit")} title="Documents and notes" />
          <div className="kpis">
            <Kpi tone="green" label="Days present" value={d.daysPresent} note={monthName(month)} testId="emp-days" />
            <Kpi tone="blue" label="Hours worked" value={hrs(d.workedMin)} note="From punches" />
          </div>
          <div className="hist-tabs" role="group" aria-label="View">
            <Btn kind={view === "calendar" ? "primary" : "secondary"} onClick={() => setView("calendar")}>Calendar</Btn>
            <Btn kind={view === "list" ? "primary" : "secondary"} onClick={() => setView("list")}>List</Btn>
          </div>
          {view === "calendar" ? <Card><AttendanceCalendar month={month} rows={d.rows} onDay={setPhotoDay} /></Card> : d.rows.length === 0 ? <Card><Empty>No attendance for this month yet.</Empty></Card> : (
            <Tbl cards min={560} head={[{ label: "Date" }, { label: "Status" }, { label: "In" }, { label: "Out" }, { label: "Break", right: true }, { label: "Worked", right: true }, { label: "Where" }, { label: "Selfies" }]}>
              {d.rows.map((r) => <tr key={r.date}><td className="b">{dmy(r.date)}</td><td>{MARK[r.mark]}</td><td>{r.inAt ?? "–"}</td><td>{r.outAt ?? "–"}</td><td className="r">{r.inAt ? hrs(r.breakMin) : "–"}</td><td className="r">{r.inAt ? hrs(r.workedMin) : "–"}</td><td><Spot spot={r.inSpot} /></td><td>{r.inAt ? <button type="button" className="xt-act" onClick={() => setPhotoDay(r.date)}>View</button> : null}</td></tr>)}
            </Tbl>
          )}
        </>
      )}
      {pinOpen && <PinDialog id={id} onClose={() => setPinOpen(false)} onDone={() => { setPinOpen(false); void reload(); }} />}
      {photoDay && <Photos id={id} day={photoDay} row={d?.rows.find((r) => r.date === photoDay)} onClose={() => setPhotoDay(undefined)} />}
      {login && <LoginDialog id={id} current={d?.employee.loginEmail ?? null} access={prof?.access && prof.access !== "owner" ? prof.access : accessForJob(prof?.role ?? "", own) || "employee"} choices={choices} onClose={() => setLogin(false)} onDone={() => { setLogin(false); void reload(); void emps.reload(); }} />}
    </>
  );
}
