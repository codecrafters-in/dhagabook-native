"use client";
import { useMemo, useState } from "react";
import type { JobWorkRow } from "@dhagabook/shared";
import { Btn, Card, Chip, Empty, Input, PageHead, SearchBox, Sel, TabsBar, Tbl } from "../../components/ds";
import { production } from "../../lib/ext-api";
import { useSession } from "../session";
import { CheckAll, CheckRow, Err, ExportPrint, FSel, Modal, RowMenu, dm, errMsg, exportRows, useLoad, usePartyOptions, useSelection } from "../_ext/ui";

type Tab = "with" | "received" | "all";
const TONE = { with_party: "yellow", part: "blue", received: "green" } as const;
const LABEL = { with_party: "With party", part: "Part received", received: "Received" } as const;
const WORK = ["Dyeing", "Block print", "Screen print", "Embroidery", "Washing", "Stitching"];

export default function JobWork() {
  const s = useSession();
  const { data, error, reload } = useLoad(() => production.jobWorks(s.team.id), [s.team.id]);
  const [tab, setTab] = useState<Tab>("with"), [q, setQ] = useState(""), [party, setParty] = useState(""), [work, setWork] = useState("");
  const { sel, toggle, all } = useSelection();
  const [edit, setEdit] = useState<JobWorkRow | "new" | null>(null);
  const rows = data ?? [];
  const shown = useMemo(() => rows.filter((r) => (tab === "all" || (tab === "with" ? r.status !== "received" : r.status === "received")) && (!party || r.party === party) && (!work || r.workType === work) && (!q || `${r.number} ${r.party}`.toLowerCase().includes(q.toLowerCase()))), [rows, tab, party, work, q]);
  return (
    <>
      <PageHead title="Job work" sub="Fabric sent out for dyeing, printing or embroidery">{s.can("production", "create") && <Btn icon="plus" onClick={() => setEdit("new")}>Send for job work</Btn>}</PageHead>
      <Err>{error}</Err>
      <TabsBar items={[{ id: "with", label: "With party" }, { id: "received", label: "Received" }, { id: "all", label: "All" }]} value={tab} onChange={(v) => setTab(v as Tab)} />
      <div className="xt-bar">
        <div className="l"><SearchBox value={q} onChange={setQ} placeholder="Search job or party" />
          <FSel label="Party" value={party} onChange={setParty} options={[{ v: "", label: "All parties" }, ...[...new Set(rows.map((r) => r.party))].sort().map((p) => ({ v: p, label: p }))]} />
          <FSel label="Work type" value={work} onChange={setWork} options={[{ v: "", label: "All work types" }, ...[...new Set(rows.map((r) => r.workType))].sort().map((p) => ({ v: p, label: p }))]} /></div>
        <ExportPrint onExport={() => exportRows("job-work.csv", ["Job", "Party", "Work", "Sent (m)", "Received (m)", "Due", "Status"], shown.map((r) => [r.number, r.party, r.workType, r.sentM, r.receivedM, r.dueDate ?? "", LABEL[r.status]]))} />
      </div>
      {shown.length === 0 ? <Card><Empty>No job work here yet.</Empty></Card> : (
        <Tbl cards min={860} head={[{ label: <CheckAll ids={shown.map((r) => r.id)} sel={sel} all={all} />, w: 44 }, { label: "Job" }, { label: "Party" }, { label: "Work" }, { label: "Sent (m)", right: true }, { label: "Received (m)", right: true }, { label: "Due" }, { label: "Status" }, { label: <span className="sr">Actions</span>, w: 56 }]}>
          {shown.map((r) => (
            <tr key={r.id} className={sel.has(r.id) ? "sel" : undefined}>
              <td><CheckRow id={r.id} sel={sel} toggle={toggle} /></td><td className="b">{r.number}</td><td>{r.party}</td><td>{r.workType}</td><td className="r">{r.sentM}</td><td className="r">{r.receivedM}</td><td>{dm(r.dueDate)}</td>
              <td><Chip tone={TONE[r.status]}>{LABEL[r.status]}</Chip></td>
              <td className="r">{s.can("production", "edit") && <RowMenu items={[{ label: "Edit or receive", onClick: () => setEdit(r) }]} />}</td>
            </tr>
          ))}
        </Tbl>
      )}
      {edit && <JobForm row={edit === "new" ? undefined : edit} onClose={() => setEdit(null)} onSaved={() => { setEdit(null); void reload(); }} />}
    </>
  );
}

function JobForm({ row, onClose, onSaved }: { row?: JobWorkRow; onClose: () => void; onSaved: () => void }) {
  const s = useSession();
  const vendors = usePartyOptions(s.team.id, "vendor");
  const [f, setF] = useState({ partyId: row?.partyId ?? "", workType: row?.workType ?? "Dyeing", sentM: String(row?.sentM ?? ""), receivedM: String(row?.receivedM ?? 0), dueDate: row?.dueDate ?? "", note: row?.note ?? "" });
  const [err, setErr] = useState<string>(), [busy, setBusy] = useState(false);
  const save = async () => {
    if (!f.partyId) { setErr("Choose a party."); return; }
    setBusy(true); setErr(undefined);
    const b = { partyId: f.partyId, workType: f.workType, sentM: Number(f.sentM), receivedM: Number(f.receivedM) || 0, dueDate: f.dueDate || null, note: f.note };
    try { if (row) await production.setJobWork(s.team.id, row.id, b); else await production.addJobWork(s.team.id, b); onSaved(); } catch (e) { setErr(errMsg(e)); } finally { setBusy(false); }
  };
  return (
    <Modal title={row ? `Edit ${row.number}` : "Send for job work"} onClose={onClose} footer={<><Btn kind="secondary" onClick={onClose}>Cancel</Btn><Btn busy={busy} onClick={() => void save()}>{row ? "Save" : "Send for job work"}</Btn></>}>
      <div className="fgrid">
        <Sel label="Party" value={f.partyId} onChange={(e) => setF({ ...f, partyId: e.target.value })}><option value="">Choose a party</option>{vendors.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}</Sel>
        <Input label="Work" list="jw-work" value={f.workType} maxLength={60} onChange={(e) => setF({ ...f, workType: e.target.value })} />
        <datalist id="jw-work">{WORK.map((w) => <option key={w} value={w} />)}</datalist>
        <Input label="Sent (m)" type="number" min={0} step="0.01" value={f.sentM} onChange={(e) => setF({ ...f, sentM: e.target.value })} />
        <Input label="Received (m)" type="number" min={0} step="0.01" value={f.receivedM} onChange={(e) => setF({ ...f, receivedM: e.target.value })} />
        <Input label="Due" type="date" value={f.dueDate} onChange={(e) => setF({ ...f, dueDate: e.target.value })} />
        <Input label="Note" value={f.note} maxLength={300} onChange={(e) => setF({ ...f, note: e.target.value })} />
      </div>
      <Err>{err}</Err>
    </Modal>
  );
}
