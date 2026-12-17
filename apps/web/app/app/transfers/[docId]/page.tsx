"use client";
import { useParams } from "next/navigation";
import { useCallback, useEffect, useState } from "react";
import type { TransferDetail } from "@dhagabook/shared";
import { ApiError, stock } from "../../../lib/api";
import { Btn, Card, Chip, PageHead, SkelBlock, Tbl } from "../../../components/ds";
import { dmy, qty } from "../../../components/acct-ui";
import { useSession } from "../../session";

const LABEL = { transit: "On the way", received: "Received", cancelled: "Cancelled" } as const;
const TONE = { transit: "yellow", received: "green", cancelled: "grey" } as const;

/** One transfer: what was sent, what has arrived per product, receive any part now, print the challan, or cancel what is still on the way. */
export default function TransferPage() {
  const { docId } = useParams<{ docId: string }>();
  const s = useSession();
  const [t, setT] = useState<TransferDetail | null>(null), [error, setError] = useState<string>();
  const [got, setGot] = useState<Record<string, string>>({}), [busy, setBusy] = useState(false);
  const load = useCallback(() => stock.transferDetail(s.team.id, docId).then((x) => { setT(x); setGot({}); setError(undefined); }, (e) => setError(e instanceof ApiError ? e.message : "Could not load this transfer.")), [s.team.id, docId]);
  useEffect(() => { void load(); }, [load]);
  if (!t) return error ? <p className="err" role="alert">{error}</p> : <SkelBlock />;
  const canReceive = t.status === "transit" && s.can("stock", "create");
  const canCancel = t.status === "transit" && s.can("stock", "edit");
  const canReverse = t.status === "received" && s.can("stock", "create");
  const failed = (e: unknown, d: string) => setError(e instanceof ApiError ? e.message : d);
  const receive = async () => {
    const lines = t.lines.map((l) => ({ variantId: l.variantId, qty: Number(got[l.variantId] ?? l.due) })).filter((l) => l.qty > 0);
    if (!lines.length) return setError("Enter the quantity that arrived");
    setBusy(true); setError(undefined);
    try { setT(await stock.receiveTransferLines(s.team.id, docId, lines)); setGot({}); } catch (e) { failed(e, "Could not receive."); } finally { setBusy(false); }
  };
  const cancel = () => {
    if (!window.confirm(`Cancel ${t.number}? What has not arrived yet goes back to ${t.from}.`)) return;
    setBusy(true); setError(undefined);
    stock.cancelTransfer(s.team.id, docId).then(load, (e) => failed(e, "Could not cancel.")).finally(() => setBusy(false));
  };
  const reverse = () => {
    if (!window.confirm(`Send ${t.number} back? A new transfer from ${t.to} to ${t.from} is made with the same items.`)) return;
    setBusy(true); setError(undefined);
    stock.reverseTransfer(s.team.id, docId).then(() => { window.location.href = "/app/transfers"; }, (e) => { failed(e, "Could not reverse."); setBusy(false); });
  };
  return (
    <>
      <PageHead title={t.number} sub={<>{t.from} to {t.to} · {dmy(t.date)} · <Chip tone={TONE[t.status]}>{LABEL[t.status]}</Chip></>} crumbs={[{ href: "/app/transfers", label: "Transfers" }, { label: t.number }]} more={[
          { label: "Print challan", icon: "print", href: `/app/transfers/${docId}/print?auto=1`, keep: true },
          { label: "Send back", onClick: reverse, keep: true, disabled: busy, hidden: !canReverse },
          { label: "Cancel transfer", danger: true, onClick: cancel, disabled: busy, hidden: !canCancel },
        ]} />
      {error && <p className="err" role="alert">{error}</p>}
      <Card title="Products" sub={canReceive ? "Type what arrived for each product, or leave the full quantity to receive all that is still to come." : undefined}>
        <Tbl min={560} head={[{ label: "Product" }, { label: "Sent", right: true }, { label: "Arrived", right: true }, { label: "Still to come", right: true }, ...(canReceive ? [{ label: "Arrived now", right: true, w: 140 }] : [])]}>
          {t.lines.map((l) => (
            <tr key={l.variantId}><td className="b">{l.label}</td><td className="r">{qty(l.sent)}</td><td className="r">{qty(l.received)}</td><td className="r">{qty(l.due)}</td>
              {canReceive && <td className="r">{l.due > 0 ? <input className="cnt-in" type="number" min={0} max={l.due} step="any" inputMode="decimal" aria-label={`Arrived now, ${l.label}`} placeholder={String(l.due)} value={got[l.variantId] ?? ""} onChange={(e) => setGot({ ...got, [l.variantId]: e.target.value })} /> : null}</td>}</tr>
          ))}
        </Tbl>
        {canReceive && <p style={{ margin: "12px 0 0", display: "flex", gap: 8, flexWrap: "wrap" }}><Btn busy={busy} onClick={() => void receive()}>Receive</Btn></p>}
      </Card>
      {t.status === "cancelled" && <p className="sub">This transfer was cancelled. Stock that had not arrived went back to {t.from}.</p>}
    </>
  );
}
