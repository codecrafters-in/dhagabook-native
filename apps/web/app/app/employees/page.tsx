"use client";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useMemo, useState } from "react";
import type { EmployeeRow } from "@dhagabook/shared";
import { Avatar, Btn, Card, Chip, Empty, Input, Kpi, ListToolbar, PageHead, exportItems, Sel, Tbl, ListSkel } from "../../components/ds";
import { hr, production } from "../../lib/ext-api";
import { useSession } from "../session";
import { todayIso } from "../../lib/dates";
import { CheckAll, CheckRow, ConfirmDelete, Err, FSel, Modal, RowMenu, errMsg, exportRows, monthName, rs, useLoad, useSelection } from "../_ext/ui";

const TODAY = { present: ["green", "Present"], leave: ["yellow", "On leave"], absent: ["red", "Absent"], off: ["grey", "Weekly off"], unmarked: ["grey", "Not marked"] } as const;
const joined = (iso: string | null) => (iso ? monthName(iso.slice(0, 7)).replace(/^(\w{3})\w*/, "$1") : "");

export default function Employees() {
  const s = useSession(), router = useRouter();
  const { data, error, reload } = useLoad(() => hr.employees(s.team.id), [s.team.id]);
  const [q, setQ] = useState(""), [role, setRole] = useState(""), [place, setPlace] = useState("");
  const { sel, toggle, all, clear } = useSelection();
  const picked = (data?.rows ?? []).filter((r) => sel.has(r.id));
  const [edit, setEdit] = useState<EmployeeRow | "new" | null>(null), [del, setDel] = useState<EmployeeRow | null>(null), [leaving, setLeaving] = useState<EmployeeRow[] | null>(null);
  const rows = data?.rows ?? [];
  // The employee page links here with ?edit=<id> to open the edit form.
  useEffect(() => { const e = new URLSearchParams(window.location.search).get("edit"); const r = e ? data?.rows.find((x) => x.id === e) : undefined; if (r && s.can("hr", "edit")) { setEdit(r); window.history.replaceState(null, "", "/app/employees"); } }, [data]);
  const shown = useMemo(() => rows.filter((r) => (!role || r.role === role) && (!place || r.place === place) && (!q || `${r.name} ${r.phone}`.toLowerCase().includes(q.toLowerCase()))), [rows, role, place, q]);
  const uniq = (k: "role" | "place") => [...new Set(rows.map((r) => r[k]).filter(Boolean))].sort();
  return (
    <>
      <PageHead title="Employees" sub="People who work with you" primary={{ label: "Add employee", onClick: () => setEdit("new"), hidden: !s.can("hr", "create") }}
        more={exportItems(() => exportRows("employees.csv", ["Name", "Role", "Place", "Phone", "Joined", "Basic"], shown.map((r) => [r.name, r.role, r.place, r.phone, r.joinedOn ?? "", r.basic])))} />
      <Err>{error}</Err>
      <div className="kpis">
        <Kpi tone="green" label="Employees" value={data?.total ?? 0} note={`${data?.presentToday ?? 0} present today`} testId="emp-total" />
        <Kpi tone="yellow" label="On leave" value={data?.onLeaveToday ?? 0} note="Today" />
      </div>
      <ListToolbar actions={sel.size > 0 ? picked.length === 0 ? undefined : (
          <>
            <b className="ltb-n">{picked.length} selected</b>
            {s.can("hr", "edit") && picked.length === 1 && <Btn kind="secondary" onClick={() => setEdit(picked[0]!)}>Edit</Btn>}
            {s.can("hr", "edit") && picked.some((r) => r.active) && <Btn kind="secondary" onClick={() => setLeaving(picked.filter((r) => r.active))}>Mark as left</Btn>}
            {s.can("hr", "edit") && picked.some((r) => !r.active) && <Btn kind="secondary" onClick={() => void Promise.all(picked.filter((r) => !r.active).map((r) => hr.setEmployee(s.team.id, r.id, { active: true, leftOn: null, leftReason: "" }))).then(() => { clear(); void reload(); })}>Mark as working</Btn>}
            <Btn kind="secondary" onClick={() => exportRows("employees.csv", ["Name", "Role", "Place", "Phone", "Joined", "Basic"], picked.map((r) => [r.name, r.role, r.place, r.phone, r.joinedOn ?? "", r.basic]))}>Download</Btn>
            {s.can("hr", "delete") && picked.length === 1 && <Btn kind="danger" onClick={() => setDel(picked[0]!)}>Delete</Btn>}
            <Btn kind="secondary" onClick={clear}>Clear</Btn>
          </>
        ) : undefined} search={{ value: q, onChange: setQ, placeholder: "Search name or phone" }} active={(role ? 1 : 0) + (place ? 1 : 0)} onClear={() => { setRole(""); setPlace(""); }}
        filters={<>
          <FSel label="Role" value={role} onChange={setRole} options={[{ v: "", label: "All roles" }, ...uniq("role").map((p) => ({ v: p, label: p }))]} />
          <FSel label="Place" value={place} onChange={setPlace} options={[{ v: "", label: "All godowns" }, ...uniq("place").map((p) => ({ v: p, label: p }))]} />
        </>} />
      {!data && !error ? <ListSkel cols={[4,22,14,14,14,12,10]} /> : shown.length === 0 ? <Card><Empty>No employees yet. Add the people who work with you.</Empty></Card> : (
        <Tbl cards min={820} head={[{ label: <CheckAll ids={shown.map((r) => r.id)} sel={sel} all={all} />, w: 44 }, { label: "Name" }, { label: "Role" }, { label: "Place" }, { label: "Phone" }, { label: "Joined" }, { label: "Today" }, { label: <span className="sr">Actions</span>, w: 56 }]}>
          {shown.map((r) => (
            <tr key={r.id} className={sel.has(r.id) ? "sel" : undefined}>
              <td><CheckRow id={r.id} sel={sel} toggle={toggle} /></td>
              <td className="b"><span className="cellp"><Avatar name={r.name} /><Link href={`/app/employees/${r.id}`} className="lnk">{r.name}</Link>{r.loginEmail && <Chip tone="blue">App login</Chip>}{!r.active && <Chip tone="grey">Left{r.leftOn ? ` ${r.leftOn.split("-").reverse().join("/")}` : ""}</Chip>}</span></td>
              <td>{r.role}</td><td>{r.place}</td><td>{r.phone}</td><td>{joined(r.joinedOn)}</td>
              <td>{r.active ? <Chip tone={TODAY[r.today][0]}>{TODAY[r.today][1]}</Chip> : null}</td>
              <td className="r">{(s.can("hr", "edit") || s.can("hr", "delete")) && <RowMenu items={[{ label: "View details", onClick: () => router.push(`/app/employees/${r.id}`) }, ...(s.can("hr", "edit") ? [{ label: "Edit", onClick: () => setEdit(r) }, { label: r.active ? "Mark as left" : "Mark as working", onClick: () => (r.active ? setLeaving([r]) : void hr.setEmployee(s.team.id, r.id, { active: true, leftOn: null, leftReason: "" }).then(reload)) }] : []), ...(s.can("hr", "delete") ? [{ label: "Delete", danger: true, onClick: () => setDel(r) }] : [])]} />}</td>
            </tr>
          ))}
        </Tbl>
      )}
      {del && <ConfirmDelete title={`Delete ${del.name}?`} text="Their attendance and leave are removed too. If salary was ever paid to them they stay in your books: use Mark as left instead." onClose={() => setDel(null)} onConfirm={async () => { await hr.deleteEmployee(s.team.id, del.id); setDel(null); clear(); await reload(); }} />}
      {leaving && <LeftDialog rows={leaving} onClose={() => setLeaving(null)} onDone={() => { setLeaving(null); clear(); void reload(); }} />}
      {edit && <EmpForm row={edit === "new" ? undefined : edit} onClose={() => setEdit(null)} onSaved={() => { setEdit(null); void reload(); }} />}
    </>
  );
}

