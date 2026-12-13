"use client";
import { useMemo, useState } from "react";
import { fmtQty, roundQty, type JobWorkRow } from "@dhagabook/shared";
import { Btn, Card, Chip, Empty, Input, PageHead, Sel, TabsBar, Tbl, ListSkel, ListToolbar } from "../../components/ds";
import { PartyPicker } from "../../components/party-picker";
import { production } from "../../lib/ext-api";
import { useSession } from "../session";
import { fmtDay } from "../../components/sales-bits";
import { todayIso } from "../../lib/dates";
import { CheckAll, CheckRow, Err, ExportPrint, FSel, Modal, ReasonDialog, RowMenu, VariantPick, OpenName, Suggest, openOnClick, rs, errMsg, exportRows, useGodowns, useLoad, useSelection } from "../_ext/ui";

type Tab = "with" | "late" | "received" | "all" | "itc04";
const isLate = (r: JobWorkRow) => !!r.dueDate && r.dueDate < todayIso() && (r.status === "with_party" || r.status === "part");
const TONE = { with_party: "yellow", part: "blue", received: "green", cancelled: "grey" } as const;
const LABEL = { with_party: "With party", part: "Part received", received: "Received", cancelled: "Cancelled" } as const;
const WORK = ["Dyeing", "Block print", "Screen print", "Embroidery", "Washing", "Stitching"];

