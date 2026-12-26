"use client";
import { putAway } from "../../components/archive-list";
import { toArchive } from "../../lib/archive-words";
import Link from "next/link";
import { useEffect, useState } from "react";
import type { DocSummary, SalesDoc, SalesDocItem } from "@dhagabook/shared";
import { sales } from "../../lib/api";

import { BuyTabs, Kpi } from "../../components/ds";
import { DocList, type ListCfg } from "../../components/doc-list";
import { CancelDialog } from "../../components/cancel-dialog";
import { RowMenu, addDays, fmtDay, payState, rs, ymd } from "../../components/sales-bits";
import { QuickPay } from "../../components/quick-pay";
import { useSession } from "../session";

const state = (d: SalesDocItem): [string, string] => {
  if (d.status === "cancelled") return ["red", "Cancelled"];
  const p = payState(d);
  if (p === "paid") return ["green", "Paid"];
  if (p === "part") return ["blue", "Part paid"];
  const t = ymd(new Date());
  return d.dueDate && d.dueDate >= t && d.dueDate <= addDays(t, 7) ? ["yellow", "Due soon"] : ["grey", "Due"];
};

export default function VendorBills() {
  const s = useSession();
  const [sum, setSum] = useState<DocSummary | null>(null);
  const [cancel, setCancel] = useState<SalesDocItem | null>(null);
  const [tick, setTick] = useState(0), [payBill, setPayBill] = useState<SalesDoc | null>(null);
  useEffect(() => { void sales.summary(s.team.id, "bill").then(setSum, () => undefined); }, [s.team.id, tick]);
  const cfg: ListCfg = {
    kind: "bill", title: "Purchase bills", sub: "What you owe to suppliers", searchPh: "Search bill or supplier", empty: "No purchase bills here yet. Add one when goods arrive.",
    newLabel: "New bill", newHref: "/app/vendor-bills/new", canCreate: s.can("purchase", "create"), who: "vendor", allStatus: "All status",
    status: [{ id: "draft", label: "Draft", f: { status: "draft" } }, { id: "due", label: "Due", f: { pay: "unpaid" } }, { id: "part", label: "Part paid", f: { pay: "part" } }, { id: "paid", label: "Paid", f: { pay: "paid" } }],
    slots: { u: "Due", v: "Supplier bill no" },
    head: [{ label: "Bill" }, { label: "Supplier bill no" }, { label: "Date" }, { label: "Supplier" }, { label: "Amount", right: true }, { label: "Due" }, { label: "Status" }],
    csv: ["Bill", "Supplier bill no", "Date", "Supplier", "Amount", "Due", "Status"], csvRow: (d) => [d.number, d.vendorBillNo, d.date, d.partyName, d.total, d.dueDate ?? "", state(d)[1]],
    cells: (d) => {
      if (d.status === "draft") return <><td><Link className="num" href={`/app/vendor-bills/new?draft=${d.id}`}>Draft</Link></td><td>{d.vendorBillNo}</td><td>{fmtDay(d.date)}</td><td><Link href={`/app/parties/${d.partyId}`}>{d.partyName}</Link></td><td className="r">{rs(d.total)}</td><td /><td><span className="pill grey">Draft</span></td></>;
      const [t, l] = state(d);
      return <><td><Link className="num" href={`/app/vendor-bills/${d.id}`}>{d.number}</Link></td><td>{d.vendorBillNo}</td><td>{fmtDay(d.date)}</td><td><Link href={`/app/parties/${d.partyId}`}>{d.partyName}</Link></td><td className="r">{rs(d.total)}</td><td className={t === "grey" && d.dueDate && d.dueDate < ymd(new Date()) ? "od" : undefined}>{fmtDay(d.dueDate)}</td><td><span className={`pill ${t}`}>{l}</span></td></>;
    },
    tabs: undefined,
    kpis: (
      <div className="kpis">
        <Kpi tone="orange" label="You owe" value={rs(sum?.owed ?? 0)} note={`${sum?.owedParties ?? 0} supplier${sum?.owedParties === 1 ? "" : "s"} · ${rs(sum?.unpaid ?? 0)} on bills, rest old bills. Same as Suppliers`} />
        <Kpi tone="yellow" label="Due this week" value={rs(sum?.dueWeek ?? 0)} note={`${sum?.dueWeekCount ?? 0} bill${sum?.dueWeekCount === 1 ? "" : "s"}`} />
        <Kpi tone="green" label="Input GST this month" value={rs(sum?.inputGst ?? 0)} note="Ready for GSTR-3B" />
      </div>),
  };
  return (
    <>
      <BuyTabs current="bill" />
      <DocList cfg={cfg} renderMenu={(d) => d.status === "draft"
        ? <RowMenu items={[{ label: "Edit", href: `/app/vendor-bills/new?draft=${d.id}` }, "-", s.can("purchase", "delete") && { label: "Delete draft", danger: true, onClick: () => { if (window.confirm(`Delete this draft? ${toArchive()}`)) void sales.drafts.remove(s.team.id, "bill", d.id).then(() => setTick((t) => t + 1)); } }]} />
        : <RowMenu items={[{ label: "View bill", href: `/app/vendor-bills/${d.id}` }, d.status === "confirmed" && s.can("purchase", "edit") && { label: "Edit", href: `/app/vendor-bills/new?edit=${d.id}` }, { label: "Print", href: `/app/vendor-bills/${d.id}/print` }, { label: "Download PDF", href: `/app/vendor-bills/${d.id}?share=1` }, s.can("purchase", "create") && { label: "Duplicate", href: `/app/vendor-bills/new?from=${d.id}` }, s.can("payments", "create") && { label: "Pay supplier", onClick: () => void sales.getBill(s.team.id, d.id).then(setPayBill, () => undefined) }, s.can("sales", "create") && s.can("purchase", "create") && { label: "Make purchase return", href: `/app/debit-notes/new?bill=${d.id}` },
          s.can("purchase", "delete") && { label: "Archive", onClick: () => putAway(s.team.id, "bill", d.id, () => setTick((t) => t + 1)) }, "-", d.status !== "cancelled" && s.can("purchase", "delete") && { label: "Cancel bill", danger: true, onClick: () => setCancel(d) }]} />} />
      {payBill && <QuickPay d={payBill} onClose={() => setPayBill(null)} onDone={() => { setPayBill(null); setTick((t) => t + 1); }} />}
      {cancel && <CancelDialog doc={cancel} label="bill" onClose={() => setCancel(null)} onDone={() => setTick((t) => t + 1)} />}
    </>
  );
}
