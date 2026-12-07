"use client";
import Link from "next/link";
import { useParams } from "next/navigation";
import { useCallback, useEffect, useRef, useState } from "react";
import type { PurchaseOrder } from "@dhagabook/shared";
import { ApiError, api } from "../../../lib/api";
import { purchaseOrders } from "../../../lib/api-purchase";
import { Area, Btn, Card, Empty, Input, Kpi, LinkBtn, PageHead, Sel, Tbl } from "../../../components/ds";
import { useSession } from "../../session";
import { StatusChip, fmtDay, rupee } from "../bits";

type Mode = "" | "receive" | "bill" | "cancel";

export default function PurchaseOrderView() {
  const { id } = useParams<{ id: string }>();
  const s = useSession();
  const [po, setPo] = useState<PurchaseOrder | null>(null);
  const [error, setError] = useState<string>(), [busy, setBusy] = useState(false);
  const [mode, setMode] = useState<Mode>("");
  const [godowns, setGodowns] = useState<{ id: string; name: string }[]>([]);
  const [godownId, setGodown] = useState("");
  const [recv, setRecv] = useState<Record<string, number>>({});
  const [billNo, setBillNo] = useState(""), [reason, setReason] = useState("");
  const key = useRef(crypto.randomUUID());
  const fail = (e: unknown) => setError(e instanceof ApiError ? e.message : "Could not reach the server. Try again.");
  const load = useCallback(() => purchaseOrders.get(s.team.id, id).then((p) => { setPo(p); setGodown((g) => g || p.godownId || ""); }, fail), [s.team.id, id]);
  useEffect(() => { void load(); }, [load]);
  useEffect(() => { void api<{ id: string; name: string }[]>(`/teams/${s.team.id}/masters/godowns`, { auth: true }).then((g) => { setGodowns(g); setGodown((c) => c || g[0]?.id || ""); }, () => undefined); }, [s.team.id]);

  const open = (m: Mode) => {
    setError(undefined); key.current = crypto.randomUUID(); setMode(m === mode ? "" : m);
    if (m === "receive" && po) setRecv(Object.fromEntries(po.lines.map((l) => [l.variantId, l.qty - l.receivedQty])));
  };
  async function run(f: () => Promise<unknown>) {
    setBusy(true); setError(undefined);
    try { await f(); setMode(""); await load(); } catch (e) { fail(e); } finally { setBusy(false); }
  }
  if (!po) return <>{error ? <p className="err" role="alert">{error}</p> : <Empty>Loading…</Empty>}</>;

  const due = po.lines.some((l) => l.receivedQty < l.qty);
  const live = po.status === "draft" || po.status === "sent" || po.status === "part_received";
  const canEdit = s.can("purchase", "edit"), canCreate = s.can("purchase", "create");
  const receiving = po.lines.map((l) => ({ variantId: l.variantId, qty: recv[l.variantId] ?? 0 })).filter((l) => l.qty > 0);
  return (
    <>
      <PageHead title={po.number} sub={<>{po.partyName} · <StatusChip status={po.status} /></>} crumbs={[{ href: "/app/purchase-orders", label: "Purchase orders" }, { label: po.number }]}>
        {canEdit && po.status === "draft" && <Btn kind="secondary" busy={busy} onClick={() => run(() => purchaseOrders.update(s.team.id, po.id, { partyId: po.partyId, date: po.date, expectedDate: po.expectedDate, godownId: po.godownId, note: po.note, status: "sent", lines: po.lines.map((l) => ({ variantId: l.variantId, qty: l.qty, rate: l.rate, taxPct: l.taxPct })) }))}>Mark as ordered</Btn>}
        {canEdit && (po.status === "draft" || po.status === "sent") && <LinkBtn kind="secondary" icon="edit" href={`/app/purchase-orders/${po.id}/edit`}>Edit</LinkBtn>}
        {canEdit && (po.status === "sent" || po.status === "part_received") && <Btn kind="secondary" onClick={() => open("receive")}>Receive goods</Btn>}
        {canCreate && live && due && <Btn onClick={() => open("bill")}>Convert to vendor bill</Btn>}
        {s.can("purchase", "delete") && (po.status === "draft" || po.status === "sent") && <Btn kind="danger" onClick={() => open("cancel")}>Cancel order</Btn>}
      </PageHead>
      {error && <p className="err" role="alert">{error}</p>}
      <div className="grid3">
        <Kpi tone="blue" label="Order date" value={fmtDay(po.date)} note={po.expectedDate ? `Expected ${fmtDay(po.expectedDate)}` : "No expected date"} />
        <Kpi tone="green" label="Received" value={`${po.receivedQty.toLocaleString("en-IN")} of ${po.qty.toLocaleString("en-IN")} m`} />
        <Kpi tone="orange" label="Amount" value={rupee(po.total)} note={po.billNumber ? `Bill ${po.billNumber}` : undefined} />
      </div>
      {mode === "receive" && (
        <Card title="Receive goods" sub="Stock goes into the godown once you confirm.">
          <div className="fgrid c3" style={{ marginTop: 12 }}>
            <Sel label="Goods arrive in" value={godownId} onChange={(e) => setGodown(e.target.value)}>{godowns.map((g) => <option key={g.id} value={g.id}>{g.name}</option>)}</Sel>
            {po.lines.filter((l) => l.receivedQty < l.qty).map((l) => (
              <Input key={l.variantId} label={`${l.label} (${l.qty - l.receivedQty} due)`} type="number" min={0} max={l.qty - l.receivedQty} value={recv[l.variantId] ?? 0} onChange={(e) => setRecv({ ...recv, [l.variantId]: Math.max(0, Math.floor(Number(e.target.value) || 0)) })} />
            ))}
          </div>
          <p style={{ margin: "16px 0 0" }}><Btn busy={busy} disabled={!godownId || receiving.length === 0} onClick={() => run(() => purchaseOrders.receive(s.team.id, po.id, { godownId, lines: receiving }, key.current))}>Confirm receipt</Btn></p>
        </Card>
      )}
      {mode === "bill" && (
        <Card title="Convert to vendor bill" sub="Bills the quantity not yet received and takes that stock in.">
          <div className="fgrid c3" style={{ marginTop: 12 }}>
            <Sel label="Goods arrive in" value={godownId} onChange={(e) => setGodown(e.target.value)}>{godowns.map((g) => <option key={g.id} value={g.id}>{g.name}</option>)}</Sel>
            <Input label="Vendor bill number" maxLength={60} value={billNo} onChange={(e) => setBillNo(e.target.value)} />
          </div>
          <p style={{ margin: "16px 0 0" }}><Btn busy={busy} disabled={!godownId} onClick={() => run(async () => { await purchaseOrders.toBill(s.team.id, po.id, { godownId, vendorBillNo: billNo }, key.current); })}>Create bill</Btn></p>
        </Card>
      )}
      {mode === "cancel" && (
        <Card title="Cancel this order">
          <div style={{ marginTop: 12, maxWidth: 480 }}><Area label="Reason" rows={2} maxLength={300} value={reason} onChange={(e) => setReason(e.target.value)} /></div>
          <p style={{ margin: "16px 0 0" }}><Btn kind="danger" busy={busy} disabled={reason.trim().length < 3} onClick={() => run(() => purchaseOrders.cancel(s.team.id, po.id, reason.trim()))}>Cancel order</Btn></p>
        </Card>
      )}
      <Card title="Items" sub={po.note || undefined}>
        <div style={{ marginTop: 12 }}>
          <Tbl min={640} head={[{ label: "Item" }, { label: "Ordered (m)", right: true }, { label: "Received (m)", right: true }, { label: "Rate", right: true }, { label: "Tax %", right: true }, { label: "Amount", right: true }]}
            foot={<tfoot><tr><td colSpan={5}>Total</td><td className="r">{rupee(po.total)}</td></tr></tfoot>}>
            {po.lines.map((l) => <tr key={l.id}><td>{l.label}</td><td className="r">{l.qty}</td><td className="r">{l.receivedQty}</td><td className="r">{rupee(l.rate)}</td><td className="r">{l.taxPct}</td><td className="r">{rupee(l.taxable)}</td></tr>)}
          </Tbl>
        </div>
        {po.status === "cancelled" && <p className="sub" style={{ margin: "12px 0 0" }}>Cancelled: {po.cancelReason}</p>}
        {po.billId && <p className="sub" style={{ margin: "12px 0 0" }}>Billed as <Link href={`/app/vendor-bills/${po.billId}`}>{po.billNumber}</Link>.</p>}
      </Card>
    </>
  );
}