export default function JobWork() {
  const s = useSession();
  const { data, error, reload } = useLoad(() => production.jobWorks(s.team.id), [s.team.id]);
  const [tab, setTab] = useState<Tab>("with"), [q, setQ] = useState(""), [party, setParty] = useState(""), [work, setWork] = useState("");
  const { sel, toggle, all } = useSelection();
  const [edit, setEdit] = useState<JobWorkRow | "new" | null>(null), [recv, setRecv] = useState<JobWorkRow | null>(null), [drop, setDrop] = useState<{ row: JobWorkRow; mode: "cancel" | "delete" } | null>(null);
  const rows = data ?? [];
  const shown = useMemo(() => rows.filter((r) => (tab === "all" || (tab === "late" ? isLate(r) : tab === "with" ? r.status === "with_party" || r.status === "part" : r.status === "received")) && (!party || r.party === party) && (!work || r.workType === work) && (!q || `${r.number} ${r.party}`.toLowerCase().includes(q.toLowerCase()))), [rows, tab, party, work, q]);
  return (
    <>
      <PageHead title="Job work" sub="Fabric sent out for dyeing, printing or embroidery" primary={{ label: "Send for job work", onClick: () => setEdit("new"), hidden: !s.can("production", "create") }} />
      <Err>{error}</Err>
      <TabsBar items={[{ id: "with", label: "With party" }, { id: "late", label: `Overdue${rows.filter(isLate).length ? ` (${rows.filter(isLate).length})` : ""}` }, { id: "received", label: "Received" }, { id: "all", label: "All" }, { id: "itc04", label: "ITC-04 report" }]} value={tab} onChange={(v) => setTab(v as Tab)} />
      {tab === "itc04" ? <Itc04Report /> : <>
      <ListToolbar search={{ value: q, onChange: setQ, placeholder: "Search job or party" }} active={(party ? 1 : 0) + (work ? 1 : 0)}
        filters={<>
          <FSel label="Party" value={party} onChange={setParty} options={[{ v: "", label: "All parties" }, ...[...new Set(rows.map((r) => r.party))].sort().map((p) => ({ v: p, label: p }))]} />
          
          <FSel label="Work type" value={work} onChange={setWork} options={[{ v: "", label: "All work types" }, ...[...new Set(rows.map((r) => r.workType))].sort().map((p) => ({ v: p, label: p }))]} />
        </>}
        actions={<ExportPrint onExport={() => exportRows("job-work.csv", ["Job", "Party", "Work", "Sent", "Received", "Wastage", "With party now", "Job charge", "Unit", "Due", "Status"], shown.map((r) => [r.number, r.party, r.workType, r.sentM, r.receivedM, r.wastageM, r.balanceM, r.jobCharge, r.materialUnit || "m", r.dueDate ?? "", LABEL[r.status]]))} />} />
      {!data && !error ? <ListSkel cols={[4,12,20,14,10,10,12,12]} /> : shown.length === 0 ? <Card><Empty>No job work here yet.</Empty></Card> : (
        <Tbl cards min={1040} head={[{ label: <CheckAll ids={shown.map((r) => r.id)} sel={sel} all={all} />, w: 44 }, { label: "Job" }, { label: "Party" }, { label: "Work" }, { label: "Sent", right: true }, { label: "Received", right: true }, { label: "With party now", right: true }, { label: "Job charge", right: true }, { label: "Due" }, { label: "Status" }, { label: <span className="sr">Actions</span>, w: 56 }]}>
          {shown.map((r) => (
            <tr key={r.id} className={`clk${sel.has(r.id) ? " sel" : ""}`} onClick={openOnClick(s.can("production", "edit") && r.status !== "cancelled" ? () => setEdit(r) : null)}>
              <td><CheckRow id={r.id} sel={sel} toggle={toggle} /></td><td className="b"><OpenName open={s.can("production", "edit") && r.status !== "cancelled" ? () => setEdit(r) : null}>{r.number}</OpenName></td><td>{r.party}</td><td>{r.workType}</td><td className="r">{fmtQty(r.sentM)} {r.materialUnit || "m"}</td><td className="r">{fmtQty(r.receivedM)} {r.materialUnit || "m"}</td><td className="r">{r.status === "cancelled" ? "" : <span className={r.balanceM < 0 ? "neg" : undefined}>{fmtQty(r.balanceM)} {r.materialUnit || "m"}</span>}{r.wastageM > 0 && <small style={{ display: "block", color: "var(--muted)" }}>wastage {fmtQty(r.wastageM)} ({Math.round((r.wastageM / (r.sentM || 1)) * 100)}%)</small>}</td><td className="r">{r.jobCharge > 0 ? rs(r.jobCharge) : ""}</td><td>{r.dueDate ? fmtDay(r.dueDate, true) : ""}{isLate(r) && <small style={{ display: "block", color: "var(--danger, #b42318)" }}>Overdue</small>}</td>
              <td><Chip tone={TONE[r.status]}>{LABEL[r.status]}</Chip></td>
              <td className="r"><RowMenu items={[
                { label: "Print challan", onClick: () => window.open(`/app/job-work/${r.id}/print`, "_blank") },
                ...(s.can("production", "edit") && r.status !== "cancelled" ? [{ label: "Receive goods", onClick: () => setRecv(r) }, { label: r.issuedQty > 0 ? "Edit details" : "Edit or receive", onClick: () => setEdit(r) }, { label: "Cancel", danger: true, onClick: () => setDrop({ row: r, mode: "cancel" }) }] : []),
                ...(s.can("production", "delete") ? [{ label: "Delete", danger: true, onClick: () => setDrop({ row: r, mode: "delete" }) }] : [])]} /></td>
            </tr>
          ))}
        </Tbl>
      )}
      </>}
      {recv && <ReceiveForm row={recv} onClose={() => setRecv(null)} onSaved={() => { setRecv(null); void reload(); }} />}
      {drop && <ReasonDialog title={`${drop.mode === "cancel" ? "Cancel" : "Delete"} ${drop.row.number}`} action={drop.mode === "cancel" ? "Cancel job work" : "Delete"} text={`${drop.mode === "cancel" ? "The job work stays in the list as Cancelled." : "The job work is removed from the list."}${drop.row.issuedQty > 0 ? " The material sent and anything received go back to the godown ledger." : ""}`} onClose={() => setDrop(null)}
        onConfirm={async (reason) => { await (drop.mode === "cancel" ? production.cancelJobWork(s.team.id, drop.row.id, reason) : production.deleteJobWork(s.team.id, drop.row.id, reason)); setDrop(null); void reload(); }} />}
      {edit && <JobForm row={edit === "new" ? undefined : edit} history={rows} onClose={() => setEdit(null)} onSaved={() => { setEdit(null); void reload(); }} />}
    </>
  );
}