function EmpForm({ row, onClose, onSaved }: { row?: EmployeeRow; onClose: () => void; onSaved: () => void }) {
  const s = useSession();
  const [f, setF] = useState({ name: row?.name ?? "", role: row?.role ?? "", place: row?.place ?? "", phone: row?.phone ?? "", joinedOn: row?.joinedOn ?? "", basic: String(row?.basic ?? ""), advance: String(row?.advance ?? 0), weeklyOff: row?.weeklyOff == null ? "" : String(row.weeklyOff), shiftHours: String(row?.shiftHours || ""), breakMin: String(row?.breakMin || ""), workCenterId: row?.workCenterId ?? "" });
  const centers = useLoad(() => production.workCenters(s.team.id), [s.team.id]);
  const [pin, setPin] = useState(""), [err, setErr] = useState<string>(), [busy, setBusy] = useState(false);
  const save = async () => {
    if (!row && pin && !/^\d{4,6}$/.test(pin)) { setErr("The PIN is 4 to 6 digits."); return; }
    setBusy(true); setErr(undefined);
    const b = { name: f.name, role: f.role, place: f.place, phone: f.phone, joinedOn: f.joinedOn || null, weeklyOff: f.weeklyOff === "" ? null : Number(f.weeklyOff), basic: Number(f.basic) || 0, advance: Number(f.advance) || 0, shiftHours: Number(f.shiftHours) || 0, breakMin: Math.floor(Number(f.breakMin)) || 0, workCenterId: f.workCenterId || null };
    try { if (row) await hr.setEmployee(s.team.id, row.id, b); else { const made = await hr.addEmployee(s.team.id, b) as { id?: string } | undefined; if (pin && made?.id) await hr.setPin(s.team.id, made.id, pin); } onSaved(); } catch (e) { setErr(errMsg(e)); } finally { setBusy(false); }
  };
  return (
    <Modal title={row ? `Edit ${row.name}` : "Add employee"} onClose={onClose} footer={<><Btn kind="secondary" onClick={onClose}>Cancel</Btn><Btn busy={busy} onClick={() => void save()}>Save</Btn></>}>
      <div className="fgrid">
        <Input label="Name" value={f.name} maxLength={120} onChange={(e) => setF({ ...f, name: e.target.value })} />
        <Input label="Role" value={f.role} maxLength={60} placeholder="Salesman" onChange={(e) => setF({ ...f, role: e.target.value })} />
        <Input label="Place" value={f.place} maxLength={80} placeholder="Shop, Surat godown" onChange={(e) => setF({ ...f, place: e.target.value })} />
        <Input label="Phone" type="tel" value={f.phone} maxLength={20} onChange={(e) => setF({ ...f, phone: e.target.value })} />
        {!row && <Input label="PIN for punching in (4 to 6 digits)" inputMode="numeric" maxLength={6} value={pin} onChange={(e) => setPin(e.target.value.replace(/\D/g, ""))} hint="Staff need a PIN to punch in from the shop link" />}
        <Input label="Joined" type="date" value={f.joinedOn} onChange={(e) => setF({ ...f, joinedOn: e.target.value })} />
        <Input label="Salary per month" type="number" min={0} step="1" hint={f.basic ? rs(Number(f.basic)) : undefined} value={f.basic} onChange={(e) => setF({ ...f, basic: e.target.value })} />
        <Sel label="Works in (shop floor)" value={f.workCenterId} onChange={(e) => setF({ ...f, workCenterId: e.target.value })} hint="They see only the work of this section when they log in"><option value="">Not in a section</option>{(centers.data ?? []).filter((c) => !c.archived || c.id === f.workCenterId).map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}</Sel>
        <Sel label="Weekly off" value={f.weeklyOff} onChange={(e) => setF({ ...f, weeklyOff: e.target.value })} hint="A paid day off every week, unless you mark that day"><option value="">None</option>{["Sunday", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday"].map((d, i) => <option key={d} value={i}>{d}</option>)}</Sel>
        <Input label="Advance to cut" type="number" min={0} step="1" value={f.advance} onChange={(e) => setF({ ...f, advance: e.target.value })} />
        <Input label="Daily hours" type="number" min={0} max={24} step="0.5" placeholder="9" hint="Shift length, for example 9. Leave empty if not fixed." value={f.shiftHours} onChange={(e) => setF({ ...f, shiftHours: e.target.value })} />
        <Input label="Fixed break (minutes)" type="number" min={0} max={480} step="5" placeholder="60" hint="Taken off automatically. They only punch in and out." value={f.breakMin} onChange={(e) => setF({ ...f, breakMin: e.target.value })} />
      </div>
      <Err>{err}</Err>
    </Modal>
  );
}

/** Someone resigns: keep the last working day and the reason. They are still paid for the days they worked, with the month's salary at the end of the month. */
function LeftDialog({ rows, onClose, onDone }: { rows: EmployeeRow[]; onClose: () => void; onDone: () => void }) {
  const s = useSession(), [on, setOn] = useState(todayIso()), [why, setWhy] = useState(""), [err, setErr] = useState<string>(), [busy, setBusy] = useState(false);
  const go = async () => { setBusy(true); setErr(undefined); try { for (const r of rows) await hr.setEmployee(s.team.id, r.id, { active: false, leftOn: on, leftReason: why.trim() }); onDone(); } catch (e) { setErr(errMsg(e)); setBusy(false); } };
  return (
    <Modal title={rows.length === 1 ? `${rows[0]!.name} is leaving` : `${rows.length} people are leaving`} onClose={onClose} footer={<><Btn kind="secondary" onClick={onClose}>Cancel</Btn><Btn busy={busy} disabled={!on} onClick={() => void go()}>Mark as left</Btn></>}>
      <Input label="Last working day" type="date" value={on} onChange={(e) => setOn(e.target.value)} />
      <Input label="Reason (optional)" value={why} maxLength={200} onChange={(e) => setWhy(e.target.value)} />
      <p className="sub" style={{ margin: 0 }}>They stay in Payroll for this month. Salary is counted up to the last working day and is paid when the month ends, together with everyone else.</p>
      <Err>{err}</Err>
    </Modal>
  );
}
