"use client";
import Link from "next/link";
import { useParams, useRouter } from "next/navigation";
import { useState } from "react";
import { Btn, Card, Chip, Empty, Kpi, PageHead, Tbl } from "../../../components/ds";
import { production } from "../../../lib/ext-api";
import { useSession } from "../../session";
import { Err, ReasonDialog, dmy, errMsg, useLoad } from "../../_ext/ui";
import { OrderForm } from "../order-form";

const STEPS = [["planned", "Planned"], ["in_progress", "Making"], ["done", "Done"]] as const;
const TONE = { planned: "blue", in_progress: "yellow", done: "green", cancelled: "grey" } as const;
const LABEL = { planned: "Planned", in_progress: "Making", done: "Done", cancelled: "Cancelled" } as const;

/** One production order: what is being made, what it needs, and the next step. */
export default function Order() {
  const s = useSession(), router = useRouter(), { id } = useParams<{ id: string }>();
  const { data: d, error, reload } = useLoad(() => production.plan(s.team.id, id), [s.team.id, id]);
  const [err, setErr] = useState<string>(), [busy, setBusy] = useState(false), [edit, setEdit] = useState(false), [drop, setDrop] = useState<"cancel" | "delete" | null>(null);
  const can = s.can("production", "edit");
  const p = d?.plan;
  const step = async (status: string) => { setBusy(true); setErr(undefined); try { await production.setPlan(s.team.id, id, { status }); await reload(); } catch (e) { setErr(errMsg(e)); } finally { setBusy(false); } };
  const short = d?.components.filter((c) => c.short) ?? [];
  const start = () => { if (short.length && !window.confirm(`Not enough ${short.map((c) => c.name).join(", ")} in stock. Start anyway?`)) return; void step("in_progress"); };
  const primary = !p || !can ? undefined : p.status === "planned" ? { label: "Start making", icon: "check" as const, onClick: start, busy } : p.status === "in_progress" ? { label: "Mark done", icon: "check" as const, onClick: () => void step("done"), busy } : undefined;
  const reopen = p?.status === "done" ? [{ label: "Reopen (put stock back)", onClick: () => void step("planned") }] : p?.status === "in_progress" ? [{ label: "Back to planned (put material back)", onClick: () => void step("planned") }] : p?.status === "cancelled" ? [{ label: "Reopen", onClick: () => void step("planned") }] : [];
  const stepNo = p ? STEPS.findIndex(([k]) => k === p.status) : -1;
  return (
    <>
      <PageHead title={p ? `${p.number} · ${p.item}` : "Production"} sub={p ? `Make ${p.qty} ${d!.unit}${p.dueDate ? ` · needed by ${dmy(p.dueDate)}` : ""}` : undefined} crumbs={[{ href: "/app/production-plan", label: "Production" }, { label: p?.number ?? "Order" }]} primary={primary}
        more={can && p ? [...(p.status === "planned" || (!p.outputVariantId && p.status === "in_progress") ? [{ label: "Change", onClick: () => setEdit(true) }] : []), ...reopen, ...(p.status !== "cancelled" && p.status !== "done" ? [{ label: "Cancel order", danger: true, onClick: () => setDrop("cancel") }] : []), ...(s.can("production", "delete") ? [{ label: "Delete", danger: true, onClick: () => setDrop("delete") }] : [])] : []} />
      <Err>{error ?? err}</Err>
      {p && (
        <>
          <div className="steps" role="list" aria-label="Progress" style={{ display: "flex", gap: 8, flexWrap: "wrap", margin: "0 0 14px" }}>
            {p.status === "cancelled" ? <Chip tone="grey">Cancelled{p.cancelReason ? `: ${p.cancelReason}` : ""}</Chip> : STEPS.map(([k, l], i) => <Chip key={k} tone={i < stepNo ? "green" : i === stepNo ? TONE[p.status] : "grey"}>{i < stepNo ? "✓ " : `${i + 1}. `}{l}</Chip>)}
          </div>
          <div className="kpis">
            <Kpi tone={p.status === "cancelled" ? "orange" : TONE[p.status]} label="Status" value={LABEL[p.status]} note={p.status === "planned" ? "Not started" : p.status === "in_progress" ? "Material is out of stock" : p.status === "done" ? "Stock updated" : ""} />
            {p.salesOrderId && <Kpi tone="purple" label="For sales order" value={<Link href={`/app/sales-orders/${p.salesOrderId}`} className="lnk">{p.orderNumber}</Link>} note={p.customer} />}
            <Kpi tone="blue" label="To make" value={`${p.qty} ${d!.unit}`} note={p.bom ? `from ${p.bom}` : "no bill of materials"} />
            {d!.canMake !== null && <Kpi tone={d!.canMake >= p.qty ? "green" : "red"} label="Can make now" value={d!.canMake} note={d!.canMake >= p.qty ? "Enough material" : `Short for ${p.qty - d!.canMake}`} />}
          </div>
          {!p.outputVariantId && p.status !== "done" && p.status !== "cancelled" && can && <p className="warnbox" role="note">This order is not linked to a product in your stock, so stock will not go up when it is done. <button type="button" className="lnk" onClick={() => setEdit(true)}>Link a product</button></p>}
          {(d!.purchaseOrders?.length ?? 0) > 0 && <p className="okbox" role="status" style={{ padding: "10px 14px", borderRadius: 12, background: "var(--g-t)", margin: "0 0 12px" }}>Purchase order made for the short material: {d!.purchaseOrders.map((o, i) => <span key={o.id}>{i > 0 && ", "}<Link href={`/app/purchase-orders/${o.id}`} className="lnk">{o.number}</Link> ({o.party}, {o.status === "draft" ? "draft: open it and send it" : o.status.replace("_", " ")})</span>)}.</p>}
          {short.length > 0 && p.status === "planned" && <p className="warnbox" role="note">Not enough: {short.map((c) => `${c.name} (need ${c.need}, have ${c.have ?? 0})`).join(", ")}. {(d!.purchaseOrders?.length ?? 0) > 0 ? "Receive the purchase order, or lower the quantity, before you start." : "Buy it or lower the quantity before you start."}</p>}
          {d!.steps.length > 0 && (
            <Card title="Steps" sub="Each step is done in its own section. The next step opens when the one before is done. Finishing the last step finishes the order.">
              <div className="sl-rows">
                {d!.steps.map((w) => (
                  <div className="tr dv-link" key={w.id}>
                    <span><b>{w.seq}. {w.name}</b><span className="sub">{w.workCenter || "No section"}{w.status === "done" ? `${w.doneBy ? ` · by ${w.doneBy}` : ""}` : ""}</span></span>
                    <Chip tone={w.status === "done" ? "green" : w.status === "in_progress" ? "yellow" : w.status === "ready" ? "blue" : "grey"}>{w.status === "done" ? "Done" : w.status === "in_progress" ? "Doing" : w.status === "ready" ? "Ready" : "Waiting"}</Chip>
                  </div>
                ))}
              </div>
              <p className="sub" style={{ margin: "8px 0 0" }}><Link href="/app/shop-floor" className="lnk">Open the Shop floor</Link> to start and finish steps.</p>
            </Card>)}
          <Card title="Materials" sub={d!.started ? "These were taken out of stock when you started." : "What this order needs, and what you have in stock."}>
            {d!.components.length === 0 ? <Empty>{p.bom ? "This bill of materials has no components." : "No bill of materials, so no material is counted. Change the order to add one."}</Empty> : (
              <Tbl cards compact={{ t: "Material", a: "Needed", p: "Stock" }} min={460} head={[{ label: "Material" }, { label: "Needed", right: true }, { label: d!.started ? "" : "In stock", right: true }, { label: "" }]}>
                {d!.components.map((c, i) => <tr key={i}><td className="b">{c.name}</td><td className="r">{c.need} {c.unit}</td><td className="r">{d!.started ? "" : c.have === null ? "" : `${c.have} ${c.unit}`}</td>
                  <td>{d!.started ? <Chip tone="grey">Used</Chip> : c.have === null ? <Chip tone="grey">Not counted</Chip> : c.short ? <Chip tone="red">Short by {Math.round((c.need - c.have) * 1000) / 1000}</Chip> : <Chip tone="green">Ready</Chip>}</td></tr>)}
              </Tbl>
            )}
          </Card>
          {p.status === "done" && p.salesOrderId && <p className="okbox" role="status" style={{ padding: "10px 14px", borderRadius: 12, background: "var(--g-t)", margin: "0 0 12px" }}>Ready. {p.item} is in stock now. <Link href={`/app/sales-orders/${p.salesOrderId}`} className="lnk">Open {p.orderNumber} to invoice and deliver</Link>.</p>}
          <Card title="What happens">
            <p style={{ margin: 0 }}><b>Start making</b> takes the materials out of stock. <b>Mark done</b> adds {p.qty} {d!.unit} of {p.item} to stock{d!.godown ? ` in ${d!.godown}` : ""}. Going back puts everything as it was.</p>
            {p.note && <p className="sub" style={{ margin: "8px 0 0" }}>{p.note}</p>}
          </Card>
          {primary && <div className="stack" style={{ marginTop: 12 }}><Btn busy={busy} onClick={primary.onClick}>{primary.label}</Btn></div>}
        </>
      )}
      {edit && p && <OrderForm row={p} onClose={() => setEdit(false)} onSaved={() => { setEdit(false); void reload(); }} />}
      {drop && p && <ReasonDialog title={`${drop === "cancel" ? "Cancel" : "Delete"} ${p.number}`} action={drop === "cancel" ? "Cancel order" : "Delete"} text={drop === "cancel" ? "The order stays in the list as Cancelled and any stock it moved is put back." : "The order is removed and any stock it moved is put back."} onClose={() => setDrop(null)}
        onConfirm={async (reason) => { await (drop === "cancel" ? production.cancelPlan(s.team.id, p.id, reason) : production.deletePlan(s.team.id, p.id, reason)); if (drop === "delete") router.push("/app/production-plan"); else { setDrop(null); void reload(); } }} />}
    </>
  );
}
