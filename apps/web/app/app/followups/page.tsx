"use client";
import { useMemo, useState } from "react";
import type { FollowupRow } from "@dhagabook/shared";
import { Btn, Card, Empty, Input, PageHead, SearchBox, Sel, TabsBar, Tbl } from "../../components/ds";
import { crm } from "../../lib/ext-api";
import { useSession } from "../session";
import { CheckAll, CheckRow, Err, ExportPrint, FSel, Modal, RowMenu, dm, errMsg, exportRows, useLoad, useSelection } from "../_ext/ui";

type Tab = "today" | "week" | "overdue";
const day = (d: Date) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
const hm = (d: Date) => `${String(d.getHours()).padStart(2, "0")}:${String(d.getMinutes()).padStart(2, "0")}`;
const when = (iso: string) => { const d = new Date(iso); return day(d) === day(new Date()) ? `Today ${hm(d)}` : `${dm(day(d))} ${hm(d)}`; };
const local = (iso?: string) => { const d = iso ? new Date(iso) : new Date(Date.now() + 3600_000); return `${day(d)}T${hm(d)}`; };

export default function Followups() {
  const s = useSession();
  const { data, error, reload } = useLoad(() => crm.followups(s.team.id), [s.team.id]);
  const [tab, setTab] = useState<Tab>("today"), [q, setQ] = useState(""), [owner, setOwner] = useState("");
  const { sel, toggle, all } = useSelection();
  const [edit, setEdit] = useState<FollowupRow | "new" | null>(null), [err, setErr] = useState<string>();
  const rows = (data ?? []).filter((r) => !r.done);
  const shown = useMemo(() => {
    const now = new Date(), t0 = day(now), wk = day(new Date(now.getTime() + 7 * 86400_000));
    return rows.filter((r) => { const d = day(new Date(r.dueAt)); return (tab === "today" ? d === t0 : tab === "week" ? d >= t0 && d <= wk : d < t0) && (!owner || r.ownerName === owner) && (!q || `${r.partyName} ${r.about}`.toLowerCase().includes(q.toLowerCase())); });
  }, [rows, tab, owner, q]);
  const done = async (r: FollowupRow) => { try { await crm.setFollowup(s.team.id, r.id, { done: true }); await reload(); } catch (e) { setErr(errMsg(e)); } };
  return (
    <>
      <PageHead title="Follow-ups" sub="Calls and payment reminders due">{s.can("crm", "create") && <Btn icon="plus" onClick={() => setEdit("new")}>Add follow-up</Btn>}</PageHead>
      <Err>{error ?? err}</Err>
      <TabsBar items={[{ id: "today", label: "Today" }, { id: "week", label: "This week" }, { id: "overdue", label: "Overdue" }]} value={tab} onChange={(v) => setTab(v as Tab)} />
      <div className="xt-bar">
        <div className="l"><SearchBox value={q} onChange={setQ} placeholder="Search party or lead" />
          <FSel label="Owner" value={owner} onChange={setOwner} options={[{ v: "", label: "All people" }, ...[...new Set(rows.map((r) => r.ownerName).filter(Boolean))].sort().map((p) => ({ v: p, label: p }))]} /></div>
        <ExportPrint onExport={() => exportRows("follow-ups.csv", ["When", "Party", "About", "Owner"], shown.map((r) => [r.dueAt, r.partyName, r.about, r.ownerName]))} />
      </div>
      {shown.length === 0 ? <Card><Empty>Nothing due here.</Empty></Card> : (
        <Tbl min={760} head={[{ label: <CheckAll ids={shown.map((r) => r.id)} sel={sel} all={all} />, w: 44 }, { label: "When" }, { label: "Party" }, { label: "About" }, { label: "Owner" }, { label: <span className="sr">Call</span> }, { label: <span className="sr">Actions</span>, w: 56 }]}>
          {shown.map((r) => (
            <tr key={r.id} className={sel.has(r.id) ? "sel" : undefined}>
              <td><CheckRow id={r.id} sel={sel} toggle={toggle} /></td><td className="b">{when(r.dueAt)}</td><td>{r.partyName}</td><td>{r.about}</td><td>{r.ownerName}</td>
              <td><button type="button" className="xt-act" onClick={() => void done(r)}>{r.kind === "reminder" ? "Remind" : "Call"} done</button></td>
              <td className="r">{s.can("crm", "edit") && <RowMenu items={[{ label: "Edit", onClick: () => setEdit(r) }, { label: "Mark done", onClick: () => void done(r) }]} />}</td>
            </tr>
          ))}
        </Tbl>
      )}
      {edit && <FuForm row={edit === "new" ? undefined : edit} onClose={() => setEdit(null)} onSaved={() => { setEdit(null); void reload(); }} />}
    </>
  );
}

function FuForm({ row, onClose, onSaved }: { row?: FollowupRow; onClose: () => void; onSaved: () => void }) {
  const s = useSession();
  const leads = useLoad(() => crm.leads(s.team.id), [s.team.id]);
  const [f, setF] = useState({ partyName: row?.partyName ?? "", leadId: row?.leadId ?? "", dueAt: local(row?.dueAt), about: row?.about ?? "", ownerName: row?.ownerName ?? "", kind: row?.kind ?? "call" });
  const [err, setErr] = useState<string>(), [busy, setBusy] = useState(false);
  const save = async () => {
    setBusy(true); setErr(undefined);
    const b = { ...f, leadId: f.leadId || null, dueAt: new Date(f.dueAt).toISOString() };
    try { if (row) await crm.setFollowup(s.team.id, row.id, b); else await crm.addFollowup(s.team.id, b); onSaved(); } catch (e) { setErr(errMsg(e)); } finally { setBusy(false); }
  };
  return (
    <Modal title={row ? "Edit follow-up" : "Add follow-up"} onClose={onClose} footer={<><Btn kind="secondary" onClick={onClose}>Cancel</Btn><Btn busy={busy} onClick={() => void save()}>Save</Btn></>}>
      <div className="fgrid">
        <Input label="Party" value={f.partyName} maxLength={120} onChange={(e) => setF({ ...f, partyName: e.target.value })} />
        <Sel label="Lead" value={f.leadId} onChange={(e) => { const l = leads.data?.find((x) => x.id === e.target.value); setF({ ...f, leadId: e.target.value, partyName: f.partyName || l?.name || "" }); }}><option value="">Not a lead</option>{leads.data?.map((l) => <option key={l.id} value={l.id}>{l.name}</option>)}</Sel>
        <Input label="When" type="datetime-local" value={f.dueAt} onChange={(e) => setF({ ...f, dueAt: e.target.value })} />
        <Sel label="Type" value={f.kind} onChange={(e) => setF({ ...f, kind: e.target.value as "call" | "reminder" })}><option value="call">Call</option><option value="reminder">Payment reminder</option></Sel>
        <Input label="About" value={f.about} maxLength={200} onChange={(e) => setF({ ...f, about: e.target.value })} />
        <Input label="Owner" value={f.ownerName} maxLength={60} placeholder="You" onChange={(e) => setF({ ...f, ownerName: e.target.value })} />
      </div>
      <Err>{err}</Err>
    </Modal>
  );
}
