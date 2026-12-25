"use client";
import { useMemo, useState } from "react";
import { LEAVE_TYPES, type LeaveRow } from "@dhagabook/shared";
import { Btn, Card, Empty, Input, PageHead, Sel, TabsBar, Tbl, ListSkel, ListToolbar } from "../../components/ds";
import { hr } from "../../lib/ext-api";
import { useSession } from "../session";
import { CheckAll, CheckRow, Err, ExportPrint, FSel, Modal, RowMenu, dm, errMsg, exportRows, todayIso, useLoad, useSelection } from "../_ext/ui";

type Tab = "pending" | "approved" | "rejected";
const cap = (s: string) => s[0]!.toUpperCase() + s.slice(1);

export default function Leave() {
  const s = useSession();
  const { data, error, reload } = useLoad(() => hr.leaves(s.team.id), [s.team.id]);
  const [tab, setTab] = useState<Tab>("pending"), [q, setQ] = useState(""), [who, setWho] = useState(""), [year, setYear] = useState(todayIso().slice(0, 4)), [err, setErr] = useState<string>();
  const { sel, toggle, all } = useSelection();
  const [edit, setEdit] = useState<LeaveRow | "new" | null>(null);
  const rows = data ?? [];
  const shown = useMemo(() => rows.filter((r) => (tab === "rejected" ? r.status === "rejected" || r.status === "cancelled" : r.status === tab) && (!who || r.name === who) && r.fromDate.startsWith(year) && (!q || r.name.toLowerCase().includes(q.toLowerCase()))), [rows, tab, who, year, q]);
  const decide = async (id: string, st: "approved" | "rejected" | "cancelled" | "pending") => { try { await hr.decide(s.team.id, id, st); await reload(); } catch (e) { setErr(errMsg(e)); } };
  const y = +todayIso().slice(0, 4);
  const used = who ? LEAVE_TYPES.map((t) => [t, rows.filter((r) => r.name === who && r.status === "approved" && r.type === t && r.fromDate.startsWith(year)).reduce((n, r) => n + r.days, 0)] as const).filter(([, n]) => n > 0) : [];
  return (
    <>
      <PageHead title="Leave" sub="Requests from your team" primary={{ label: "Add leave", onClick: () => setEdit("new"), hidden: !s.can("hr", "create") }} />
      <Err>{error ?? err}</Err>
      <TabsBar items={[{ id: "pending", label: "To approve" }, { id: "approved", label: "Approved" }, { id: "rejected", label: "Rejected" }]} value={tab} onChange={(v) => setTab(v as Tab)} />
      <ListToolbar search={{ value: q, onChange: setQ, placeholder: "Search name" }} active={(who ? 1 : 0) + (year !== String(y) ? 1 : 0)}
        filters={<>
          <FSel label="Person" value={who} onChange={setWho} options={[{ v: "", label: "All people" }, ...[...new Set(rows.map((r) => r.name))].sort().map((p) => ({ v: p, label: p }))]} />
          
          <FSel label="Year" value={year} onChange={setYear} options={[y, y - 1, y + 1].map((v) => ({ v: String(v), label: v === y ? "This year" : String(v) }))} />
        </>}
        actions={<ExportPrint onExport={() => exportRows("leave.csv", ["Name", "Type", "From", "To", "Days", "Reason", "Status"], shown.map((r) => [r.name, cap(r.type), r.fromDate, r.toDate, r.days, r.reason, r.status]))} />} />
      {who && <p className="sub" role="status" style={{ margin: "0 0 10px" }}>{who}, {year}: {used.length ? used.map(([t, n]) => `${cap(t)} ${n} day${n === 1 ? "" : "s"}`).join(", ") + " used." : "no approved leave yet."}</p>}
      {!data && !error ? <ListSkel cols={[4,22,12,12,12,8,24]} /> : shown.length === 0 ? <Card><Empty icon="calendar" add={{ label: "Write a leave", onClick: () => setEdit("new"), hidden: !!(q || who) || !s.can("hr", "create") }}>No leave requests here.</Empty></Card> : (
        <Tbl cards min={860} head={[{ label: <CheckAll ids={shown.map((r) => r.id)} sel={sel} all={all} />, w: 44 }, { label: "Name" }, { label: "Type" }, { label: "From" }, { label: "To" }, { label: "Days", right: true }, { label: "Reason" }, { label: <span className="sr">Approve</span> }, { label: <span className="sr">Actions</span>, w: 56 }]}>
          {shown.map((r) => (
            <tr key={r.id} className={sel.has(r.id) ? "sel" : undefined}>
              <td><CheckRow id={r.id} sel={sel} toggle={toggle} /></td><td className="b">{r.name}</td><td>{cap(r.type)}</td><td>{dm(r.fromDate)}</td><td>{dm(r.toDate)}</td><td className="r">{r.days}</td><td>{r.reason}{r.status === "cancelled" ? " (cancelled)" : ""}</td>
              <td style={{ whiteSpace: "nowrap" }}>{r.status === "pending" && s.can("hr", "edit") && <><button type="button" className="xt-act" onClick={() => void decide(r.id, "approved")}>Approve</button> <button type="button" className="xt-act" onClick={() => void decide(r.id, "rejected")}>Reject</button></>}{r.status === "approved" && s.can("hr", "edit") && <button type="button" className="xt-act" onClick={() => void decide(r.id, "cancelled")}>Cancel leave</button>}{r.status === "rejected" && s.can("hr", "edit") && <button type="button" className="xt-act" onClick={() => void decide(r.id, "pending")}>Reconsider</button>}</td>
              <td className="r">{r.status === "pending" && s.can("hr", "edit") && <RowMenu items={[{ label: "Edit", onClick: () => setEdit(r) }]} />}</td>
            </tr>
          ))}
        </Tbl>
      )}
      {edit && <LeaveForm row={edit === "new" ? undefined : edit} onClose={() => setEdit(null)} onSaved={() => { setEdit(null); void reload(); }} />}
    </>
  );
}

