"use client";
import { useState } from "react";
import { accessForJob, bankOf, checkBank, distanceText, employeeLogin, roleChoices, roleTitle, type EmployeeRow } from "@dhagabook/shared";
import { Btn, Card, Input, LinkBtn, PageHead, Sel } from "../../components/ds";
import { teams } from "../../lib/api";
import { hr, production } from "../../lib/ext-api";
import { useReturn } from "../../lib/use-return";
import { sx } from "../settings/api";
import { useSession } from "../session";
import { Err, errMsg, rs, useLoad } from "../_ext/ui";

/** Add or change an employee, as a page like a new quotation or purchase order: details on the left, what it means on the right. */
export function EmployeeForm({ row }: { row?: EmployeeRow }) {
  const s = useSession(), goBack = useReturn();
  const [f, setF] = useState({ name: row?.name ?? "", role: row?.role ?? "", place: row?.place ?? "", phone: row?.phone ?? "", joinedOn: row?.joinedOn ?? "", basic: String(row?.basic ?? ""), advance: String(row?.advance ?? 0), weeklyOff: row?.weeklyOff == null ? "" : String(row.weeklyOff), shiftHours: String(row?.shiftHours || ""), breakMin: String(row?.breakMin || ""), workCenterId: row?.workCenterId ?? "", punchFrom: row?.punchAnywhere ? "any" : row?.workPlaceId ?? "", ...bankOf(row) });
  // App access follows the job title (Manager, Salesman…) until it is chosen by hand. It is always shown, so nobody gets rights unseen.
  const had = row?.access ?? null, [access, setAccess] = useState<string>(had && had !== "owner" ? had : ""), [picked, setPicked] = useState(!!had), [email, setEmail] = useState(""), [pw, setPw] = useState("");
  const own = useLoad(() => sx.roles(s.team.id), [s.team.id]).data ?? [], choices = roleChoices(own);
  const isOwner = s.team.role === "owner", canLogin = s.can("team", "create");
  const centers = useLoad(() => production.workCenters(s.team.id), [s.team.id]);
  const places = useLoad(() => hr.places(s.team.id), [s.team.id]);
  const [pin, setPin] = useState(""), [err, setErr] = useState<string>(), [busy, setBusy] = useState(false);
  const back = () => goBack(row ? `/app/employees/${row.id}` : "/app/employees");
  const save = async () => {
    if (!f.name.trim()) return setErr("Enter the name.");
    if (!row && pin && !/^\d{4,6}$/.test(pin)) return setErr("The PIN is 4 to 6 digits.");
    const login = canLogin && !had ? employeeLogin(access, email, pw) : {};
    if ("error" in login) return setErr(login.error);
    const pay = checkBank(f);
    if ("error" in pay) return setErr(pay.error);
    setBusy(true); setErr(undefined);
    const b = { ...pay.bank, name: f.name.trim(), role: f.role, place: f.place, phone: f.phone, joinedOn: f.joinedOn || null, weeklyOff: f.weeklyOff === "" ? null : Number(f.weeklyOff), basic: Number(f.basic) || 0, advance: Number(f.advance) || 0, shiftHours: Number(f.shiftHours) || 0, breakMin: Math.floor(Number(f.breakMin)) || 0, workCenterId: f.workCenterId || null, punchAnywhere: f.punchFrom === "any", workPlaceId: f.punchFrom && f.punchFrom !== "any" ? f.punchFrom : null };
    try {
      if (row) {
        await hr.setEmployee(s.team.id, row.id, b);
        if (login.login) await hr.setLogin(s.team.id, row.id, login.login);
        else if (isOwner && had && had !== "owner" && access && access !== had && row.userId) await teams.updateMember(s.team.id, row.userId, { role: access });
      }
      else { const made = await hr.addEmployee(s.team.id, { ...b, login: login.login }) as { id?: string } | undefined; if (pin && made?.id) await hr.setPin(s.team.id, made.id, pin); }
      back();
    } catch (e) { setErr(errMsg(e)); setBusy(false); }
  };
  const set = (k: keyof typeof f) => (e: { target: { value: string } }) => setF({ ...f, [k]: e.target.value });
  return (
    <form onSubmit={(e) => { e.preventDefault(); if (!busy) void save(); }}>
      <PageHead title={row ? `Edit ${row.name}` : "Add employee"} crumbs={[{ label: "Employees", href: "/app/employees" }, { label: row ? "Edit" : "New" }]}>
        <Btn type="submit" busy={busy} disabled={!f.name.trim()}>Save</Btn>
      </PageHead>
      <Err>{err}</Err>
      <div className="sl-form">
        <div className="col">
          <Card title="About the person">
            <div className="fgrid c3">
              <Input label="Name" autoFocus={!row} value={f.name} maxLength={120} onChange={set("name")} />
              <Input label="Role" value={f.role} maxLength={60} placeholder="Manager, Salesman, Tailor" list="job-titles" onChange={(e) => { setF({ ...f, role: e.target.value }); if (!picked && canLogin) setAccess(accessForJob(e.target.value, own)); }} />
              <datalist id="job-titles">{choices.filter((c) => c.value !== "employee").map((c) => <option key={c.value} value={c.label} />)}</datalist>
              <Input label="Phone" type="tel" value={f.phone} maxLength={20} onChange={set("phone")} />
              <Input label="Place" value={f.place} maxLength={80} placeholder="Shop, Surat godown" onChange={set("place")} />
              <Input label="Joined" type="date" value={f.joinedOn} onChange={set("joinedOn")} />
            </div>
          </Card>
          {canLogin && had !== "owner" && <Card title="App access" sub="What this person can open when they sign in. They show under Users too." action={canLogin ? <LinkBtn kind="secondary" className="sm" href="/app/settings/roles">Make your own role</LinkBtn> : undefined}>
            <div className="fgrid c3">
              {had && !isOwner ? <p className="sub" style={{ margin: 0 }}>{roleTitle(had, row?.accessName)}. Only the owner can change it.</p> : <Sel label="App access" value={access} hint={access ? choices.find((c) => c.value === access)?.info : "They cannot sign in. You mark their attendance."} onChange={(e) => { setPicked(true); setAccess(e.target.value); }}>{!had && <option value="">No app access</option>}{had && !choices.some((c) => c.value === had) && <option value={had}>{roleTitle(had, row?.accessName)}</option>}{choices.map((c) => <option key={c.value} value={c.value}>{c.label}</option>)}</Sel>}
              {!had && access && <Input label="Login email" type="email" autoComplete="off" value={email} onChange={(e) => setEmail(e.target.value)} />}
              {!had && access && <Input label="Password (10 or more characters)" type="text" autoComplete="off" value={pw} hint="Share it with them yourself" onChange={(e) => setPw(e.target.value)} />}
            </div>
          </Card>}
          <Card title="Salary">
            <div className="fgrid c3">
              <Input label="Salary per month" type="number" min={0} step="1" hint={f.basic ? rs(Number(f.basic)) : undefined} value={f.basic} onChange={set("basic")} />
              <Input label="Advance to cut" type="number" min={0} step="1" value={f.advance} onChange={set("advance")} />
            </div>
          </Card>
          <Card title="Bank account for salary" sub="Optional. It shows when you pay the salary from a bank, and on the salary slip.">
            <div className="fgrid c3">
              <Input label="Bank name" value={f.bankName} maxLength={80} placeholder="State Bank of India" autoComplete="off" onChange={set("bankName")} />
              <Input label="Account number" inputMode="numeric" value={f.bankAccountNo} maxLength={34} autoComplete="off" onChange={set("bankAccountNo")} />
              <Input label="IFSC" value={f.bankIfsc} maxLength={11} placeholder="SBIN0001234" autoComplete="off" onChange={(e) => setF({ ...f, bankIfsc: e.target.value.toUpperCase() })} />
              <Input label="Name on the account" value={f.bankAccountName} maxLength={120} placeholder="If different" autoComplete="off" onChange={set("bankAccountName")} />
              <Input label="UPI ID" value={f.upiId} maxLength={80} placeholder="name@bank" autoComplete="off" onChange={set("upiId")} />
            </div>
          </Card>
          <Card title="Shop floor">
            <div className="fgrid c3">
              <Sel label="Works in (section)" value={f.workCenterId} onChange={set("workCenterId")} hint="Cutting, Dyeing… They see only the work of this section when they log in"><option value="">Not in a section</option>{(centers.data ?? []).filter((c) => !c.archived || c.id === f.workCenterId).map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}</Sel>
            </div>
          </Card>
          <Card title="Attendance">
            <div className="fgrid c3">
              <Input label="Daily hours" type="number" min={0} max={24} step="0.5" placeholder="9" hint="Shift length, for example 9. Leave empty if not fixed." value={f.shiftHours} onChange={set("shiftHours")} />
              <Input label="Fixed break (minutes)" type="number" min={0} max={480} step="5" placeholder="60" hint="Taken off automatically. They only punch in and out." value={f.breakMin} onChange={set("breakMin")} />
              <Sel label="Weekly off" value={f.weeklyOff} onChange={set("weeklyOff")} hint="A paid day off every week, unless you mark that day"><option value="">None</option>{["Sunday", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday"].map((d, i) => <option key={d} value={i}>{d}</option>)}</Sel>
              <Sel label="Punch in from" value={f.punchFrom} onChange={set("punchFrom")} hint={places.data?.length ? "Only from there; their role decides unless you choose here" : "Add your shop under Settings, Work locations"}><option value="">Same as their role</option><option value="any">Anywhere</option>{(places.data ?? []).map((p) => <option key={p.id} value={p.id}>{`${p.name} (${distanceText(p.radiusM)})`}</option>)}</Sel>
              {!row && <Input label="PIN for punching in (4 to 6 digits)" inputMode="numeric" maxLength={6} value={pin} onChange={(e) => setPin(e.target.value.replace(/\D/g, ""))} hint="Staff need a PIN to punch in from the shop link" />}
            </div>
          </Card>
        </div>
        <div className="sl-side">
          <Card title="At a glance">
            <div className="sl-rows">
              <div className="tr"><span>Salary per month</span><strong>{rs(Number(f.basic) || 0)}</strong></div>
              <div className="tr"><span>Advance to cut</span><strong>{rs(Number(f.advance) || 0)}</strong></div>
              <div className="tr"><span>Daily hours</span><strong>{f.shiftHours || "Not fixed"}</strong></div>
              <div className="tr"><span>Break</span><strong>{Number(f.breakMin) > 0 ? `${f.breakMin} min` : "None"}</strong></div>
            </div>
          </Card>
          <Card title="What happens next"><div className="sl-rows"><span>The person shows in Attendance and Payroll.</span><span>With app access they also show under Settings, Users, and see only what their role allows.</span><span>A PIN lets them punch in from the shop link.</span></div></Card>
        </div>
      </div>
      <div className="ph-a" style={{ justifyContent: "flex-end", marginTop: 20 }}>
        <Btn kind="secondary" onClick={back}>Cancel</Btn>
        <Btn type="submit" busy={busy} disabled={!f.name.trim()}>Save</Btn>
      </div>
    </form>
  );
}