function JobForm({ row, history, onClose, onSaved }: { row?: JobWorkRow; history: JobWorkRow[]; onClose: () => void; onSaved: () => void }) {
  const s = useSession();
  const [partyName, setPartyName] = useState(row?.party ?? "");
  const godowns = useGodowns(s.team.id);
  const linked = (row?.issuedQty ?? 0) > 0;
  const [mat, setMat] = useState({ id: row?.materialVariantId ?? "", label: row?.materialLabel ?? "", unit: row?.materialUnit || "m" }), [out, setOut] = useState({ id: row?.outputVariantId ?? "", label: row?.outputLabel ?? "" }), [godown, setGodown] = useState(row?.godownId ?? "");
  const [f, setF] = useState({ partyId: row?.partyId ?? "", workType: row?.workType ?? "Dyeing", sentM: String(row?.sentM ?? ""), receivedM: String(row?.receivedM ?? 0), dueDate: row?.dueDate ?? "", note: row?.note ?? "", vehicleNo: row?.vehicleNo ?? "" });
  const [err, setErr] = useState<string>(), [busy, setBusy] = useState(false);
  /** Other items on the same challan (each has its own HSN, quantity and rate). */
  const [extra, setExtra] = useState<{ item: string; hsn: string; qty: string; unit: string; rate: string }[]>((row?.extraItems ?? []).map((x) => ({ item: x.item, hsn: x.hsn, qty: String(x.qty), unit: x.unit, rate: String(x.rate) })));
  const setX = (i: number, k: keyof (typeof extra)[number], v: string) => setExtra((xs) => xs.map((x, j) => (j === i ? { ...x, [k]: v } : x)));
  /** Jobs sent before with the same material: what it became and who did it. */
  const sameMat = history.filter((h) => !!mat.id && h.materialVariantId === mat.id && h.status !== "cancelled");
  const pickMat = (id: string, label: string, unit?: string) => {
    setMat({ id, label, unit: unit || "m" });
    const last = history.find((h) => !!id && h.materialVariantId === id && h.status !== "cancelled");
    if (last && !out.id && last.outputVariantId) setOut({ id: last.outputVariantId, label: last.outputLabel ?? "" });
  };
  const save = async () => {
    if (!f.partyId) { setErr("Choose a party."); return; }
    setBusy(true); setErr(undefined);
    const extraItems = extra.filter((x) => x.item.trim() && Number(x.qty) > 0).map((x) => ({ item: x.item.trim(), hsn: x.hsn.trim(), qty: Number(x.qty), unit: x.unit.trim() || "pcs", rate: Number(x.rate) || 0 }));
    const b = { partyId: f.partyId, workType: f.workType, sentM: Number(f.sentM), receivedM: Number(f.receivedM) || 0, dueDate: f.dueDate || null, note: f.note, vehicleNo: f.vehicleNo.trim().toUpperCase(), extraItems, ...(!row ? { materialVariantId: mat.id || null, outputVariantId: out.id || null, godownId: mat.id ? godown || null : null } : {}) };
    try { if (row) await production.setJobWork(s.team.id, row.id, b); else await production.addJobWork(s.team.id, b); onSaved(); } catch (e) { setErr(errMsg(e)); } finally { setBusy(false); }
  };
  return (
    <Modal title={row ? `Edit ${row.number}` : "Send for job work"} onClose={onClose} footer={<><Btn kind="secondary" onClick={onClose}>Cancel</Btn><Btn busy={busy} onClick={() => void save()}>{row ? "Save" : "Send for job work"}</Btn></>}>
      {!row && (
        <>
          <p className="sub" style={{ margin: 0 }}>Start with what you send. Pick the material to take it out of stock now (it comes back if you cancel). Leave it as None to only keep a record.</p>
          <div className="fgrid">
            <VariantPick tid={s.team.id} label="Material sent" value={mat.id} current={mat.label} onChange={pickMat} />
            <VariantPick tid={s.team.id} label="Finished item" value={out.id} current={out.label} onChange={(id, label) => setOut({ id, label })} />
            {mat.id && <Sel label="Take stock from" value={godown} onChange={(e) => setGodown(e.target.value)}><option value="">Default godown</option>{godowns.map((g) => <option key={g.id} value={g.id}>{g.name}</option>)}</Sel>}
          </div>
          <Suggest label="Last time this material came back as:" options={sameMat.filter((h) => h.outputVariantId && h.outputVariantId !== out.id).map((h) => ({ text: h.outputLabel || "that item", onUse: () => setOut({ id: h.outputVariantId!, label: h.outputLabel ?? "" }) })).filter((o, i, all) => all.findIndex((x) => x.text === o.text) === i)} />
          <Suggest label="Sent before to:" options={sameMat.filter((h) => h.partyId !== f.partyId).map((h) => ({ text: `${h.party} (${h.workType})`, onUse: () => setF((x) => ({ ...x, partyId: h.partyId, workType: h.workType })) })).filter((o, i, all) => all.findIndex((x) => x.text === o.text) === i).slice(0, 3)} />
        </>
      )}
      {row && linked && <p className="sub" style={{ margin: 0 }}>Stock has moved for this job ({row.materialLabel}), so the quantity sent cannot be changed here. Use Receive goods for what comes back, or cancel the job and start again.</p>}
      <div className="fgrid">
        <PartyPicker label="Party" kind="vendor" value={partyName} onPick={(p) => { setPartyName(p.name); setF((x) => ({ ...x, partyId: p.id })); }} />
        <Input label="Work" list="jw-work" value={f.workType} maxLength={60} onChange={(e) => setF({ ...f, workType: e.target.value })} />
        <datalist id="jw-work">{WORK.map((w) => <option key={w} value={w} />)}</datalist>
        <Input label={`Sent (${mat.unit})`} type="number" min={0} step="any" inputMode="decimal" disabled={!!row && linked} value={f.sentM} onChange={(e) => setF({ ...f, sentM: e.target.value })} />
        {(!row || !linked) && <Input label={`Received (${mat.unit})`} type="number" min={0} step="any" inputMode="decimal" value={f.receivedM} disabled={!!mat.id} onChange={(e) => setF({ ...f, receivedM: e.target.value })} />}
        <Input label="Due" type="date" value={f.dueDate} onChange={(e) => setF({ ...f, dueDate: e.target.value })} />
        <Input label="Vehicle number (for the challan)" value={f.vehicleNo} maxLength={20} placeholder="GJ05AB1234" onChange={(e) => setF({ ...f, vehicleNo: e.target.value })} />
        <Input label="Note" value={f.note} maxLength={300} onChange={(e) => setF({ ...f, note: e.target.value })} />
      </div>
      <div style={{ marginTop: 12 }}>
        <p className="sub" style={{ margin: "0 0 6px" }}>More items on this challan (optional). Each one is printed with its own HSN, quantity and rate.</p>
        {extra.map((x, i) => (
          <div key={i} className="fgrid" style={{ marginBottom: 8 }}>
            <Input label={`Item ${i + 1}`} value={x.item} maxLength={80} onChange={(e) => setX(i, "item", e.target.value)} />
            <Input label="HSN" value={x.hsn} maxLength={8} inputMode="numeric" onChange={(e) => setX(i, "hsn", e.target.value.replace(/\D/g, ""))} />
            <Input label="Qty" type="number" min={0} step="any" inputMode="decimal" value={x.qty} onChange={(e) => setX(i, "qty", e.target.value)} />
            <Input label="Unit" value={x.unit} maxLength={12} onChange={(e) => setX(i, "unit", e.target.value)} />
            <Input label="Rate (₹)" type="number" min={0} step="any" inputMode="decimal" value={x.rate} onChange={(e) => setX(i, "rate", e.target.value)} />
            <p style={{ margin: 0 }}><Btn kind="secondary" onClick={() => setExtra((xs) => xs.filter((_, j) => j !== i))}>Remove item {i + 1}</Btn></p>
          </div>
        ))}
        {extra.length < 30 && <Btn kind="secondary" onClick={() => setExtra((xs) => [...xs, { item: "", hsn: "", qty: "", unit: "pcs", rate: "" }])}>Add an item</Btn>}
      </div>
      <Err>{err}</Err>
    </Modal>
  );
}

