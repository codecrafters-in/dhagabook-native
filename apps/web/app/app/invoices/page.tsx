"use client";
import { putAway } from "../../components/archive-list";
import { toArchive } from "../../lib/archive-words";
import { useEwayLimit } from "../../components/eway-limit";
import Link from "next/link";
import { useEffect, useState } from "react";
import type { DocSummary, EWayBillRow, SalesDocItem } from "@dhagabook/shared";
import { sales } from "../../lib/api";
import { gst } from "../../lib/ext-api";
import { todayIso } from "../../lib/dates";

import { Kpi } from "../../components/ds";
import { DocList, type ListCfg } from "../../components/doc-list";
import { CancelDialog } from "../../components/cancel-dialog";
import { EinvChip, PayChip, RowMenu, fmtDay, rs } from "../../components/sales-bits";
import { useSession } from "../session";

export default function Invoices() {
  const s = useSession();
  const ewayLimit = useEwayLimit();
  const [sum, setSum] = useState<DocSummary | null>(null);
  const [cancel, setCancel] = useState<SalesDocItem | null>(null);
  const [tick, setTick] = useState(0), [ew, setEw] = useState<Record<string, EWayBillRow>>({});
  useEffect(() => { void gst.eways(s.team.id).then((l) => setEw(l.rows.reduce<Record<string, (typeof l.rows)[number]>>((m, r) => { const c = m[r.invoice]; if (!c || (c.status === "cancelled" && r.status !== "cancelled")) m[r.invoice] = r; return m; }, {})), () => undefined); }, [s.team.id, tick]);
  useEffect(() => { void sales.summary(s.team.id, "invoice").then(setSum, () => undefined); }, [s.team.id, tick]);
  const cfg: ListCfg = {
    kind: "invoice", title: "Bills", sub: "Tax invoices for business and retail customers", searchPh: "Search bill or customer", empty: "No bills here yet.",
    newLabel: "New bill", newHref: "/app/invoices/new", canCreate: s.can("sales", "create"), who: "customer", agents: true, allStatus: "All status",
    tabs: [{ id: "all", label: "All" }, { id: "draft", label: "Draft", drafts: true }, { id: "unpaid", label: "Unpaid", f: { pay: "unpaid" } }, { id: "paid", label: "Paid", f: { pay: "paid" } }, { id: "einv", label: "e-Invoice pending", f: { einv: "pending" } }],
    status: [{ id: "due", label: "Due", f: { pay: "unpaid" } }, { id: "overdue", label: "Overdue", f: { pay: "overdue" } }, { id: "part", label: "Part paid", f: { pay: "part" } }, { id: "paid", label: "Paid", f: { pay: "paid" } }, { id: "cancelled", label: "Cancelled", f: { status: "cancelled" } }],
    head: [{ label: "Bill" }, { label: "Date" }, { label: "Customer" }, { label: "Agent" }, { label: "Due" }, { label: "Amount", right: true }, { label: "Payment" }, { label: "e-Invoice" }, { label: "e-Way bill" }],
    csv: ["Bill", "Date", "Customer", "Agent", "Due date", "Amount", "Received", "Still to receive", "Payment"], csvRow: (d) => [d.number, d.date, d.partyName, d.agentName ?? "Direct", d.dueDate ?? "", d.total, d.paid, d.outstanding, d.status === "cancelled" ? "Cancelled" : d.outstanding <= 0 ? "Paid" : d.paid > 0 ? "Part paid" : "Due"],
    cells: (d) => (
      <>
        <td><Link className="num" href={d.status === "draft" ? `/app/invoices/new?draft=${d.id}` : `/app/invoices/${d.id}`}>{d.status === "draft" ? "Draft" : d.number}</Link></td>
        <td>{fmtDay(d.date)}</td><td><Link href={`/app/parties/${d.partyId}`}>{d.partyName}</Link></td><td>{d.status === "draft" ? "" : d.agentName ?? "Direct"}</td><td>{d.status === "draft" || d.status === "cancelled" || d.outstanding <= 0 ? "" : <span className={d.dueDate && d.dueDate < todayIso() ? "red" : undefined}>{fmtDay(d.dueDate)}</span>}</td><td className="r">{rs(d.total)}</td>
        <td>{d.status === "draft" ? <span className="pill grey">Draft</span> : d.status === "cancelled" ? <span className="pill red">Cancelled</span> : <PayChip d={d} />}</td>
        <td>{d.status === "draft" || d.status === "cancelled" ? null : <EinvChip s={d.einv} />}</td>
        <td>{d.status !== "confirmed" ? null : ew[d.number]
          ? <Link href={`/app/e-way-bill/${ew[d.number]!.id}`} className={`pill ${ew[d.number]!.status === "cancelled" ? "grey" : ew[d.number]!.status === "draft" ? "yellow" : "green"}`}>{ew[d.number]!.status === "cancelled" ? "Cancelled" : ew[d.number]!.status === "draft" ? "Pending" : ew[d.number]!.billNo || "Made"}</Link>
          : d.total > ewayLimit ? <Link href={`/app/e-way-bill/new?doc=${d.id}`} className="pill yellow">Needed</Link> : <span className="muted">–</span>}</td>
      </>),
    kpis: (
      <div className="kpis">
        <Kpi tone="green" label="Billed this month" value={rs(sum?.billed ?? 0)} note={`${sum?.billedCount ?? 0} bills, before returns`} />
        <Kpi tone="blue" label="To receive" value={rs(sum?.owed ?? 0)} note={`${sum?.owedParties ?? 0} parties · ${rs(sum?.unpaid ?? 0)} on bills, rest old bills. Same as Home`} />
        <Kpi tone="yellow" label="e-Invoice pending" value={sum?.einvPending ?? 0} note="Not made by this app yet" />
        <Kpi tone="purple" label="Fully paid this month" value={rs(sum?.paid ?? 0)} note={`worth of ${sum?.paidCount ?? 0} bills, not cash received`} />
      </div>),
  };
  return (
    <>
      <DocList cfg={cfg} renderMenu={(d, reload) => {
        const draft = d.status === "draft";
        return <RowMenu items={draft ? [{ label: "Edit", href: `/app/invoices/new?draft=${d.id}` }, "-", s.can("sales", "delete") && { label: "Delete draft", danger: true, onClick: () => { if (window.confirm(`Delete this draft? ${toArchive()}`)) void sales.drafts.remove(s.team.id, "invoice", d.id).then(reload); } }] : [
          { label: "View bill", href: `/app/invoices/${d.id}` }, d.status === "confirmed" && s.can("sales", "edit") && { label: "Edit", href: `/app/invoices/new?edit=${d.id}` }, d.status === "confirmed" && d.outstanding > 0 && s.can("payments", "create") && { label: "Receive payment", href: `/app/invoices/${d.id}?pay=1` }, d.status !== "cancelled" && { label: "Share on WhatsApp", href: `/app/invoices/${d.id}?share=1` }, { label: "Download PDF", href: `/app/invoices/${d.id}/print` }, { label: "Duplicate", href: `/app/invoices/new?from=${d.id}` }, { label: "Print", href: `/app/invoices/${d.id}/print` },
          d.einv === "pending" && { label: "Create e-invoice", href: "/app/e-invoice" }, d.status === "confirmed" && (ew[d.number] ? { label: "Open e-way bill", href: `/app/e-way-bill/${ew[d.number]!.id}` } : s.can("sales", "create") && { label: "Create e-way bill", href: `/app/e-way-bill/new?doc=${d.id}` }),
          d.status !== "cancelled" && s.can("sales", "create") && { label: "Make sale return", href: `/app/credit-notes/new?invoice=${d.id}` },
          s.can("sales", "delete") && { label: "Archive", onClick: () => putAway(s.team.id, "invoice", d.id, reload) }, "-", d.status !== "cancelled" && s.can("sales", "delete") && { label: "Cancel bill", danger: true, onClick: () => setCancel(d) }]} />;
      }} />
      {cancel && <CancelDialog doc={cancel} label="bill" onClose={() => setCancel(null)} onDone={() => setTick((t) => t + 1)} />}
    </>
  );
}
