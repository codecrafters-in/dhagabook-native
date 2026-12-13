"use client";
import Link from "next/link";
import { useMemo, useState } from "react";
import { PLAN_STATUSES, type PlanRow, type PlanSuggestion } from "@dhagabook/shared";
import { Btn, Card, Chip, Fab, Empty, Input, Kpi, PageHead, SearchBox, Sel, TabsBar, Tbl, ListSkel } from "../../components/ds";
import { production } from "../../lib/ext-api";
import { useSession } from "../session";
import { CheckAll, CheckRow, XtBar, Err, ExportPrint, Modal, ReasonDialog, RowMenu, VariantPick, OpenName, Suggest, openOnClick, dm, errMsg, exportRows, useGodowns, useLoad, useSelection } from "../_ext/ui";

type Tab = "open" | "done" | "all";
const TONE = { planned: "blue", in_progress: "yellow", done: "green", cancelled: "grey" } as const;
const LABEL = { planned: "Planned", in_progress: "In progress", done: "Done", cancelled: "Cancelled" } as const;

export default function ProductionPlan() {
  const s = useSession();
  const { data, error, reload } = useLoad(() => production.plans(s.team.id), [s.team.id]);
  const bomList = useLoad(() => production.boms(s.team.id), [s.team.id]);
  const unlinked = (bomList.data ?? []).filter((b) => b.active && !b.outputVariantId).length;
  const sug = useLoad(() => production.suggestions(s.team.id), [s.team.id]);
  const [tab, setTab] = useState<Tab>("open"), [q, setQ] = useState(""), [seed, setSeed] = useState<PlanSuggestion | null>(null);
  const { sel, toggle, all } = useSelection();
  const [edit, setEdit] = useState<PlanRow | "new" | null>(null), [drop, setDrop] = useState<{ row: PlanRow; mode: "cancel" | "delete" } | null>(null), [msg, setMsg] = useState<string>();
  const setStatus = (r: PlanRow, status: string) => { setMsg(undefined); void production.setPlan(s.team.id, r.id, { status }).then(reload, (e) => setMsg(errMsg(e))); };
  const rows = data ?? [];
  const shown = useMemo(() => rows.filter((r) => (tab === "all" || (tab === "open" ? r.status === "planned" || r.status === "in_progress" : r.status === "done")) && (!q || `${r.number} ${r.item}`.toLowerCase().includes(q.toLowerCase()))), [rows, tab, q]);
  const n = (st: string) => rows.filter((r) => r.status === st).length;
  return (
    <>
      <PageHead title="Production plan" sub="What to make, how much and by when">{s.can("production", "create") && <Btn icon="plus" className="hide-sm" onClick={() => setEdit("new")}>New plan</Btn>}</PageHead>
      {s.can("production", "create") && <Fab label="New plan" onClick={() => setEdit("new")} />}
      <Err>{error ?? msg}</Err>
      <div className="kpis">
        <Kpi tone="blue" label="Planned" value={n("planned")} note="not started" />
        <Kpi tone="yellow" label="In progress" value={n("in_progress")} note="being made" />
        <Kpi tone="green" label="Done" value={n("done")} note="finished" />
        {(sug.data?.length ?? 0) > 0 && <Kpi tone="red" label="To make" value={sug.data!.length} note="out or low in stock" />}
      </div>
      {unlinked > 0 && <p className="sg-note" role="note">{unlinked} bill{unlinked === 1 ? "" : "s"} of materials {unlinked === 1 ? "is" : "are"} not linked to the product {unlinked === 1 ? "it makes" : "they make"}, so stock cannot be checked for {unlinked === 1 ? "it" : "them"}. <Link href="/app/bom">Open Bill of materials</Link> and choose the product to get suggestions.</p>}
      {(sug.data?.length ?? 0) > 0 && (
        <Card title="Suggested to make" sub="Products that are out of stock or low and have a bill of materials. Make a plan in one click.">
          <div className="sg-list">
            {sug.data!.map((x) => (
              <div key={x.bomId} className="sg-row">
                <div className="sg-main"><b>{x.item}</b><span className="sub">{x.reason === "out" ? "Out of stock" : `Low: ${x.onHand} left, alert at ${x.alertBelow}`}{x.openQty > 0 ? ` · ${x.openQty} already planned` : ""}</span>
                  <span className={`sg-mat${x.components.some((c) => c.short) ? " short" : ""}`}>{x.components.some((c) => c.short) ? `Short of ${x.components.filter((c) => c.short).map((c) => `${c.name} (need ${c.need}, have ${c.have})`).join(", ")}` : x.components.length ? "All materials in stock" : "No materials listed"}</span></div>
                <div className="sg-qty"><Chip tone={x.reason === "out" ? "red" : "yellow"}>{x.reason === "out" ? "Out" : "Low"}</Chip><b>Make {x.suggestQty}</b></div>
                {s.can("production", "create") && <Btn kind="secondary" onClick={() => { setSeed(x); setEdit("new"); }}>Plan</Btn>}
              </div>
            ))}
          </div>
        </Card>)}
      <TabsBar items={[{ id: "open", label: "Open" }, { id: "done", label: "Done" }, { id: "all", label: "All" }]} value={tab} onChange={(v) => setTab(v as Tab)} />
      <XtBar active={0}><div className="l"><SearchBox value={q} onChange={setQ} placeholder="Search plan or item" /></div>
        <ExportPrint onExport={() => exportRows("production-plan.csv", ["Plan", "Item", "Bill of materials", "Quantity", "Start", "Due", "Status"], shown.map((r) => [r.number, r.item, r.bom, r.qty, r.startDate ?? "", r.dueDate ?? "", LABEL[r.status]]))} /></XtBar>
      {!data && !error ? <ListSkel cols={[4,12,22,18,10,12,12]} /> : shown.length === 0 ? <Card><Empty>No production plans here yet.</Empty></Card> : (
        <Tbl cards compact={{ t: "Item", a: "Quantity", s: "Plan", d: "Due", p: "Status" }} min={820} head={[{ label: <CheckAll ids={shown.map((r) => r.id)} sel={sel} all={all} />, w: 44 }, { label: "Plan" }, { label: "Item" }, { label: "Bill of materials" }, { label: "Quantity", right: true }, { label: "Start" }, { label: "Due" }, { label: "Status" }, { label: <span className="sr">Actions</span>, w: 56 }]}>
          {shown.map((r) => (
            <tr key={r.id} className={`clk${sel.has(r.id) ? " sel" : ""}`} onClick={openOnClick(s.can("production", "edit") ? () => setEdit(r) : null)}>
              <td><CheckRow id={r.id} sel={sel} toggle={toggle} /></td><td className="b"><OpenName open={s.can("production", "edit") ? () => setEdit(r) : null}>{r.number}</OpenName></td><td>{r.item}</td><td>{r.bom || "-"}</td><td className="r">{r.qty}</td><td>{dm(r.startDate)}</td><td>{dm(r.dueDate)}</td>
              <td><Chip tone={TONE[r.status]}>{LABEL[r.status]}</Chip>{r.status === "done" && !r.stockPosted && <Chip tone="yellow">Stock not updated</Chip>}</td>
              <td className="r"><RowMenu items={[
                ...(s.can("production", "edit") ? [{ label: "Edit", onClick: () => setEdit(r) }, ...(r.status === "planned" ? [{ label: "Start", onClick: () => setStatus(r, "in_progress") }] : []), ...(r.status === "planned" || r.status === "in_progress" ? [{ label: "Mark done", onClick: () => setStatus(r, "done") }] : []), ...(r.status === "done" ? [{ label: "Reopen", onClick: () => setStatus(r, "in_progress") }] : []), ...(r.status !== "cancelled" ? [{ label: "Cancel", danger: true, onClick: () => setDrop({ row: r, mode: "cancel" }) }] : [])] : []),
                ...(s.can("production", "delete") ? [{ label: "Delete", danger: true, onClick: () => setDrop({ row: r, mode: "delete" }) }] : [])]} /></td>
            </tr>
          ))}
        </Tbl>
      )}
      {drop && <ReasonDialog title={`${drop.mode === "cancel" ? "Cancel" : "Delete"} ${drop.row.number}`} action={drop.mode === "cancel" ? "Cancel plan" : "Delete"} text={`${drop.mode === "cancel" ? "The plan stays in the list as Cancelled." : "The plan is removed from the list."}${drop.row.stockPosted ? " Raw material used goes back to the godown and the finished goods come out again." : ""}`} onClose={() => setDrop(null)}
        onConfirm={async (reason) => { await (drop.mode === "cancel" ? production.cancelPlan(s.team.id, drop.row.id, reason) : production.deletePlan(s.team.id, drop.row.id, reason)); setDrop(null); void reload(); }} />}
      {edit && <PlanForm row={edit === "new" ? undefined : edit} seed={edit === "new" ? seed ?? undefined : undefined} onClose={() => { setEdit(null); setSeed(null); }} onSaved={() => { setEdit(null); setSeed(null); void reload(); void sug.reload(); }} />}
    </>
  );
}

