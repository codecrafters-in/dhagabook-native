"use client";
import { ArchiveRows, useArchive } from "../../components/archive-list";
import { toArchive } from "../../lib/archive-words";
import { useRouter } from "next/navigation";
import { useMemo, useState } from "react";
import { fmtQty, type JobWorkRow } from "@dhagabook/shared";
import { Btn, Card, Chip, Empty, Input, PageHead, TabsBar, Tbl, ListSkel, ListToolbar } from "../../components/ds";
import { production } from "../../lib/ext-api";
import { useSession } from "../session";
import { fmtDay } from "../../components/sales-bits";
import { todayIso } from "../../lib/dates";
import { JobForm, ReceiveForm } from "./forms";
import { CheckAll, CheckRow, Err, ExportPrint, FSel, ReasonDialog, RowMenu, OpenName, openOnClick, rs, errMsg, exportRows, useLoad, useSelection } from "../_ext/ui";

type Tab = "with" | "late" | "received" | "all" | "itc04";
const isLate = (r: JobWorkRow) => !!r.dueDate && r.dueDate < todayIso() && (r.status === "with_party" || r.status === "part");
const TONE = { with_party: "yellow", part: "blue", received: "green", cancelled: "grey" } as const;
const LABEL = { with_party: "With party", part: "Part received", received: "Received", cancelled: "Cancelled" } as const;

