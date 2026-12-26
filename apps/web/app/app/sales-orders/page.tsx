"use client";
import { putAway } from "../../components/archive-list";
import Link from "next/link";
import { useEffect, useState } from "react";
import type { SalesDocItem } from "@dhagabook/shared";
import { ApiError, sales, settings } from "../../lib/api";

import { DocList, type ListCfg } from "../../components/doc-list";
import { CancelDialog } from "../../components/cancel-dialog";
import { RowMenu, fmtDay, rs } from "../../components/sales-bits";
import { useSession } from "../session";

const state = (d: SalesDocItem): [string, string] => d.status === "cancelled" ? ["red", "Cancelled"] : d.fulfil === "delivered" ? ["green", "Delivered"] : d.fulfil === "ready" ? ["blue", "Ready to ship"] : ["yellow", "To pack"];

export default function SalesOrders() {
  const s = useSession();
  const [cancel, setCancel] = useState<SalesDocItem | null>(null);
  const [tick, setTick] = useState(0);
  const [err, setErr] = useState<string>();
  const bump = () => setTick((t) => t + 1);
  const [godowns, setGodowns] = useState<{ id: string; name: string }[]>([]);
  useEffect(() => { void settings.masters(s.team.id, "godowns").then(setGodowns, () => undefined); }, [s.team.id]);
  /** Invoice and deliver from the first godown, without opening the order. */
  const invoiceNow = (d: SalesDocItem) => {
    const g = godowns[0];
    if (!g) return setErr("Add a godown first (Settings), then bill from here.");
    if (!window.confirm(`Make the bill for ${d.number} and deliver it from ${g.name}?`)) return;
    void sales.convert(s.team.id, d.id, { godownId: g.id }, crypto.randomUUID()).then(bump, fail);
  };
  const cfg: ListCfg = {
    kind: "order", title: "Sales orders", sub: "Confirmed orders waiting to be packed and billed", searchPh: "Search order or customer", empty: "No sales orders here yet.",
    newLabel: "New order", newHref: "/app/sales-orders/new", canCreate: s.can("sales", "create"), who: "customer", agents: true,
    tabs: [{ id: "all", label: "All" }, { id: "to_pack", label: "To pack", f: { state: "to_pack" } }, { id: "ready", label: "Ready to ship", f: { state: "ready" } }, { id: "delivered", label: "Delivered", f: { state: "delivered" } }],
    head: [{ label: "Order" }, { label: "Date" }, { label: "Customer" }, { label: "Agent" }, { label: "Qty", right: true }, { label: "Amount", right: true }, { label: "Status" }],
    csv: ["Order", "Date", "Customer", "Agent", "Qty", "Amount", "Status"], csvRow: (d) => [d.number, d.date, d.partyName, d.agentName ?? "Direct", d.qty, d.total, state(d)[1]],
    cells: (d) => { const [t, l] = state(d); return <><td><Link className="num" href={`/app/sales-orders/${d.id}`}>{d.number}</Link></td><td>{fmtDay(d.date)}</td><td><Link href={`/app/parties/${d.partyId}`}>{d.partyName}</Link></td><td>{d.agentName ?? "Direct"}</td><td className="r">{d.qty.toLocaleString("en-IN")}</td><td className="r">{rs(d.total)}</td><td><span className={`pill ${t}`}>{l}</span></td></>; },
    kpis: err ? <p className="err" role="alert">{err}</p> : undefined,
  };
  const fail = (e: unknown) => setErr(e instanceof ApiError ? e.message : "Could not update.");
  return (
    <>
      <DocList key={tick} cfg={cfg} renderMenu={(d) => {
        const live = d.status === "confirmed";
        return <RowMenu items={[{ label: "View order", href: `/app/sales-orders/${d.id}` }, s.can("sales", "create") && { label: "Duplicate", href: `/app/sales-orders/new?from=${d.id}` }, live && s.can("sales", "edit") && { label: "Edit", href: `/app/sales-orders/new?edit=${d.id}` },
          live && d.fulfil === "to_pack" && s.can("sales", "edit") && { label: "Mark ready to ship", onClick: () => void sales.fulfil(s.team.id, d.id, "ready").then(bump, fail) },
          live && d.fulfil === "ready" && s.can("sales", "edit") && { label: "Back to pack", onClick: () => void sales.fulfil(s.team.id, d.id, "to_pack").then(bump, fail) },
          live && s.can("sales", "create") && { label: "Bill and deliver", onClick: () => invoiceNow(d) }, live && s.can("sales", "create") && { label: "Open order", href: `/app/sales-orders/${d.id}` }, s.can("sales", "delete") && { label: "Archive", onClick: () => putAway(s.team.id, "order", d.id, bump) }, "-", d.status !== "cancelled" && s.can("sales", "delete") && { label: "Delete order", danger: true, onClick: () => setCancel(d) }]} />;
      }} />
      {cancel && <CancelDialog doc={cancel} label="order" onClose={() => setCancel(null)} onDone={bump} />}
    </>
  );
}
