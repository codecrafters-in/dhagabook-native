"use client";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useMemo, useState } from "react";
import { type PlanRow, type PlanSuggestion } from "@dhagabook/shared";
import { Btn, Card, Chip, Empty, Kpi, PageHead, TabsBar, Tbl, ListSkel, ListToolbar } from "../../components/ds";
import { production } from "../../lib/ext-api";
import { useSession } from "../session";
import { CheckAll, CheckRow, Err, ExportPrint, ReasonDialog, RowMenu, OpenName, openOnClick, dm, errMsg, exportRows, useLoad, useSelection } from "../_ext/ui";
import { OrderForm } from "./order-form";

type Tab = "open" | "done" | "all";
const TONE = { planned: "blue", in_progress: "yellow", done: "green", cancelled: "grey" } as const;
const LABEL = { planned: "Planned", in_progress: "In progress", done: "Done", cancelled: "Cancelled" } as const;

export default function ProductionPlan() {
  const s = useSession(), router = useRouter();
  const { data, error, reload } = useLoad(() => production.plans(s.team.id), [s.team.id]);
  const bomList = useLoad(() => production.boms(s.team.id), [s.team.id]);
  const unlinked = (bomList.data ?? []).filter((b) => b.active && !b.outputVariantId).length;
  const sug = useLoad(() => production.suggestions(s.team.id), [s.team.id]);
  const [tab, setTab] = useState<Tab>("open"), [q, setQ] = useState(""), [seed, setSeed] = useState<PlanSuggestion | null>(null), [fromUrl, setFromUrl] = useState<{ variantId: string; item: string } | null>(null);
  /** Arriving from a bill of materials (Start production, or just made): the form opens for that product. */
  useEffect(() => { const q = new URLSearchParams(window.location.search), id = q.get("new"); if (id && s.can("production", "create")) { setFromUrl({ variantId: id, item: q.get("label") ?? "" }); setCreating(true); window.history.replaceState(null, "", "/app/production-plan"); } }, [s]);
  const { sel, toggle, all } = useSelection();
  const [creating, setCreating] = useState(false), [drop, setDrop] = useState<{ row: PlanRow; mode: "cancel" | "delete" } | null>(null), [msg, setMsg] = useState<string>();
  const setStatus = (r: PlanRow, status: string) => { setMsg(undefined); void production.setPlan(s.team.id, r.id, { status }).then(reload, (e) => setMsg(errMsg(e))); };
  const rows = data ?? [];
  const shown = useMemo(() => rows.filter((r) => (tab === "all" || (tab === "open" ? r.status === "planned" || r.status === "in_progress" : r.status === "done")) && (!q || `${r.number} ${r.item}`.toLowerCase().includes(q.toLowerCase()))), [rows, tab, q]);
  const n = (st: string) => rows.filter((r) => r.status === st).length;
  return (
    <>
      <PageHead title="Production" sub="What you are making, what it needs and where it stands" primary={{ label: "New production", onClick: () => setCreating(true), hidden: !s.can("production", "create") }} />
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
                {s.can("production", "create") && <Btn kind="secondary" onClick={() => { setSeed(x); setCreating(true); }}>Make</Btn>}
              </div>
            ))}
          </div>
        </Card>)}
      <TabsBar items={[{ id: "open", label: "Open" }, { id: "done", label: "Done" }, { id: "all", label: "All" }]} value={tab} onChange={(v) => setTab(v as Tab)} />
      <ListToolbar search={{ value: q, onChange: setQ, placeholder: "Search order or item" }} active={0}
        actions={<ExportPrint onExport={() => exportRows("production-plan.csv", ["Plan", "Item", "Bill of materials", "Quantity", "Start", "Due", "Status"], shown.map((r) => [r.number, r.item, r.bom, r.qty, r.startDate ?? "", r.dueDate ?? "", LABEL[r.status]]))} />} />
      {!data && !error ? <ListSkel cols={[4,12,22,18,10,12,12]} /> : shown.length === 0 ? <Card><Empty>No production plans here yet.</Empty></Card> : (
        <Tbl cards compact={{ t: "Item", a: "Quantity", s: "Plan", d: "Due", p: "Status" }} min={820} head={[{ label: <CheckAll ids={shown.map((r) => r.id)} sel={sel} all={all} />, w: 44 }, { label: "Order" }, { label: "Item" }, { label: "Bill of materials" }, { label: "Quantity", right: true }, { label: "Start" }, { label: "Due" }, { label: "Status" }, { label: <span className="sr">Actions</span>, w: 56 }]}>
          {shown.map((r) => (
            <tr key={r.id} className={`clk${sel.has(r.id) ? " sel" : ""}`} onClick={openOnClick(() => router.push(`/app/production-plan/${r.id}`))}>
              <td><CheckRow id={r.id} sel={sel} toggle={toggle} /></td><td className="b"><OpenName open={() => router.push(`/app/production-plan/${r.id}`)}>{r.number}</OpenName></td><td>{r.item}{r.orderNumber && <span className="sub" style={{ display: "block" }}>For {r.orderNumber} · {r.customer}</span>}</td><td>{r.bom || "-"}</td><td className="r">{r.qty}</td><td>{dm(r.startDate)}</td><td>{dm(r.dueDate)}</td>
              <td><Chip tone={TONE[r.status]}>{LABEL[r.status]}</Chip>{r.status === "done" && !r.stockPosted && <Chip tone="yellow">Stock not updated</Chip>}</td>
              <td className="r"><RowMenu items={[
                ...(s.can("production", "edit") ? [{ label: "Open", onClick: () => router.push(`/app/production-plan/${r.id}`) }, ...(r.status === "planned" ? [{ label: "Start", onClick: () => setStatus(r, "in_progress") }] : []), ...(r.status === "planned" || r.status === "in_progress" ? [{ label: "Mark done", onClick: () => setStatus(r, "done") }] : []), ...(r.status === "done" ? [{ label: "Reopen", onClick: () => setStatus(r, "in_progress") }] : []), ...(r.status !== "cancelled" ? [{ label: "Cancel", danger: true, onClick: () => setDrop({ row: r, mode: "cancel" }) }] : [])] : []),
                ...(s.can("production", "delete") ? [{ label: "Delete", danger: true, onClick: () => setDrop({ row: r, mode: "delete" }) }] : [])]} /></td>
            </tr>
          ))}
        </Tbl>
      )}
      {drop && <ReasonDialog title={`${drop.mode === "cancel" ? "Cancel" : "Delete"} ${drop.row.number}`} action={drop.mode === "cancel" ? "Cancel plan" : "Delete"} text={`${drop.mode === "cancel" ? "The plan stays in the list as Cancelled." : "The plan is removed from the list."}${drop.row.stockPosted ? " Raw material used goes back to the godown and the finished goods come out again." : ""}`} onClose={() => setDrop(null)}
        onConfirm={async (reason) => { await (drop.mode === "cancel" ? production.cancelPlan(s.team.id, drop.row.id, reason) : production.deletePlan(s.team.id, drop.row.id, reason)); setDrop(null); void reload(); }} />}
      {creating && <OrderForm seed={seed ? { variantId: seed.variantId, item: seed.item, bomId: seed.bomId, qty: seed.suggestQty } : fromUrl ?? undefined} onClose={() => { setCreating(false); setSeed(null); setFromUrl(null); }} onSaved={(id) => { setCreating(false); setSeed(null); setFromUrl(null); router.push(`/app/production-plan/${id}`); }} />}
    </>
  );
}