export default function JobWork() {
  const s = useSession(), router = useRouter();
  const { data, error, reload } = useLoad(() => production.jobWorks(s.team.id), [s.team.id]);
  const [tab, setTab] = useState<Tab>("with"), [q, setQ] = useState(""), [party, setParty] = useState(""), [work, setWork] = useState("");
  const { sel, toggle, all, clear } = useSelection();
  const [edit, setEdit] = useState<JobWorkRow | "new" | null>(null), [recv, setRecv] = useState<JobWorkRow | null>(null), [drop, setDrop] = useState<{ row: JobWorkRow; mode: "cancel" | "delete" } | null>(null), [bulk, setBulk] = useState<{ rows: JobWorkRow[]; mode: "cancel" | "delete" } | null>(null);
  const rows = data ?? [];
  const shown = useMemo(() => rows.filter((r) => (tab === "all" || (tab === "late" ? isLate(r) : tab === "with" ? r.status === "with_party" || r.status === "part" : r.status === "received")) && (!party || r.party === party) && (!work || r.workType === work) && (!q || `${r.number} ${r.party} ${r.planNumber ?? ""}`.toLowerCase().includes(q.toLowerCase()))), [rows, tab, party, work, q]);
  const picked = shown.filter((r) => sel.has(r.id));
  const arc = useArchive("job_work", reload);
  return (
    <>
      <PageHead title="Job work" sub="Fabric sent out for dyeing, printing or embroidery" primary={{ label: "Send for job work", onClick: () => router.push("/app/job-work/new"), hidden: !s.can("production", "create") }} />
      <Err>{error}</Err>
      <TabsBar items={[{ id: "with", label: "With party" }, { id: "late", label: `Overdue${rows.filter(isLate).length ? ` (${rows.filter(isLate).length})` : ""}` }, { id: "received", label: "Received" }, { id: "all", label: "All" }, { id: "itc04", label: "ITC-04 report" }]} value={tab} onChange={(v) => setTab(v as Tab)} />
      {tab === "itc04" ? <Itc04Report /> : <>
      <ListToolbar archive={arc} search={{ value: q, onChange: setQ, placeholder: "Search job or party" }} active={(party ? 1 : 0) + (work ? 1 : 0)}
        filters={<>
          <FSel label="Party" value={party} onChange={setParty} options={[{ v: "", label: "All parties" }, ...[...new Set(rows.map((r) => r.party))].sort().map((p) => ({ v: p, label: p }))]} />
          
          <FSel label="Work type" value={work} onChange={setWork} options={[{ v: "", label: "All work types" }, ...[...new Set(rows.map((r) => r.workType))].sort().map((p) => ({ v: p, label: p }))]} />
        </>}
        actions={picked.length > 0 ? (
          <>
            <b className="ltb-n">{picked.length} selected</b>
            {s.can("production", "edit") && picked.length === 1 && <Btn kind="secondary" onClick={() => router.push(`/app/job-work/${picked[0]!.id}`)}>Open</Btn>}
            {s.can("production", "edit") && picked.some((r) => r.status !== "cancelled") && <Btn kind="secondary" onClick={() => setBulk({ rows: picked.filter((r) => r.status !== "cancelled"), mode: "cancel" })}>Cancel</Btn>}
            <Btn kind="secondary" onClick={() => exportRows("job-work.csv", ["Job", "Party", "Work", "Sent", "Received", "Wastage", "With party now", "Job charge", "Unit", "Due", "Status"], picked.map((r) => [r.number, r.party, r.workType, r.sentM, r.receivedM, r.wastageM, r.balanceM, r.jobCharge, r.materialUnit || "m", r.dueDate ?? "", LABEL[r.status]]))}>Download</Btn>
            {s.can("production", "delete") && <Btn kind="danger" onClick={() => setBulk({ rows: picked, mode: "delete" })}>Delete</Btn>}
            <Btn kind="secondary" onClick={clear}>Clear</Btn>
          </>
        ) : <ExportPrint onExport={() => exportRows("job-work.csv", ["Job", "Party", "Work", "Sent", "Received", "Wastage", "With party now", "Job charge", "Unit", "Due", "Status"], shown.map((r) => [r.number, r.party, r.workType, r.sentM, r.receivedM, r.wastageM, r.balanceM, r.jobCharge, r.materialUnit || "m", r.dueDate ?? "", LABEL[r.status]]))} />} />
      {arc.on ? <ArchiveRows a={arc} q={q} /> : <>
      {!data && !error ? <ListSkel cols={[4,12,20,14,10,10,12,12]} /> : shown.length === 0 ? <Card><Empty icon="truck" add={{ label: "Send goods for job work", onClick: () => router.push("/app/job-work/new"), hidden: !!(q || party || work) || !s.can("production", "create") }}>{q || party || work ? "Nothing matches these filters." : "No job work here yet."}</Empty></Card> : (
        <Tbl cards min={1040} head={[{ label: <CheckAll ids={shown.map((r) => r.id)} sel={sel} all={all} />, w: 44 }, { label: "Job" }, { label: "Party" }, { label: "Work" }, { label: "Sent", right: true }, { label: "Received", right: true }, { label: "With party now", right: true }, { label: "Job charge", right: true }, { label: "Due" }, { label: "Status" }, { label: <span className="sr">Actions</span>, w: 56 }]}>
          {shown.map((r) => (
            <tr key={r.id} className={`clk${sel.has(r.id) ? " sel" : ""}`} onClick={openOnClick(() => router.push(`/app/job-work/${r.id}`))}>
              <td><CheckRow id={r.id} sel={sel} toggle={toggle} /></td><td className="b"><OpenName open={() => router.push(`/app/job-work/${r.id}`)}>{r.number}</OpenName>{r.planNumber && <small style={{ display: "block", color: "var(--muted)", fontWeight: 400 }}>for {r.planNumber}</small>}</td><td>{r.party}</td><td>{r.workType}</td><td className="r">{fmtQty(r.sentM)} {r.materialUnit || "m"}</td><td className="r">{fmtQty(r.receivedM)} {r.materialUnit || "m"}</td><td className="r">{r.status === "cancelled" ? "" : <span className={r.balanceM < 0 ? "neg" : undefined}>{fmtQty(r.balanceM)} {r.materialUnit || "m"}</span>}{r.wastageM > 0 && <small style={{ display: "block", color: "var(--muted)" }}>wastage {fmtQty(r.wastageM)} ({Math.round((r.wastageM / (r.sentM || 1)) * 100)}%)</small>}</td><td className="r">{r.jobCharge > 0 ? rs(r.jobCharge) : ""}</td><td>{r.dueDate ? fmtDay(r.dueDate, true) : ""}{isLate(r) && <small style={{ display: "block", color: "var(--danger, #b42318)" }}>Overdue</small>}</td>
              <td><Chip tone={TONE[r.status]}>{LABEL[r.status]}</Chip></td>
              <td className="r"><RowMenu items={[
                { label: "Open", onClick: () => router.push(`/app/job-work/${r.id}`) },
                { label: "Print challan", onClick: () => window.open(`/app/job-work/${r.id}/print`, "_blank") },
                ...(s.can("production", "edit") && r.status !== "cancelled" ? [{ label: r.planId && r.balanceM <= 0 ? "Add a job charge" : "Receive goods", onClick: () => setRecv(r) }, { label: r.issuedQty > 0 || r.planId ? "Edit details" : "Edit or receive", onClick: () => setEdit(r) }, { label: "Cancel", danger: true, onClick: () => setDrop({ row: r, mode: "cancel" }) }] : []),
                ...(s.can("production", "delete") ? [{ label: "Delete", danger: true, onClick: () => setDrop({ row: r, mode: "delete" }) }] : [])]} /></td>
            </tr>
          ))}
        </Tbl>
      )}
      </>}
      </>}
      {recv && <ReceiveForm row={recv} onClose={() => setRecv(null)} onSaved={() => { setRecv(null); void reload(); }} />}
      {bulk && <ReasonDialog title={`${bulk.mode === "cancel" ? "Cancel" : "Delete"} ${bulk.rows.length} job work${bulk.rows.length === 1 ? "" : "s"}`} action={bulk.mode === "cancel" ? "Cancel job work" : "Delete"} text={bulk.mode === "cancel" ? "They stay in the list as Cancelled. Material sent goes back into stock." : toArchive("Material sent goes back into stock.", bulk.rows.length > 1)} onClose={() => setBulk(null)}
        onConfirm={async (reason) => { const bad: string[] = []; for (const r of bulk.rows) { try { await (bulk.mode === "cancel" ? production.cancelJobWork(s.team.id, r.id, reason) : production.deleteJobWork(s.team.id, r.id, reason)); } catch (e) { bad.push(`${r.number}: ${errMsg(e)}`); } } clear(); void reload(); if (bad.length) { setBulk({ ...bulk, rows: bulk.rows.filter((r) => bad.some((x) => x.startsWith(`${r.number}:`))) }); throw new Error(bad.join(" · ")); } setBulk(null); }} />}
      {drop && <ReasonDialog title={`${drop.mode === "cancel" ? "Cancel" : "Delete"} ${drop.row.number}`} action={drop.mode === "cancel" ? "Cancel job work" : "Delete"} text={`${drop.mode === "cancel" ? "The job work stays in the list as Cancelled." : toArchive()}${drop.row.issuedQty > 0 ? " The material sent and anything received go back to the godown ledger." : ""}`} onClose={() => setDrop(null)}
        onConfirm={async (reason) => { await (drop.mode === "cancel" ? production.cancelJobWork(s.team.id, drop.row.id, reason) : production.deleteJobWork(s.team.id, drop.row.id, reason)); setDrop(null); void reload(); }} />}
      {edit && <JobForm row={edit === "new" ? undefined : edit} history={rows} onClose={() => setEdit(null)} onSaved={() => { setEdit(null); void reload(); }} />}
    </>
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
            {rows.map((r) => <tr key={r.id}><td className="b">{r.number}<small style={{ display: "block", color: "var(--mut)", fontWeight: 400 }}>{r.date}</small></td><td>{r.party}<small style={{ display: "block", color: "var(--mut)", fontWeight: 400 }}>{r.gstin || "No GSTIN"}</small></td><td>{r.hsn || "–"}</td>
              <td className="r">{fmtQty(r.sent)} {r.unit}</td><td className="r">{fmtQty(r.received)}</td><td className="r">{fmtQty(r.returned)}</td><td className="r">{fmtQty(r.wastage)}</td><td className="r">{fmtQty(r.balance)}{r.overYear ? " (over 1 year)" : ""}</td><td className="r">{rs(r.charge)}</td><td className="r">{rs(r.gst)}</td><td className="r">{rs(r.tds)}</td></tr>)}
            <tr><td className="b" colSpan={8}>Total</td><td className="r b">{rs(tot("charge"))}</td><td className="r b">{rs(tot("gst"))}</td><td className="r b">{rs(tot("tds"))}</td></tr>
          </Tbl>
        </Card>)}
    </>
  );
}

