"use client";
import Link from "next/link";
import { useParams } from "next/navigation";
import { useEffect, useState } from "react";
import type { SalesDoc } from "@dhagabook/shared";
import { ApiError, sales } from "../../../lib/api";
import { Barcode } from "../../../components/barcode";
import { Card, Empty, LinkBtn, PageHead } from "../../../components/ds";
import { Dispatch } from "../../../components/dispatch";
import { fmtDay } from "../../../components/sales-bits";
import { useSession } from "../../session";

export default function Delivery() {
  const s = useSession();
  const { id } = useParams<{ id: string }>();
  const [d, setD] = useState<SalesDoc | null>(null), [err, setErr] = useState<string>();
  useEffect(() => { void sales.get(s.team.id, id).then(setD, (e) => setErr(e instanceof ApiError ? e.message : "Could not load the order.")); }, [s.team.id, id]);
  if (err) return <p className="err" role="alert">{err}</p>;
  if (!d) return <Empty>Loading…</Empty>;
  const open = d.status === "confirmed";
  const state = d.status === "cancelled" ? "Cancelled" : d.fulfil === "delivered" ? "Delivered" : d.fulfil === "ready" ? "Ready to ship" : "To pack";
  return (
    <>
      <PageHead title={`Delivery of ${d.number}`} sub={`${d.partyName} · ${fmtDay(d.date, true)} · ${state}`} crumbs={[{ label: "Deliveries", href: "/app/deliveries" }, { label: d.number }]}>
        <LinkBtn kind="secondary" href={`/app/sales-orders/${d.id}`}>{open ? "Open order, make invoice" : "Open order"}</LinkBtn>
      </PageHead>
      <div className="sl-form">
        <div className="stack">
          {open && s.can("sales", "edit") ? <Dispatch key={`${d.fulfil}-${d.packages?.length ?? 0}`} d={d} onSaved={setD} /> : <Card title="Delivery"><p className="muted" style={{ margin: 0 }}>{d.status === "cancelled" ? "This order was cancelled." : "This order is already invoiced and delivered."}</p></Card>}
        </div>
        <div className="sl-side">
          <Card title="Order barcode"><div className="stack" style={{ gap: 8 }}><Barcode value={d.number} /><span className="muted">Scan it on the Deliveries page to come back here.</span></div></Card>
          <Card title="Items"><div className="sl-rows">{d.lines.map((l) => <div className="tr" key={l.id}><span>{l.name}, {[l.colour, l.size].filter(Boolean).join(" ")}</span><strong>{l.delivered}/{l.packed}/{l.qty}</strong></div>)}<small className="muted">Delivered / packed / ordered</small></div></Card>
          <Link className="btn ghost" href="/app/deliveries">All deliveries</Link>
        </div>
      </div>
    </>
  );
}
