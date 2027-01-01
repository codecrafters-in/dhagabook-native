"use client";
import { toArchive } from "../../../lib/archive-words";
import Link from "next/link";
import { useParams, useRouter } from "next/navigation";
import { useState } from "react";
import type { WorkOrderRow } from "@dhagabook/shared";
import { Btn, Card, Chip, Empty, Kpi, PageHead, Tbl } from "../../../components/ds";
import { production } from "../../../lib/ext-api";
import { useLive } from "../../../lib/live";
import { useSession } from "../../session";
import { Err, ReasonDialog, dmy, errMsg, useLoad } from "../../_ext/ui";
import { OutsideButtons, OutsideJobs } from "../outside";
import { DoneDialog, STEP_TONE, StepButtons, StepEdit, StepNote, StepTime, stepLabel } from "../step-work";

const STEPS = [["planned", "Planned"], ["in_progress", "Making"], ["done", "Done"]] as const;
const TONE = { planned: "blue", in_progress: "yellow", done: "green", cancelled: "grey" } as const;
const LABEL = { planned: "Planned", in_progress: "Making", done: "Done", cancelled: "Cancelled" } as const;

/** One production order: what is being made, what it needs, and the next step. */
export default function Order() {
  const s = useSession(), router = useRouter(), { id } = useParams<{ id: string }>();
  const { data: d, error, reload } = useLoad(() => production.plan(s.team.id, id), [s.team.id, id]);
  useLive(reload, 5);
  const [edit, setEdit] = useState<WorkOrderRow>(), [err, setErr] = useState<string>(), [busy, setBusy] = useState(false), [finish, setFinish] = useState(false), [drop, setDrop] = useState<"cancel" | "delete" | null>(null);
  const can = s.can("production", "edit");
  const p = d?.plan;
  const step = async (status: string) => { setBusy(true); setErr(undefined); try { await production.setPlan(s.team.id, id, { status }); await reload(); } catch (e) { setErr(errMsg(e)); } finally { setBusy(false); } };
  const short = d?.components.filter((c) => c.short) ?? [];
  const start = () => { if (short.length && !window.confirm(`Not enough ${short.map((c) => c.name).join(", ")} in stock. Start anyway?`)) return; void step("in_progress"); };
  const steps = d?.steps ?? [];
  const buy = async () => { setBusy(true); setErr(undefined); try { await production.buyForPlan(s.team.id, id); await reload(); } catch (e) { setErr(errMsg(e)); } finally { setBusy(false); } };
  const canBuy = p?.status === "planned" && short.length > 0 && !d!.purchaseOrders.some((o) => o.status !== "cancelled") && s.can("production", "create");
  // An order with steps is started and finished by its steps, below; one without has the two buttons here.
  const primary = !p || !can || steps.length > 0 ? undefined : p.status === "planned" ? { label: "Start making", icon: "check" as const, onClick: start, busy } : p.status === "in_progress" ? { label: "Mark done", icon: "check" as const, onClick: () => setFinish(true), busy } : undefined;
  const reopen = p?.status === "done" ? [{ label: "Reopen (put stock back)", onClick: () => void step("planned") }] : p?.status === "in_progress" ? [{ label: "Back to planned (put material back)", onClick: () => void step("planned") }] : p?.status === "cancelled" ? [{ label: "Reopen", onClick: () => void step("planned") }] : [];
  const stepNo = p ? STEPS.findIndex(([k]) => k === p.status) : -1;
  return (
    <>
      <PageHead title={p ? `${p.number} · ${p.item}` : "Production"} sub={p ? `Make ${p.qty} ${d!.unit}${p.dueDate ? ` · needed by ${dmy(p.dueDate)}` : ""}` : undefined} crumbs={[{ href: "/app/production-plan", label: "Production" }, { label: p?.number ?? "Order" }]} primary={primary}
        more={can && p ? [...(p.status === "planned" ? [{ label: "Change", onClick: () => router.push(`/app/production-plan/${id}/edit`) }] : []), ...reopen, ...(p.status !== "cancelled" && p.status !== "done" ? [{ label: "Cancel order", danger: true, onClick: () => setDrop("cancel") }] : []), ...(s.can("production", "delete") ? [{ label: "Delete", danger: true, onClick: () => setDrop("delete") }] : [])] : []} />
      <Err>{error ?? err}</Err>
      {edit && <StepEdit w={edit} onClose={() => setEdit(undefined)} onDone={async () => { setEdit(undefined); await reload(); }} />}
      {p && (
        <>
          <div className="steps" role="list" aria-label="Progress" style={{ display: "flex", gap: 8, flexWrap: "wrap", margin: "0 0 14px" }}>
            {p.status === "cancelled" ? <span role="listitem"><Chip tone="grey">Cancelled{p.cancelReason ? `: ${p.cancelReason}` : ""}</Chip></span> : STEPS.map(([k, l], i) => <span role="listitem" key={k}><Chip tone={i < stepNo ? "green" : i === stepNo ? TONE[p.status] : "grey"}>{i < stepNo ? "✓ " : `${i + 1}. `}{l}</Chip></span>)}
          </div>
          <div className="kpis">
            <Kpi tone={p.status === "cancelled" ? "orange" : TONE[p.status]} label="Status" value={LABEL[p.status]} note={p.status === "planned" ? "Not started" : p.status === "in_progress" ? "Material is out of stock" : p.status === "done" ? "Stock updated" : ""} />
            {p.salesOrderId && <Kpi tone="purple" label="For sales order" value={<Link href={`/app/sales-orders/${p.salesOrderId}`} className="lnk">{p.orderNumber}</Link>} note={p.customer} />}
            <Kpi tone="blue" label="To make" value={`${p.qty} ${d!.unit}`} note={p.bom ? `from ${p.bom}` : "no bill of materials"} />
            {p.status === "done" && p.madeQty !== null && p.madeQty < p.qty && <Kpi tone="orange" label="Made" value={`${p.madeQty} ${d!.unit}`} note={`${Math.round((p.qty - p.madeQty) * 1000) / 1000} rejected`} />}
            {d!.canMake !== null && <Kpi tone={d!.canMake >= p.qty ? "green" : "red"} label="Can make now" value={d!.canMake} note={d!.canMake >= p.qty ? "Enough material" : `Short for ${p.qty - d!.canMake}`} />}
          </div>
          {!p.outputVariantId && p.status !== "done" && p.status !== "cancelled" && can && <p className="warnbox" role="note">This order is not linked to a product in your stock, so stock will not go up when it is done. {p.status === "planned" ? <Link href={`/app/production-plan/${id}/edit`} className="lnk">Link a product</Link> : "Move it back to Planned to link one."}</p>}
          {(d!.purchaseOrders?.length ?? 0) > 0 && <p className="okbox" role="status" style={{ padding: "10px 14px", borderRadius: 12, background: "var(--g-t)", margin: "0 0 12px" }}>Purchase order made for the short material: {d!.purchaseOrders.map((o, i) => <span key={o.id}>{i > 0 && ", "}<Link href={`/app/purchase-orders/${o.id}`} className="lnk">{o.number}</Link> ({o.party}, {o.status === "draft" ? "draft: open it and send it" : o.status.replace("_", " ")})</span>)}.</p>}
          {short.length > 0 && p.status === "planned" && <p className="warnbox" role="note">Not enough: {short.map((c) => `${c.name} (need ${c.need}, have ${c.have ?? 0})`).join(", ")}. {(d!.purchaseOrders?.length ?? 0) > 0 ? "Receive the purchase order, or lower the quantity, before you start." : "Buy it or lower the quantity before you start."}{canBuy && <> <button type="button" className="lnk" disabled={busy} onClick={() => void buy()}>Make a purchase order for it</button></>}</p>}
          {d!.steps.length > 0 && (
            <Card title="Steps" sub="Your people do a step from their worker page, each with their own PIN. An outside step is sent to the party and received back here. Finishing the last step finishes the order.">
              <div className="sl-rows">
                {steps.map((w) => (
                  <div className="tr dv-link" key={w.id} style={{ flexWrap: "wrap", gap: 10 }}>
                    <span style={{ flex: "1 1 220px" }}><b>{w.seq}. {w.name}</b>
                      <span className="sub">{w.outside ? `Outside (job work)${w.jobParty && !w.jobs.length ? ` · ${w.jobParty}` : ""}` : w.workCenter || "No section"}{w.uses.length > 0 && ` · uses ${w.uses.map((u) => `${u.name} ${u.qty} ${u.unit}`).join(", ")}`}</span>
                      <span className="sub">{!w.outside && <StepTime w={w} />}{w.doneQty !== null && `${w.outside ? "" : " · "}${w.doneQty} good${w.rejectQty > 0 ? `, ${w.rejectQty} rejected` : ""}`}{w.doneBy ? ` · by ${w.doneBy}` : w.worker ? ` · ${w.worker}` : ""}{w.note ? ` · ${w.note}` : ""}</span>
                      {w.outside && <OutsideJobs w={w} />}{w.assigned && w.status !== "done" && <span className="sub">For {w.assigned}</span>}<StepNote w={w} /></span>
                    <Chip tone={STEP_TONE[w.status]}>{stepLabel(w)}</Chip>
                    {w.status !== "done" && w.planStatus !== "done" && w.planStatus !== "cancelled" && s.can("production", "edit") && <Btn kind="secondary" onClick={() => setEdit(w)}>{w.outside || w.assigned || w.instructions || w.files.length ? "Change" : "Add instruction"}</Btn>}
                    {!(w.status === "done" && steps.some((x) => x.seq > w.seq && (x.status === "in_progress" || x.status === "done"))) && (w.outside ? <OutsideButtons w={w} onChange={reload} onError={setErr} /> : <StepButtons w={w} onChange={reload} onError={setErr} />)}
                  </div>
                ))}
              </div>
              <p className="sub" style={{ margin: "8px 0 0" }}>The link to the worker page is on the <Link href="/app/shop-floor" className="lnk">Shop floor</Link>. Start and Finish here do the same, and also ask for a PIN.</p>
            </Card>)}
          <Card title="Materials" sub={d!.started ? "These were taken out of stock when you started." : "What this order needs, and what you have in stock."}>
            {d!.components.length === 0 ? <Empty>{p.bom ? "No materials on this order." : "No materials on this order, so nothing is taken out of stock."}{p.status === "planned" && can && <> <Link href={`/app/production-plan/${id}/edit`} className="lnk">Add materials{steps.length === 0 ? " and steps" : ""}</Link></>}</Empty> : (
              <Tbl cards compact={{ t: "Material", a: "Needed", p: "Status" }} min={460} head={[{ label: "Material" }, { label: "Needed", right: true }, { label: d!.started ? "" : "In stock", right: true }, { label: "Status" }]}>
                {d!.components.map((c, i) => <tr key={i}><td className="b">{c.name}</td><td className="r">{c.need} {c.unit}</td><td className="r">{d!.started ? "" : c.have === null ? "" : `${c.have} ${c.unit}`}</td>
                  <td>{d!.started ? <Chip tone="grey">Used</Chip> : c.have === null ? <Chip tone="grey">Not counted</Chip> : c.short ? <Chip tone="red">Short by {Math.round((c.need - c.have) * 1000) / 1000}</Chip> : <Chip tone="green">Ready</Chip>}</td></tr>)}
              </Tbl>
            )}
          </Card>
          {p.status === "done" && p.madeQty === 0 && <p className="warnbox" role="note">All pieces were rejected, so nothing came into stock. The material stays used.{p.salesOrderId ? " Make it again from the sales order." : ""}</p>}
          {p.status === "done" && p.madeQty !== 0 && p.salesOrderId && <p className="okbox" role="status" style={{ padding: "10px 14px", borderRadius: 12, background: "var(--g-t)", margin: "0 0 12px" }}>Ready. {p.item} is in stock now. <Link href={`/app/sales-orders/${p.salesOrderId}`} className="lnk">Open {p.orderNumber} to bill and deliver</Link>.</p>}
          <Card title="What happens">
            <p style={{ margin: 0 }}><b>{steps.length > 0 ? "Starting (or sending) the first step" : "Start making"}</b> takes the materials out of stock. <b>{steps.length > 0 ? "Finishing the last step" : "Mark done"}</b> adds the good pieces of {p.item} to stock{d!.godown ? ` in ${d!.godown}` : ""}. Going back puts everything as it was.</p>
            {p.note && <p className="sub" style={{ margin: "8px 0 0" }}>Note: {p.note}</p>}
          </Card>
          {primary && <div className="stack" style={{ marginTop: 12 }}><Btn busy={busy} onClick={primary.onClick}>{primary.label}</Btn></div>}
        </>
      )}
      {finish && p && <DoneDialog title={`Finish ${p.number}`} max={p.qty} unit={d!.unit} onClose={() => setFinish(false)} onSave={async (madeQty) => { await production.setPlan(s.team.id, id, { status: "done", ...(madeQty < p.qty ? { madeQty } : {}) }); setFinish(false); await reload(); }} />}
      {drop && p && <ReasonDialog title={`${drop === "cancel" ? "Cancel" : "Delete"} ${p.number}`} action={drop === "cancel" ? "Cancel order" : "Delete"} text={drop === "cancel" ? "The order stays in the list as Cancelled and any stock it moved is put back." : toArchive("Any stock it moved is put back.")} onClose={() => setDrop(null)}
        onConfirm={async (reason) => { await (drop === "cancel" ? production.cancelPlan(s.team.id, p.id, reason) : production.deletePlan(s.team.id, p.id, reason)); if (drop === "delete") router.push("/app/production-plan"); else { setDrop(null); void reload(); } }} />}
    </>
  );
}
