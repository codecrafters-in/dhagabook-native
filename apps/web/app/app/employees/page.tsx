"use client";
import { ArchiveRows, useArchive } from "../../components/archive-list";
import { toArchive } from "../../lib/archive-words";
import { useRouter } from "next/navigation";
import { useEffect, useMemo, useState } from "react";
import type { EmployeeRow } from "@dhagabook/shared";
import { Avatar, Btn, Card, Chip, Empty, Input, Kpi, ListToolbar, PageHead, exportItems, Tbl, ListSkel } from "../../components/ds";
import { hr } from "../../lib/ext-api";
import { useSession } from "../session";
import { todayIso } from "../../lib/dates";
import { CheckAll, CheckRow, ConfirmDelete, Err, FSel, Modal, RowMenu, OpenName, openOnClick, errMsg, exportRows, monthName, useLoad, useSelection } from "../_ext/ui";

const TODAY = { present: ["green", "Present"], leave: ["yellow", "On leave"], absent: ["red", "Absent"], off: ["grey", "Weekly off"], unmarked: ["grey", "Not marked"] } as const;
const joined = (iso: string | null) => (iso ? monthName(iso.slice(0, 7)).replace(/^(\w{3})\w*/, "$1") : "");

export default function Employees() {
  const s = useSession(), router = useRouter();
  const { data, error, reload } = useLoad(() => hr.employees(s.team.id), [s.team.id]);
  const [q, setQ] = useState(""), [role, setRole] = useState(""), [place, setPlace] = useState("");
  const { sel, toggle, all, clear } = useSelection();
  const picked = (data?.rows ?? []).filter((r) => sel.has(r.id));
  const [del, setDel] = useState<EmployeeRow | null>(null), [leaving, setLeaving] = useState<EmployeeRow[] | null>(null);
  const rows = data?.rows ?? [];
  // Old links with ?edit=<id> go to the edit page.
  useEffect(() => { const e = new URLSearchParams(window.location.search).get("edit"); if (e) router.replace(`/app/employees/${e}/edit`); }, [router]);
  const shown = useMemo(() => rows.filter((r) => (!role || r.role === role) && (!place || r.place === place) && (!q || `${r.name} ${r.phone}`.toLowerCase().includes(q.toLowerCase()))), [rows, role, place, q]);
  const uniq = (k: "role" | "place") => [...new Set(rows.map((r) => r[k]).filter(Boolean))].sort();
  const arc = useArchive("employee", reload);
  return (
    <>
      <PageHead title="Employees" sub="People who work with you" primary={{ label: "Add employee", onClick: () => router.push("/app/employees/new"), hidden: !s.can("hr", "create") }}
        more={exportItems(() => exportRows("employees.csv", ["Name", "Role", "Place", "Phone", "Joined", "Basic"], shown.map((r) => [r.name, r.role, r.place, r.phone, r.joinedOn ?? "", r.basic])))} />
      <Err>{error}</Err>
      <div className="kpis">
        <Kpi tone="green" label="Employees" value={data?.total ?? 0} note={`${data?.presentToday ?? 0} present today`} testId="emp-total" />
        <Kpi tone="yellow" label="On leave" value={data?.onLeaveToday ?? 0} note="Today" />
      </div>
      <ListToolbar archive={arc} actions={sel.size > 0 ? picked.length === 0 ? undefined : (
          <>
            <b className="ltb-n">{picked.length} selected</b>
            {s.can("hr", "edit") && picked.length === 1 && <Btn kind="secondary" onClick={() => router.push(`/app/employees/${picked[0]!.id}/edit`)}>Edit</Btn>}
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
      {arc.on ? <ArchiveRows a={arc} q={q} /> : <>
      {!data && !error ? <ListSkel cols={[4,22,14,14,14,12,10]} /> : shown.length === 0 ? <Card><Empty icon="staff" add={{ label: "Add an employee", onClick: () => router.push("/app/employees/new"), hidden: rows.length > 0 || !s.can("hr", "create") }}>{rows.length ? "Nobody matches these filters." : "No employees yet. Add the people who work with you."}</Empty></Card> : (
        <Tbl cards compact={{ t: "Name", a: "Today", s: "Role", d: "Phone" }} min={820} head={[{ label: <CheckAll ids={shown.map((r) => r.id)} sel={sel} all={all} />, w: 44 }, { label: "Name" }, { label: "Role" }, { label: "Place" }, { label: "Phone" }, { label: "Joined" }, { label: "Today" }, { label: <span className="sr">Actions</span>, w: 56 }]}>
          {shown.map((r) => (
            <tr key={r.id} className={`clk${sel.has(r.id) ? " sel" : ""}`} onClick={openOnClick(() => router.push(`/app/employees/${r.id}`))}>
              <td><CheckRow id={r.id} sel={sel} toggle={toggle} /></td>
              <td className="b"><span className="cellp"><Avatar name={r.name} /><OpenName open={() => router.push(`/app/employees/${r.id}`)}>{r.name}</OpenName>{r.loginEmail && <Chip tone="blue">App login</Chip>}{!r.active && <Chip tone="grey">Left{r.leftOn ? ` ${r.leftOn.split("-").reverse().join("/")}` : ""}</Chip>}</span></td>
              <td>{r.role}</td><td>{r.place}</td><td>{r.phone}</td><td>{joined(r.joinedOn)}</td>
              <td>{r.active ? <Chip tone={TODAY[r.today][0]}>{TODAY[r.today][1]}</Chip> : null}</td>
              <td className="r">{(s.can("hr", "edit") || s.can("hr", "delete")) && <RowMenu items={[{ label: "View details", onClick: () => router.push(`/app/employees/${r.id}`) }, ...(s.can("hr", "edit") ? [{ label: "Edit", onClick: () => router.push(`/app/employees/${r.id}/edit`) }, { label: r.active ? "Mark as left" : "Mark as working", onClick: () => (r.active ? setLeaving([r]) : void hr.setEmployee(s.team.id, r.id, { active: true, leftOn: null, leftReason: "" }).then(reload)) }] : []), ...(s.can("hr", "delete") ? [{ label: "Delete", danger: true, onClick: () => setDel(r) }] : [])]} />}</td>
            </tr>
          ))}
        </Tbl>
      )}
      </>}
      {del && <ConfirmDelete title={`Delete ${del.name}?`} text={toArchive("Their attendance and leave go with them. If salary was ever paid to them, use Mark as left instead.")} onClose={() => setDel(null)} onConfirm={async () => { await hr.deleteEmployee(s.team.id, del.id); setDel(null); clear(); await reload(); }} />}
      {leaving && <LeftDialog rows={leaving} onClose={() => setLeaving(null)} onDone={() => { setLeaving(null); clear(); void reload(); }} />}
    </>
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