/** Goods sent to job workers, what came back and what is still with them, with the job charge, GST and TDS: the figures for the quarterly ITC-04 return. */
function Itc04Report() {
  const s = useSession();
  const now = new Date(), q0 = new Date(now.getFullYear(), Math.floor(now.getMonth() / 3) * 3, 1);
  const iso = (d: Date) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
  const [from, setFrom] = useState(iso(q0)), [to, setTo] = useState(iso(now));
  const { data, error } = useLoad(() => production.itc04(s.team.id, from, to), [s.team.id, from, to]);
  const rows = data ?? [];
  const tot = (k: "charge" | "gst" | "tds") => rows.reduce((a, r) => a + r[k], 0);
  return (
    <>
      <Err>{error}</Err>
      <div className="fgrid"><Input label="Sent from" type="date" value={from} onChange={(e) => setFrom(e.target.value)} /><Input label="Sent to" type="date" value={to} onChange={(e) => setTo(e.target.value)} /></div>
      {rows.length === 0 ? <Card><Empty>No goods sent to job workers in this period.</Empty></Card> : (
        <Card title="Goods with job workers" sub="Inputs sent out must come back within 1 year, or the sender owes tax on them." action={<ExportPrint local onExport={() => exportRows("itc-04.csv", ["Job", "Date", "Job worker", "GSTIN", "Work", "HSN", "Unit", "Sent", "Received", "Returned", "Wastage", "Still with party", "Job charge", "GST", "TDS"], rows.map((r) => [r.number, r.date, r.party, r.gstin, r.workType, r.hsn, r.unit, r.sent, r.received, r.returned, r.wastage, r.balance, r.charge, r.gst, r.tds]))} />}>
          <Tbl min={980} head={[{ label: "Job" }, { label: "Job worker" }, { label: "HSN" }, { label: "Sent", right: true }, { label: "Received", right: true }, { label: "Returned", right: true }, { label: "Wastage", right: true }, { label: "Still with party", right: true }, { label: "Job charge", right: true }, { label: "GST", right: true }, { label: "TDS", right: true }]}>
            {rows.map((r) => <tr key={r.id}><td className="b">{r.number}<small style={{ display: "block", color: "var(--mut)", fontWeight: 400 }}>{r.date}</small></td><td>{r.party}<small style={{ display: "block", color: "var(--mut)", fontWeight: 400 }}>{r.gstin || "No GSTIN"}</small></td><td>{r.hsn || "-"}</td>
              <td className="r">{fmtQty(r.sent)} {r.unit}</td><td className="r">{fmtQty(r.received)}</td><td className="r">{fmtQty(r.returned)}</td><td className="r">{fmtQty(r.wastage)}</td><td className="r">{fmtQty(r.balance)}{r.overYear ? " (over 1 year)" : ""}</td><td className="r">{rs(r.charge)}</td><td className="r">{rs(r.gst)}</td><td className="r">{rs(r.tds)}</td></tr>)}
            <tr><td className="b" colSpan={8}>Total</td><td className="r b">{rs(tot("charge"))}</td><td className="r b">{rs(tot("gst"))}</td><td className="r b">{rs(tot("tds"))}</td></tr>
          </Tbl>
        </Card>)}
    </>
  );
}

