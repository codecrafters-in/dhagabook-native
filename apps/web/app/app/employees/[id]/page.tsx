"use client";
import Link from "next/link";
import { useParams } from "next/navigation";
import { useState } from "react";
import { Btn, Card, Empty, Input, Kpi, PageHead, Tbl } from "../../../components/ds";
import { hr } from "../../../lib/ext-api";
import { useSession } from "../../session";
import { Err, Modal, MonthPick, dmy, errMsg, hrs, monthName, thisMonth, useLoad } from "../../_ext/ui";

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

export default function EmployeeDetail() {
  const { id } = useParams<{ id: string }>();
  const s = useSession();
  const [month, setMonth] = useState(thisMonth()), [login, setLogin] = useState(false), [err, setErr] = useState<string>();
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
          <div className="kpis">
            <Kpi tone="green" label="Days present" value={d.daysPresent} note={monthName(month)} testId="emp-days" />
            <Kpi tone="blue" label="Hours worked" value={hrs(d.workedMin)} note="From punches" />
          </div>
          {d.rows.length === 0 ? <Card><Empty>No attendance for this month yet.</Empty></Card> : (
            <Tbl cards min={560} head={[{ label: "Date" }, { label: "Status" }, { label: "In" }, { label: "Out" }, { label: "Break", right: true }, { label: "Worked", right: true }]}>
              {d.rows.map((r) => <tr key={r.date}><td className="b">{dmy(r.date)}</td><td>{MARK[r.mark]}</td><td>{r.inAt ?? "-"}</td><td>{r.outAt ?? "-"}</td><td className="r">{r.inAt ? hrs(r.breakMin) : "-"}</td><td className="r">{r.inAt ? hrs(r.workedMin) : "-"}</td></tr>)}
            </Tbl>
          )}
        </>
      )}
      {login && <LoginDialog id={id} current={d?.employee.loginEmail ?? null} onClose={() => setLogin(false)} onDone={() => { setLogin(false); void reload(); }} />}
    </>
  );
}
