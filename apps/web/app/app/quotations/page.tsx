"use client";
import { putAway } from "../../components/archive-list";
import Link from "next/link";
import { useState } from "react";
import type { SalesDocItem } from "@dhagabook/shared";
import { ApiError, sales } from "../../lib/api";

import { DocList, type ListCfg } from "../../components/doc-list";
import { CancelDialog } from "../../components/cancel-dialog";
import { RowMenu, fmtDay, rs, ymd } from "../../components/sales-bits";
import { useSession } from "../session";

export const quoteState = (d: SalesDocItem): [string, string] =>
  d.status === "cancelled" ? ["red", "Cancelled"] : d.status === "converted" ? ["green", "Won"] : d.validTill && d.validTill < ymd(new Date()) ? ["grey", "Expired"] : ["blue", "Open"];

export default function Quotations() {
  const s = useSession();
  const [cancel, setCancel] = useState<SalesDocItem | null>(null);
  const [tick, setTick] = useState(0);
  const [err, setErr] = useState<string>();
  const cfg: ListCfg = {
    kind: "quotation", title: "Estimates", sub: "Send a price, turn it into an order in one tap", searchPh: "Search estimate or customer", empty: "No estimates here yet.",
    newLabel: "New estimate", newHref: "/app/quotations/new", canCreate: s.can("sales", "create"), who: "customer", agents: true,
    tabs: [{ id: "all", label: "All" }, { id: "open", label: "Open", f: { state: "open" } }, { id: "won", label: "Won", f: { state: "won" } }, { id: "expired", label: "Expired", f: { state: "expired" } }],
    head: [{ label: "Estimate" }, { label: "Date" }, { label: "Customer" }, { label: "Valid till" }, { label: "Amount", right: true }, { label: "Status" }],
    csv: ["Estimate", "Date", "Customer", "Valid till", "Amount", "Status"], csvRow: (d) => [d.number, d.date, d.partyName, d.validTill ?? "", d.total, quoteState(d)[1]],
    cells: (d) => { const [t, l] = quoteState(d); return <><td><Link className="num" href={`/app/quotations/${d.id}`}>{d.number}</Link></td><td>{fmtDay(d.date)}</td><td><Link href={`/app/parties/${d.partyId}`}>{d.partyName}</Link></td><td>{fmtDay(d.validTill)}</td><td className="r">{rs(d.total)}</td><td><span className={`pill ${t}`}>{l}</span></td></>; },
    kpis: err ? <p className="err" role="alert">{err}</p> : undefined,
  };
  return (
    <>
      <DocList key={tick} cfg={cfg} renderMenu={(d) => {
        const open = d.status === "draft";
        return <RowMenu items={[{ label: "View estimate", href: `/app/quotations/${d.id}` }, open && s.can("sales", "edit") && { label: "Edit", href: `/app/quotations/new?edit=${d.id}` },
          open && s.can("sales", "create") && { label: "Convert to order", onClick: () => void sales.convert(s.team.id, d.id, {}, crypto.randomUUID()).then(() => setTick((t) => t + 1), (e) => setErr(e instanceof ApiError ? e.message : "Could not convert.")) },
          open && s.can("sales", "create") && { label: "Make bill", href: `/app/quotations/${d.id}` }, s.can("sales", "create") && { label: "Duplicate", href: `/app/quotations/new?from=${d.id}` }, d.status !== "cancelled" && { label: "Share", href: `/app/quotations/${d.id}?share=1` }, { label: "Print", href: `/app/quotations/${d.id}?print=1` }, s.can("sales", "delete") && { label: "Archive", onClick: () => putAway(s.team.id, "quotation", d.id, () => setTick((t) => t + 1)) }, "-", d.status !== "cancelled" && s.can("sales", "delete") && { label: "Delete estimate", danger: true, onClick: () => setCancel(d) }]} />;
      }} />
      {cancel && <CancelDialog doc={cancel} label="estimate" onClose={() => setCancel(null)} onDone={() => setTick((t) => t + 1)} />}
    </>
  );
}
