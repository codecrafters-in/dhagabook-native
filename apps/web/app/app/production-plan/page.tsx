"use client";
import { ArchiveRows, useArchive } from "../../components/archive-list";
import { toArchive } from "../../lib/archive-words";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useMemo, useState } from "react";
import { type PlanRow } from "@dhagabook/shared";
import { Btn, Card, Chip, Empty, Kpi, PageHead, TabsBar, Tbl, ListSkel, ListToolbar } from "../../components/ds";
import { production } from "../../lib/ext-api";
import { useLive } from "../../lib/live";
import { useSession } from "../session";
import { CheckAll, CheckRow, Err, ExportPrint, ReasonDialog, RowMenu, OpenName, openOnClick, dm, errMsg, exportRows, useLoad, useSelection } from "../_ext/ui";

type Tab = "open" | "done" | "all";
const TONE = { planned: "blue", in_progress: "yellow", done: "green", cancelled: "grey" } as const;
const LABEL = { planned: "Planned", in_progress: "In progress", done: "Done", cancelled: "Cancelled" } as const;

export default function ProductionPlan() {
  const s = useSession(), router = useRouter();
  const { data, error, reload } = useLoad(() => production.plans(s.team.id), [s.team.id]);
  useLive(reload, 10);
  const bomList = useLoad(() => production.boms(s.team.id), [s.team.id]);
  const unlinked = (bomList.data ?? []).filter((b) => b.active && !b.outputVariantId).length;
  const sug = useLoad(() => production.suggestions(s.team.id), [s.team.id]);
  const [tab, setTab] = useState<Tab>("open"), [q, setQ] = useState("");
  const { sel, toggle, all, clear } = useSelection();
  const [drop, setDrop] = useState<{ row: PlanRow; mode: "cancel" | "delete" } | null>(null), [bulk, setBulk] = useState<{ rows: PlanRow[]; mode: "cancel" | "delete" } | null>(null), [msg, setMsg] = useState<string>();
  const setStatus = (r: PlanRow, status: string) => { setMsg(undefined); void production.setPlan(s.team.id, r.id, { status }).then(reload, (e) => setMsg(errMsg(e))); };
  const rows = data ?? [];
  const shown = useMemo(() => rows.filter((r) => (tab === "all" || (tab === "open" ? r.status === "planned" || r.status === "in_progress" : r.status === "done")) && (!q || `${r.number} ${r.item}`.toLowerCase().includes(q.toLowerCase()))), [rows, tab, q]);
  const picked = shown.filter((r) => sel.has(r.id));
  const n = (st: string) => rows.filter((r) => r.status === st).length;
  const arc = useArchive("plan", reload);
  return (
    <>
      <PageHead title="Production" sub="What you are making, what it needs and where it stands" primary={{ label: "New production", onClick: () => router.push("/app/production-plan/new"), hidden: !s.can("production", "create") }} />
      <Err>{error ?? msg}</Err>
      <div className="kpis">
        <Kpi tone="blue" label="Planned" value={n("planned")} note="not started" />
        <Kpi tone="yellow" label="In progress" value={n("in_progress")} note="being made" />
        <Kpi tone="green" label="Done" value={n("done")} note="finished" />
        {(sug.data?.length ?? 0) > 0 && <Kpi tone="red" label="To make" value={sug.data!.length} note="out or low in stock" />}
      </div>
      {unlinked > 0 && <p className="sg-note" role="note">{unlinked} bill{unlinked === 1 ? "" : "s"} of materials {unlinked === 1 ? "is" : "are"} not linked to the product {unlinked === 1 ? "it makes" : "they make"}, so stock cannot be checked for {unlinked === 1 ? "it" : "them"}. <Link href="/app/bom">Open Bill of materials</Link> and choose the product to get suggestions.</p>}
      {(sug.data?.length ?? 0) > 0 && (
        <Card title="Suggested to make" sub="Products that are out of stock or low and have a bill of materials. Start one in a click.">
          <div className="sg-list">
            {sug.data!.map((x) => (
              <div key={x.bomId} className="sg-row">
                <div className="sg-main"><b>{x.item}</b><span className="sub">{x.reason === "out" ? "Out of stock" : `Low: ${x.onHand} left, alert at ${x.alertBelow}`}{x.openQty > 0 ? ` · ${x.openQty} already planned` : ""}</span>
                  <span className={`sg-mat${x.components.some((c) => c.short) ? " short" : ""}`}>{x.components.some((c) => c.short) ? `Short of ${x.components.filter((c) => c.short).map((c) => `${c.name} (need ${c.need}, have ${c.have})`).join(", ")}` : x.components.length ? "All materials in stock" : "No materials listed"}</span></div>
                <div className="sg-qty"><Chip tone={x.reason === "out" ? "red" : "yellow"}>{x.reason === "out" ? "Out" : "Low"}</Chip><b>Make {x.suggestQty}</b></div>
                {s.can("production", "create") && <Btn kind="secondary" onClick={() => router.push(`/app/production-plan/new?variant=${x.variantId}&label=${encodeURIComponent(x.item)}&bom=${x.bomId}&qty=${x.suggestQty}`)}>Make</Btn>}
              </div>
            ))}
          </div>
        </Card>)}
      <TabsBar items={[{ id: "open", label: "Open" }, { id: "done", label: "Done" }, { id: "all", label: "All" }]} value={tab} onChange={(v) => setTab(v as Tab)} />
      <ListToolbar archive={arc} search={{ value: q, onChange: setQ, placeholder: "Search order or item" }} active={0}
        actions={picked.length > 0 ? (
          <>
            <b className="ltb-n">{picked.length} selected</b>
            {s.can("production", "edit") && picked.length === 1 && <Btn kind="secondary" onClick={() => router.push(`/app/production-plan/${picked[0]!.id}`)}>Open</Btn>}
            {s.can("production", "edit") && picked.some((r) => r.status !== "cancelled" && r.status !== "done") && <Btn kind="secondary" onClick={() => setBulk({ rows: picked.filter((r) => r.status !== "cancelled" && r.status !== "done"), mode: "cancel" })}>Cancel</Btn>}
            <Btn kind="secondary" onClick={() => exportRows("production-plan.csv", ["Plan", "Item", "Bill of materials", "Quantity", "Start", "Due", "Status"], picked.map((r) => [r.number, r.item, r.bom, r.qty, r.startDate ?? "", r.dueDate ?? "", LABEL[r.status]]))}>Download</Btn>
            {s.can("production", "delete") && <Btn kind="danger" onClick={() => setBulk({ rows: picked, mode: "delete" })}>Delete</Btn>}
            <Btn kind="secondary" onClick={clear}>Clear</Btn>
          </>
        ) : <ExportPrint onExport={() => exportRows("production-plan.csv", ["Plan", "Item", "Bill of materials", "Quantity", "Start", "Due", "Status"], shown.map((r) => [r.number, r.item, r.bom, r.qty, r.startDate ?? "", r.dueDate ?? "", LABEL[r.status]]))} />} />
      {arc.on ? <ArchiveRows a={arc} q={q} /> : <>
      {!data && !error ? <ListSkel cols={[4,12,22,18,10,12,12]} /> : shown.length === 0 ? <Card><Empty icon="factory" add={{ label: "Start a production", onClick: () => router.push("/app/production-plan/new"), hidden: !!q || !s.can("production", "create") }}>{q ? "Nothing matches this search." : "No production orders here yet."}</Empty></Card> : (
        <Tbl cards compact={{ t: "Item", a: "Quantity", s: "Plan", d: "Due", p: "Status" }} min={820} head={[{ label: <CheckAll ids={shown.map((r) => r.id)} sel={sel} all={all} />, w: 44 }, { label: "Order" }, { label: "Item" }, { label: "Bill of materials" }, { label: "Quantity", right: true }, { label: "Start" }, { label: "Due" }, { label: "Status" }, { label: <span className="sr">Actions</span>, w: 56 }]}>
          {shown.map((r) => (
            <tr key={r.id} className={`clk${sel.has(r.id) ? " sel" : ""}`} onClick={openOnClick(() => router.push(`/app/production-plan/${r.id}`))}>
              <td><CheckRow id={r.id} sel={sel} toggle={toggle} /></td><td className="b"><OpenName open={() => router.push(`/app/production-plan/${r.id}`)}>{r.number}</OpenName></td><td>{r.item}{r.orderNumber && <span className="sub" style={{ display: "block" }}>For {r.orderNumber} · {r.customer}</span>}</td><td>{r.bom || "–"}</td><td className="r">{r.qty}</td><td>{dm(r.startDate)}</td><td>{dm(r.dueDate)}</td>
              <td><Chip tone={TONE[r.status]}>{LABEL[r.status]}</Chip>{r.step && <span className="sub" style={{ display: "block", marginTop: 4 }}>{r.step}</span>}{r.status === "done" && !r.stockPosted && <Chip tone="yellow">Stock not updated</Chip>}</td>
              <td className="r"><RowMenu items={[
                ...(s.can("production", "edit") ? [{ label: "Open", onClick: () => router.push(`/app/production-plan/${r.id}`) }, ...(r.status === "planned" && !r.step ? [{ label: "Start", onClick: () => setStatus(r, "in_progress") }] : []), ...((r.status === "planned" || r.status === "in_progress") && !r.step ? [{ label: "Mark done", onClick: () => setStatus(r, "done") }] : []), ...(r.status === "done" ? [{ label: "Reopen", onClick: () => setStatus(r, "in_progress") }] : []), ...(r.status !== "cancelled" ? [{ label: "Cancel", danger: true, onClick: () => setDrop({ row: r, mode: "cancel" }) }] : [])] : []),
                ...(s.can("production", "delete") ? [{ label: "Delete", danger: true, onClick: () => setDrop({ row: r, mode: "delete" }) }] : [])]} /></td>
            </tr>
          ))}
        </Tbl>
      )}
      </>}
      {bulk && <ReasonDialog title={`${bulk.mode === "cancel" ? "Cancel" : "Delete"} ${bulk.rows.length} production order${bulk.rows.length === 1 ? "" : "s"}`} action={bulk.mode === "cancel" ? "Cancel orders" : "Delete"} text={bulk.mode === "cancel" ? "They stay in the list as Cancelled. Material already used goes back to the godown." : toArchive("Material used goes back to the godown and finished goods come out again.", bulk.rows.length > 1)} onClose={() => setBulk(null)}
        onConfirm={async (reason) => { const bad: string[] = []; for (const r of bulk.rows) { try { await (bulk.mode === "cancel" ? production.cancelPlan(s.team.id, r.id, reason) : production.deletePlan(s.team.id, r.id, reason)); } catch (e) { bad.push(`${r.number}: ${errMsg(e)}`); } } clear(); void reload(); if (bad.length) { setBulk({ ...bulk, rows: bulk.rows.filter((r) => bad.some((x) => x.startsWith(`${r.number}:`))) }); throw new Error(bad.join(" · ")); } setBulk(null); }} />}
      {drop && <ReasonDialog title={`${drop.mode === "cancel" ? "Cancel" : "Delete"} ${drop.row.number}`} action={drop.mode === "cancel" ? "Cancel plan" : "Delete"} text={`${drop.mode === "cancel" ? "The plan stays in the list as Cancelled." : toArchive()}${drop.row.stockPosted ? " Raw material used goes back to the godown and the finished goods come out again." : ""}`} onClose={() => setDrop(null)}
        onConfirm={async (reason) => { await (drop.mode === "cancel" ? production.cancelPlan(s.team.id, drop.row.id, reason) : production.deletePlan(s.team.id, drop.row.id, reason)); setDrop(null); void reload(); }} />}
    </>
  );
}
