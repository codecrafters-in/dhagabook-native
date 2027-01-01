"use client";
import { toArchive } from "../../../lib/archive-words";
import Link from "next/link";
import { useParams } from "next/navigation";
import { useState } from "react";
import { fmtQty } from "@dhagabook/shared";
import { Btn, Card, Chip, Empty, Kpi, PageHead } from "../../../components/ds";
import { production } from "../../../lib/ext-api";
import { todayIso } from "../../../lib/dates";
import { useSession } from "../../session";
import { Err, ReasonDialog, dmy, rs, useLoad } from "../../_ext/ui";
import { JobForm, ReceiveForm } from "../forms";

const STEPS = [["with_party", "With party"], ["part", "Part received"], ["received", "Received"]] as const;
const TONE = { with_party: "yellow", part: "blue", received: "green", cancelled: "grey" } as const;

/** One job work: where the material is, what has come back, and the next step. */
export default function JobWorkPage() {
  const s = useSession(), { id } = useParams<{ id: string }>();
  const { data, error, reload } = useLoad(() => production.jobWorks(s.team.id), [s.team.id]);
  const all = data ?? [], r = all.find((x) => x.id === id);
  const [recv, setRecv] = useState(false), [edit, setEdit] = useState(false), [drop, setDrop] = useState<"cancel" | "delete" | null>(null);
  const can = s.can("production", "edit") && !!r && r.status !== "cancelled";
  const u = r?.materialUnit || "m", ou = r?.outputUnit || "pcs";
  const late = !!r && !!r.dueDate && r.dueDate < todayIso() && (r.status === "with_party" || r.status === "part");
  const stepNo = r ? STEPS.findIndex(([k]) => k === r.status) : -1;
  const primary = r && can && r.status === "received" && r.planId && r.jobCharge <= 0 ? { label: "Add the job charge", icon: "check" as const, onClick: () => setRecv(true) } : r && can && r.status !== "received" ? { label: "Receive goods", icon: "check" as const, onClick: () => setRecv(true) } : undefined;
  return (
    <>
      <PageHead title={r ? `${r.number} · ${r.workType}` : "Job work"} sub={r ? `${r.party}${r.dueDate ? ` · due ${dmy(r.dueDate)}` : ""}` : undefined} crumbs={[{ href: "/app/job-work", label: "Job work" }, { label: r?.number ?? "Job" }]} primary={primary}
        more={r ? [{ label: "Print challan", onClick: () => window.open(`/app/job-work/${r.id}/print`, "_blank") }, ...(can ? [{ label: r.issuedQty > 0 ? "Edit details" : "Edit", onClick: () => setEdit(true) }, { label: "Cancel job work", danger: true, onClick: () => setDrop("cancel") }] : []), ...(s.can("production", "delete") ? [{ label: "Delete", danger: true, onClick: () => setDrop("delete") }] : [])] : []} />
      <Err>{error}</Err>
      {!r && data && <Card><Empty>This job work was not found.</Empty></Card>}
      {r && (
        <>
          <div role="list" aria-label="Progress" style={{ display: "flex", gap: 8, flexWrap: "wrap", margin: "0 0 14px" }}>
            {r.status === "cancelled" ? <span role="listitem"><Chip tone="grey">Cancelled{r.cancelReason ? `: ${r.cancelReason}` : ""}</Chip></span> : STEPS.map(([k, l], i) => <span role="listitem" key={k}><Chip tone={i < stepNo ? "green" : i === stepNo ? TONE[r.status] : "grey"}>{i < stepNo ? "✓ " : `${i + 1}. `}{l}</Chip></span>)}
            {late && <span role="listitem"><Chip tone="red">Overdue</Chip></span>}
          </div>
          <div className="kpis">
            <Kpi tone="blue" label="Sent" value={`${fmtQty(r.sentM)} ${u}`} note={r.materialLabel || "material not in stock"} />
            <Kpi tone="green" label="Received" value={`${fmtQty(r.receivedM)} ${u}`} note={r.piecesIn > 0 ? `${fmtQty(r.piecesIn)} ${ou} finished` : r.outputLabel || ""} />
            <Kpi tone={r.balanceM > 0 ? "yellow" : "green"} label="With party now" value={`${fmtQty(Math.max(0, r.balanceM))} ${u}`} note={r.wastageM > 0 ? `wastage ${fmtQty(r.wastageM)} ${u}` : ""} />
            <Kpi tone="purple" label="Job charge" value={rs(r.jobCharge)} note={r.jobCharge > 0 ? "added to what you owe the party" : "not entered yet"} />
          </div>
          {r.planId && r.planNumber && <p className="okbox" role="note" style={{ padding: "10px 14px", borderRadius: 12, background: "var(--g-t)", margin: "0 0 12px" }}>A step of production <Link href={`/app/production-plan/${r.planId}`} className="lnk">{r.planNumber}</Link>. Stock is counted on that order; its next step opens when all of this is back.</p>}
          {r.issuedQty <= 0 && !r.planId && r.status !== "cancelled" && <p className="warnbox" role="note">No stock was moved for this job, it is only a record. Receiving goods will not change stock.</p>}
          {r.status === "received" && r.outputLabel && !r.planId && <p className="okbox" role="status" style={{ padding: "10px 14px", borderRadius: 12, background: "var(--g-t)", margin: "0 0 12px" }}>All received. {r.outputLabel} is in stock now.</p>}
          {(r.purchaseOrders?.length ?? 0) > 0 && <p className="okbox" role="status" style={{ padding: "10px 14px", borderRadius: 12, background: "var(--g-t)", margin: "0 0 12px" }}>Purchase order made for the material that was short: {r.purchaseOrders.map((o, i) => <span key={o.id}>{i > 0 && ", "}<a href={`/app/purchase-orders/${o.id}`} className="lnk">{o.number}</a> ({o.status === "draft" ? "draft: open it and send it" : o.status.replace("_", " ")})</span>)}.</p>}
          <Card title="Job">
            <div className="sl-rows">
              <span>Party: <b>{r.party}</b></span><span>Work: <b>{r.workType}</b></span>
              <span>Material sent: <b>{r.materialLabel || "not linked to stock"}</b></span>
              {r.extraMaterials?.length > 0 && <span>Also sent: <b>{r.extraMaterials.map((x) => `${fmtQty(x.qty)} ${x.unit} ${x.label}`).join(", ")}</b></span>}
              {r.planId ? r.extraItems.length > 0 && <span>With it: <b>{r.extraItems.map((x) => `${fmtQty(x.qty)} ${x.unit} ${x.item}`).join(", ")}</b></span> : <span>Comes back as: <b>{r.outputLabel || "not linked to stock"}</b></span>}
              {r.challanNo && <span>Challan: <b>{r.challanNo}</b></span>}
              {r.vehicleNo && <span>Vehicle: <b>{r.vehicleNo}</b></span>}
              {r.note && <span>Note: {r.note}</span>}
            </div>
          </Card>
          <Card title="What happens">
            <p style={{ margin: 0 }}><b>Receive goods</b> {r.planId ? "sends the good ones on to the next step of the order, and records what was rejected," : r.issuedQty > 0 ? `puts ${r.outputLabel || "the finished item"} into stock, with any leftover material,` : "records what came back,"} wastage and the job charge. The charge, GST and TDS are added to what you owe {r.party}.</p>
          </Card>
          {primary && <div className="stack" style={{ marginTop: 12 }}><Btn onClick={primary.onClick}>{primary.label}</Btn></div>}
        </>
      )}
      {recv && r && <ReceiveForm row={r} onClose={() => setRecv(false)} onSaved={() => { setRecv(false); void reload(); }} />}
      {edit && r && <JobForm row={r} history={all} onClose={() => setEdit(false)} onSaved={() => { setEdit(false); void reload(); }} />}
      {drop && r && <ReasonDialog title={`${drop === "cancel" ? "Cancel" : "Delete"} ${r.number}`} action={drop === "cancel" ? "Cancel job work" : "Delete"} text={`${drop === "cancel" ? "The job work stays in the list as Cancelled." : toArchive()}${r.issuedQty > 0 ? " The material sent goes back into stock." : ""}`} onClose={() => setDrop(null)}
        onConfirm={async (reason) => { await (drop === "cancel" ? production.cancelJobWork(s.team.id, r.id, reason) : production.deleteJobWork(s.team.id, r.id, reason)); setDrop(null); if (drop === "delete") window.location.href = "/app/job-work"; else void reload(); }} />}
    </>
  );
}
