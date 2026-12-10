"use client";
import { useMemo, useState } from "react";
import { PLAN_STATUSES, type PlanRow } from "@dhagabook/shared";
import { Btn, Card, Chip, Empty, Input, Kpi, PageHead, SearchBox, Sel, TabsBar, Tbl } from "../../components/ds";
import { production } from "../../lib/ext-api";
import { useSession } from "../session";
import { CheckAll, CheckRow, Err, ExportPrint, Modal, RowMenu, dm, errMsg, exportRows, useLoad, useSelection } from "../_ext/ui";

type Tab = "open" | "done" | "all";
const TONE = { planned: "blue", in_progress: "yellow", done: "green", cancelled: "grey" } as const;
const LABEL = { planned: "Planned", in_progress: "In progress", done: "Done", cancelled: "Cancelled" } as const;

export default function ProductionPlan() {
  const s = useSession();
  const { data, error, reload } = useLoad(() => production.plans(s.team.id), [s.team.id]);
  const [tab, setTab] = useState<Tab>("open"), [q, setQ] = useState("");
  const { sel, toggle, all } = useSelection();
  const [edit, setEdit] = useState<PlanRow | "new" | null>(null);
  const rows = data ?? [];
  const shown = useMemo(() => rows.filter((r) => (tab === "all" || (tab === "open" ? r.status === "planned" || r.status === "in_progress" : r.status === "done")) && (!q || `${r.number} ${r.item}`.toLowerCase().includes(q.toLowerCase()))), [rows, tab, q]);
  const n = (st: string) => rows.filter((r) => r.status === st).length;
  return (
    <>
      <PageHead title="Production plan" sub="What to make, how much and by when">{s.can("production", "create") && <Btn icon="plus" onClick={() => setEdit("new")}>New plan</Btn>}</PageHead>
      <Err>{error}</Err>
      <div className="kpis">
        <Kpi tone="blue" label="Planned" value={n("planned")} note="not started" />
        <Kpi tone="yellow" label="In progress" value={n("in_progress")} note="being made" />
        <Kpi tone="green" label="Done" value={n("done")} note="finished" />
      </div>
      <TabsBar items={[{ id: "open", label: "Open" }, { id: "done", label: "Done" }, { id: "all", label: "All" }]} value={tab} onChange={(v) => setTab(v as Tab)} />
      <div className="xt-bar"><div className="l"><SearchBox value={q} onChange={setQ} placeholder="Search plan or item" /></div>
        <ExportPrint onExport={() => exportRows("production-plan.csv", ["Plan", "Item", "Bill of materials", "Quantity", "Start", "Due", "Status"], shown.map((r) => [r.number, r.item, r.bom, r.qty, r.startDate ?? "", r.dueDate ?? "", LABEL[r.status]]))} /></div>
      {shown.length === 0 ? <Card><Empty>No production plans here yet.</Empty></Card> : (
        <Tbl cards min={820} head={[{ label: <CheckAll ids={shown.map((r) => r.id)} sel={sel} all={all} />, w: 44 }, { label: "Plan" }, { label: "Item" }, { label: "Bill of materials" }, { label: "Quantity", right: true }, { label: "Start" }, { label: "Due" }, { label: "Status" }, { label: <span className="sr">Actions</span>, w: 56 }]}>
          {shown.map((r) => (
            <tr key={r.id} className={sel.has(r.id) ? "sel" : undefined}>
              <td><CheckRow id={r.id} sel={sel} toggle={toggle} /></td><td className="b">{r.number}</td><td>{r.item}</td><td>{r.bom || "-"}</td><td className="r">{r.qty}</td><td>{dm(r.startDate)}</td><td>{dm(r.dueDate)}</td>
              <td><Chip tone={TONE[r.status]}>{LABEL[r.status]}</Chip></td>
              <td className="r">{s.can("production", "edit") && <RowMenu items={[{ label: "Edit", onClick: () => setEdit(r) }, ...(r.status === "planned" ? [{ label: "Start", onClick: () => void production.setPlan(s.team.id, r.id, { status: "in_progress" }).then(reload) }] : []), ...(r.status === "in_progress" ? [{ label: "Mark done", onClick: () => void production.setPlan(s.team.id, r.id, { status: "done" }).then(reload) }] : [])]} />}</td>
            </tr>
          ))}
        </Tbl>
      )}
      {edit && <PlanForm row={edit === "new" ? undefined : edit} onClose={() => setEdit(null)} onSaved={() => { setEdit(null); void reload(); }} />}
    </>
  );
}

function PlanForm({ row, onClose, onSaved }: { row?: PlanRow; onClose: () => void; onSaved: () => void }) {
  const s = useSession();
  const boms = useLoad(() => production.boms(s.team.id), [s.team.id]);
  const [f, setF] = useState({ item: row?.item ?? "", bomId: row?.bomId ?? "", qty: String(row?.qty ?? ""), startDate: row?.startDate ?? "", dueDate: row?.dueDate ?? "", status: row?.status ?? "planned", note: row?.note ?? "" });
  const [err, setErr] = useState<string>(), [busy, setBusy] = useState(false);
  const save = async () => {
    setBusy(true); setErr(undefined);
    const b = { item: f.item, bomId: f.bomId || null, qty: Number(f.qty), startDate: f.startDate || null, dueDate: f.dueDate || null, status: f.status, note: f.note };
    try { if (row) await production.setPlan(s.team.id, row.id, b); else await production.addPlan(s.team.id, b); onSaved(); } catch (e) { setErr(errMsg(e)); } finally { setBusy(false); }
  };
  return (
    <Modal title={row ? `Edit ${row.number}` : "New production plan"} onClose={onClose} footer={<><Btn kind="secondary" onClick={onClose}>Cancel</Btn><Btn busy={busy} onClick={() => void save()}>Save</Btn></>}>
      <div className="fgrid">
        <Input label="Item" value={f.item} maxLength={120} onChange={(e) => setF({ ...f, item: e.target.value })} />
        <Sel label="Bill of materials" value={f.bomId} onChange={(e) => { const b = boms.data?.find((x) => x.id === e.target.value); setF({ ...f, bomId: e.target.value, item: f.item || b?.name || "" }); }}><option value="">None</option>{boms.data?.filter((b) => b.active).map((b) => <option key={b.id} value={b.id}>{b.name}</option>)}</Sel>
        <Input label="Quantity" type="number" min={0} step="0.01" value={f.qty} onChange={(e) => setF({ ...f, qty: e.target.value })} />
        <Sel label="Status" value={f.status} onChange={(e) => setF({ ...f, status: e.target.value as PlanRow["status"] })}>{PLAN_STATUSES.map((x) => <option key={x} value={x}>{LABEL[x]}</option>)}</Sel>
        <Input label="Start" type="date" value={f.startDate} onChange={(e) => setF({ ...f, startDate: e.target.value })} />
        <Input label="Due" type="date" value={f.dueDate} onChange={(e) => setF({ ...f, dueDate: e.target.value })} />
        <Input label="Note" value={f.note} maxLength={300} onChange={(e) => setF({ ...f, note: e.target.value })} />
      </div>
      <Err>{err}</Err>
    </Modal>
  );
}