function LeaveForm({ row, onClose, onSaved }: { row?: LeaveRow; onClose: () => void; onSaved: () => void }) {
  const s = useSession();
  const emps = useLoad(() => hr.employees(s.team.id), [s.team.id]);
  const [f, setF] = useState({ employeeId: row?.employeeId ?? "", type: row?.type ?? "casual", fromDate: row?.fromDate ?? todayIso(), toDate: row?.toDate ?? "", reason: row?.reason ?? "" });
  const [approve, setApprove] = useState(true);
  const [err, setErr] = useState<string>(), [busy, setBusy] = useState(false);
  const save = async () => {
    if (!row && !f.employeeId) return setErr("Choose a person");
    if (!f.fromDate) return setErr("Pick the first day of the leave");
    if (!f.toDate) return setErr("Pick the last day of the leave");
    if (f.toDate < f.fromDate) return setErr("The last day cannot be before the first day");
    setBusy(true); setErr(undefined);
    try { if (row) await hr.setLeave(s.team.id, row.id, { type: f.type, fromDate: f.fromDate, toDate: f.toDate, reason: f.reason }); else { const r = (await hr.addLeave(s.team.id, f)) as { id?: string } | undefined; if (approve && r?.id && s.can("hr", "edit")) await hr.decide(s.team.id, r.id, "approved"); } onSaved(); } catch (e) { setErr(errMsg(e)); } finally { setBusy(false); }
  };
  return (
    <Modal title={row ? "Edit leave" : "Add leave"} onClose={onClose} footer={<><Btn kind="secondary" onClick={onClose}>Cancel</Btn><Btn busy={busy} onClick={() => void save()}>Save</Btn></>}>
      <div className="fgrid">
        <Sel label="Person" value={f.employeeId} disabled={!!row} onChange={(e) => setF({ ...f, employeeId: e.target.value })}><option value="">Choose a person</option>{emps.data?.rows.filter((r) => r.active || r.id === f.employeeId).map((r) => <option key={r.id} value={r.id}>{r.name}</option>)}</Sel>
        <Sel label="Type" value={f.type} onChange={(e) => setF({ ...f, type: e.target.value as LeaveRow["type"] })}>{LEAVE_TYPES.map((t) => <option key={t} value={t}>{cap(t)}</option>)}</Sel>
        <Input label="From" type="date" value={f.fromDate} onChange={(e) => setF({ ...f, fromDate: e.target.value, toDate: f.toDate || e.target.value })} />
        <Input label="To" type="date" value={f.toDate} onChange={(e) => setF({ ...f, toDate: e.target.value })} />
        <Input label="Reason" value={f.reason} maxLength={200} onChange={(e) => setF({ ...f, reason: e.target.value })} />
      </div>
      {!row && s.can("hr", "edit") && <label className="chk"><input type="checkbox" checked={approve} onChange={(e) => setApprove(e.target.checked)} />Mark as approved</label>}
      <Err>{err}</Err>
    </Modal>
  );
}
