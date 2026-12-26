"use client";
import { ArchivedNote, putAway } from "../../../components/archive-list";
import Link from "next/link";
import { useParams } from "next/navigation";
import { useState } from "react";
import { Card, Chip, PageHead } from "../../../components/ds";
import { ApiError, challans } from "../../../lib/api";
import { useSession } from "../../session";
import { Err, dmy, useLoad } from "../../_ext/ui";

export default function ChallanView() {
  const s = useSession(), { id } = useParams<{ id: string }>();
  const { data: c, error, reload } = useLoad(() => challans.get(s.team.id, id), [s.team.id, id]);
  const [err, setErr] = useState<string>();
  if (!c) return <Err>{error}</Err>;
  const cancel = async () => { if (!window.confirm(`Cancel challan ${c.number}?`)) return; try { await challans.cancel(s.team.id, c.id); await reload(); } catch (e) { setErr(e instanceof ApiError ? e.message : "Could not cancel."); } };
  return (
    <>
      <PageHead title={`Delivery challan ${c.number}`} sub={`${dmy(c.date)}${c.status === "cancelled" ? " · Cancelled" : ""}`} crumbs={[{ href: "/app/challans", label: "Delivery challans" }]} more={[{ label: "Print", icon: "print", onClick: () => window.print(), keep: true }, { label: "Archive", onClick: () => putAway(s.team.id, "challan", c.id, reload), hidden: !!c.archived || !s.can("sales", "delete") }, { label: "Cancel challan", danger: true, onClick: () => void cancel(), hidden: !(c.status === "open" && s.can("sales", "delete")) }]} />
      <Err>{error ?? err}</Err>
      <ArchivedNote kind="challan" id={c.id} show={c.archived} canEdit={s.can("sales", "edit")} onBack={reload} />
      <Card>
        <p style={{ marginTop: 0 }}><strong>Deliver to</strong><br /><Link href={`/app/parties/${c.partyId}`}>{c.partyName}</Link>{c.shipTo?.label ? `, ${c.shipTo.label}` : ""}{(c.partyDelivery || c.partyAddress) && <><br />{c.partyDelivery || c.partyAddress}</>}{c.partyDelivery && <><br /><small className="muted">Billing address: {c.partyAddress || "not written"}</small></>}{(c.shipTo?.contactName || c.shipTo?.phone) && <><br />{[c.shipTo.contactName, c.shipTo.phone && `Phone ${c.shipTo.phone}`].filter(Boolean).join(" · ")}</>}{c.partyGstin && <><br />GSTIN {c.partyGstin}</>}</p>
        <p className="muted">Reason: {c.reason}{c.docId && <> · Against <Link href={`/app/sales-orders/${c.docId}`}>{c.docNumber}</Link></>}{c.status === "cancelled" && <> <Chip tone="red">Cancelled</Chip></>}</p>
        <table className="tbl" style={{ width: "100%" }}>
          <thead><tr><th style={{ textAlign: "left" }}>Item</th><th style={{ textAlign: "right" }}>Quantity</th><th style={{ textAlign: "left" }}>Thaan numbers</th></tr></thead>
          <tbody>{c.lines.map((l) => <tr key={l.id}><td>{l.label}</td><td style={{ textAlign: "right" }}>{l.qty} {l.unit}</td><td>{l.pieces}</td></tr>)}</tbody>
        </table>
        <p>Transporter: {c.transporterName ?? "–"} · LR no: {c.lrNo || "–"} · Vehicle: {c.vehicleNo || "–"}</p>
        {c.note && <p>{c.note}</p>}
        <p className="muted">Goods are not sold by this challan. It does not change stock or accounts.</p>
      </Card>
    </>
  );
}