function ReceiveForm({ row, onClose, onSaved }: { row: JobWorkRow; onClose: () => void; onSaved: () => void }) {
  const s = useSession();
  const [f, setF] = useState({ receivedM: "", wastageM: "", pieces: "", returnedQty: "", jobCharge: "", sac: "9988", gstPct: "5", tdsPct: "0" });
  const [err, setErr] = useState<string>(), [busy, setBusy] = useState(false);
  const linked = row.issuedQty > 0, u = row.materialUnit || "m", ou = row.outputUnit || "pcs";
  /** Dyeing and printing: the same cloth comes back in the same unit, so one number is both what arrived and what goes into stock. */
  const sameUnit = linked && !!row.outputVariantId && ou === u;
  const save = async () => {
    setBusy(true); setErr(undefined);
    try { await production.receiveJobWork(s.team.id, row.id, { receivedM: Number(f.receivedM) || 0, wastageM: Number(f.wastageM) || 0, pieces: sameUnit ? roundQty(Number(f.receivedM)) || 0 : roundQty(Number(f.pieces)) || 0, returnedQty: roundQty(Number(f.returnedQty)) || 0, jobCharge: Number(f.jobCharge) || 0, sac: f.sac.trim() || "9988", gstPct: Number(f.gstPct) || 0, tdsPct: Number(f.tdsPct) || 0 }); onSaved(); } catch (e) { setErr(errMsg(e)); } finally { setBusy(false); }
  };
  return (
    <Modal title={`Receive goods, ${row.number}`} onClose={onClose} footer={<><Btn kind="secondary" onClick={onClose}>Cancel</Btn><Btn busy={busy} onClick={() => void save()}>Save</Btn></>}>
      <p className="sub" style={{ margin: 0 }}>{row.party}: sent {fmtQty(row.sentM)} {u}, received {fmtQty(row.receivedM)} {u} so far{row.wastageM > 0 ? `, wastage ${fmtQty(row.wastageM)} ${u}` : ""}{row.jobCharge > 0 ? `, job charge so far ${row.jobCharge}` : ""}.</p>
      <div className="fgrid">
        <Input label={`Received now (${u})`} type="number" min={0} step="any" inputMode="decimal" value={f.receivedM} onChange={(e) => setF({ ...f, receivedM: e.target.value })} />
        <Input label={`Wastage (${u})`} type="number" min={0} step="any" inputMode="decimal" value={f.wastageM} onChange={(e) => setF({ ...f, wastageM: e.target.value })} />
        {linked && !sameUnit && <Input label={`Finished quantity (${ou})${row.outputLabel ? `, ${row.outputLabel}` : ""}`} type="number" min={0} step="any" inputMode="decimal" value={f.pieces} disabled={!row.outputVariantId} onChange={(e) => setF({ ...f, pieces: e.target.value })} />}
        {linked && <Input label={`Leftover material returned (${u})`} type="number" min={0} step="any" inputMode="decimal" value={f.returnedQty} onChange={(e) => setF({ ...f, returnedQty: e.target.value })} />}
        <Input label="Job charge for this lot (before GST)" type="number" min={0} step="0.01" value={f.jobCharge} onChange={(e) => setF({ ...f, jobCharge: e.target.value })} />
        <Input label="SAC" inputMode="numeric" maxLength={8} value={f.sac} onChange={(e) => setF({ ...f, sac: e.target.value.replace(/\D/g, "") })} hint="9988 for job work on others' goods" />
        <Sel label="GST on the charge" value={f.gstPct} onChange={(e) => setF({ ...f, gstPct: e.target.value })}><option value="0">No GST</option><option value="5">5% (textile job work)</option><option value="12">12%</option><option value="18">18%</option></Sel>
        <Sel label="TDS (194C)" value={f.tdsPct} onChange={(e) => setF({ ...f, tdsPct: e.target.value })}><option value="0">None</option><option value="1">1% (individual)</option><option value="2">2% (company)</option></Sel>
      </div>
      {Number(f.jobCharge) > 0 && <p className="sub" style={{ margin: 0 }}>You will owe the vendor {rs((Number(f.jobCharge) || 0) * (1 + (Number(f.gstPct) || 0) / 100 - (Number(f.tdsPct) || 0) / 100))}: charge + GST - TDS.</p>}
      {linked && <p className="sub" style={{ margin: 0 }}>{sameUnit ? `What you receive goes into stock as ${row.outputLabel}. ` : ""}Finished goods and leftover go into the godown the material came from.</p>}
      <Err>{err}</Err>
    </Modal>
  );
}