function PlanForm({ row, seed, onClose, onSaved }: { row?: PlanRow; seed?: PlanSuggestion; onClose: () => void; onSaved: () => void }) {
  const s = useSession();
  const boms = useLoad(() => production.boms(s.team.id), [s.team.id]);
  const godowns = useGodowns(s.team.id), [out, setOut] = useState({ id: row?.outputVariantId ?? seed?.variantId ?? "", label: seed?.item ?? "" });
  const [godown, setGodown] = useState(row?.godownId ?? "");
  const [f, setF] = useState({ item: row?.item ?? seed?.item ?? "", bomId: row?.bomId ?? seed?.bomId ?? "", qty: String(row?.qty ?? seed?.suggestQty ?? ""), startDate: row?.startDate ?? "", dueDate: row?.dueDate ?? "", status: row?.status ?? "planned", note: row?.note ?? "" });
  const [err, setErr] = useState<string>(), [busy, setBusy] = useState(false);
  /** Picking a product fills its name and, when it has one bill of materials, that too. */
  const forThis = (boms.data ?? []).filter((b) => b.active && !!out.id && b.outputVariantId === out.id);
  const pick = (id: string, label: string) => {
    setOut({ id, label });
    const mine = (boms.data ?? []).filter((b) => b.active && !!id && b.outputVariantId === id);
    setF((x) => ({ ...x, item: !x.item || x.item === out.label ? label || x.item : x.item, ...(mine.length === 1 && !x.bomId ? { bomId: mine[0]!.id, qty: x.qty || String(mine[0]!.outputQty) } : {}) }));
  };
  /** Picking a bill of materials fills the product it makes, a name and the batch size. */
  const useBom = (id: string) => {
    const b = boms.data?.find((x) => x.id === id);
    if (b?.outputVariantId && !out.id) setOut({ id: b.outputVariantId, label: b.name });
    setF((x) => ({ ...x, bomId: id, item: x.item || b?.name || "", qty: x.qty || (b ? String(b.outputQty) : "") }));
  };
  const save = async () => {
    setBusy(true); setErr(undefined);
    const b = { item: f.item, bomId: f.bomId || null, qty: Number(f.qty), startDate: f.startDate || null, dueDate: f.dueDate || null, ...(row ? { status: f.status } : {}), note: f.note, godownId: godown || null, outputVariantId: out.id || null };
    try { if (row) await production.setPlan(s.team.id, row.id, b); else await production.addPlan(s.team.id, b); onSaved(); } catch (e) { setErr(errMsg(e)); } finally { setBusy(false); }
  };
  return (
    <Modal title={row ? `Edit ${row.number}` : "New production plan"} onClose={onClose} footer={<><Btn kind="secondary" onClick={onClose}>Cancel</Btn><Btn busy={busy} onClick={() => void save()}>Save</Btn></>}>
      <div className="fgrid">
        <VariantPick tid={s.team.id} label="Product to make" value={out.id} current={out.label || f.item || "Linked item"} onChange={pick} />
        <Input label="Item name" value={f.item} maxLength={120} onChange={(e) => setF({ ...f, item: e.target.value })} hint={out.id ? "Linked to your product: stock is added when the plan is Done" : "Not linked to a product, so stock will not move"} />
        <Sel label="Bill of materials" value={f.bomId} onChange={(e) => useBom(e.target.value)}><option value="">None</option>{boms.data?.filter((b) => b.active || b.id === f.bomId).map((b) => <option key={b.id} value={b.id}>{b.name}{b.outputVariantId && b.outputVariantId === out.id ? " (this product)" : ""}</option>)}</Sel>
        <Input label="Quantity" type="number" min={0} step="0.01" value={f.qty} onChange={(e) => setF({ ...f, qty: e.target.value })} />
        {row && <Sel label="Status" value={f.status} onChange={(e) => setF({ ...f, status: e.target.value as PlanRow["status"] })}>{PLAN_STATUSES.map((x) => <option key={x} value={x}>{LABEL[x]}</option>)}</Sel>}
        <Input label="Start" type="date" value={f.startDate} onChange={(e) => setF({ ...f, startDate: e.target.value })} />
        <Input label="Due" type="date" value={f.dueDate} onChange={(e) => setF({ ...f, dueDate: e.target.value })} />
        <Input label="Note" value={f.note} maxLength={300} onChange={(e) => setF({ ...f, note: e.target.value })} />
        <Sel label="Stock godown" value={godown} onChange={(e) => setGodown(e.target.value)}><option value="">Default godown</option>{godowns.map((g) => <option key={g.id} value={g.id}>{g.name}</option>)}</Sel>
      </div>
      <Suggest label={f.bomId ? "Other bills of materials for this product:" : "Bill of materials for this product:"} options={forThis.filter((b) => b.id !== f.bomId).map((b) => ({ text: b.name, onUse: () => useBom(b.id) }))} />
      <p className="sub" style={{ margin: 0 }}>When a plan is marked Done, the components of its bill of materials that are linked to stock are used up and the finished item is added. Reopening or cancelling the plan puts it all back.{row?.stockPosted ? " Stock for this plan is posted: reopen it before changing the quantity, bill of materials or godown." : ""}</p>
      <Err>{err}</Err>
    </Modal>
  );
}
