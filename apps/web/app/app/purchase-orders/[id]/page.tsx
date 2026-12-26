"use client";
import { ArchivedNote } from "../../../components/archive-list";
import { toArchive } from "../../../lib/archive-words";
import Link from "next/link";
import { useParams, useRouter } from "next/navigation";
import { useCallback, useEffect, useRef, useState } from "react";
import { fmtQty, roundQty, whatsappLink, type Company, type DeleteBlocker, type PartyDetail, type PurchaseOrder, type SalesDoc } from "@dhagabook/shared";
import { ApiError, api, parties, sales, settings } from "../../../lib/api";
import { QuickPay } from "../../../components/quick-pay";
import { purchaseOrders } from "../../../lib/api-purchase";
import { Area, Btn, Card, Input, LinkBtn, PageHead, Sel, SkelBlock, Tbl } from "../../../components/ds";
import { useSession } from "../../session";
import { StatusChip, fmtDay, rupee } from "../bits";
import { Blockers } from "../../../components/delete-flow";
import { PoPaper } from "../po-paper";
import { downloadBlob, paperToPdf } from "../../../lib/pdf";
import { unitOf } from "../../../lib/catalog";

type Mode = "" | "receive" | "cancel";

export default function PurchaseOrderView() {
  const { id } = useParams<{ id: string }>();
  const s = useSession();
  const router = useRouter();
  const [po, setPo] = useState<PurchaseOrder | null>(null);
  const [error, setError] = useState<string>(), [busy, setBusy] = useState(false), [notice, setNotice] = useState<string>();
  const [mode, setMode] = useState<Mode>("");
  const [godowns, setGodowns] = useState<{ id: string; name: string }[]>([]);
  const [godownId, setGodown] = useState("");
  const [recv, setRecv] = useState<Record<string, number>>({});
  /** Items the person typed or scanned. The rest still show the full quantity due, which the first scan clears: scanning counts from zero. */
  const counted = useRef<Set<string> | null>(null);
  const [billNo, setBillNo] = useState(""), [reason, setReason] = useState("");
  const [code, setCode] = useState(""), [scanMsg, setScanMsg] = useState<{ ok: boolean; t: string }>(), [makeBill, setMakeBill] = useState(false);
  const [bills, setBills] = useState<SalesDoc[]>([]), [pay, setPay] = useState<SalesDoc | null>(null);
  const [co, setCo] = useState<Company | null>(null), [vendor, setVendor] = useState<PartyDetail | null>(null);
  const key = useRef(crypto.randomUUID());
  const fail = (e: unknown) => setError(e instanceof ApiError ? e.message : "Could not reach the server. Try again.");
  const load = useCallback(() => purchaseOrders.get(s.team.id, id).then((p) => { setPo(p); setGodown((g) => g || p.godownId || ""); }, fail), [s.team.id, id]);
  const [stop, setStop] = useState<DeleteBlocker[] | null>(null);
  useEffect(() => { void load(); }, [load]);
  useEffect(() => { if (mode === "cancel") void purchaseOrders.deleteCheck(s.team.id, id).then((r) => setStop(r.blockers), () => setStop([])); }, [mode, s.team.id, id]);
  useEffect(() => { if (po && po.status !== "cancelled" && new URLSearchParams(window.location.search).get("cancel") === "1") setMode("cancel"); }, [po?.status]);
  useEffect(() => { void api<{ id: string; name: string }[]>(`/teams/${s.team.id}/masters/godowns`, { auth: true }).then((g) => { setGodowns(g); setGodown((c) => c || g[0]?.id || ""); }, () => undefined); }, [s.team.id]);

  const open = (m: Mode) => {
    setError(undefined); key.current = crypto.randomUUID(); setMode(m === mode ? "" : m);
    if (m === "receive") { counted.current = null; setRecv(Object.fromEntries(po!.lines.map((l) => [l.variantId, roundQty(l.qty - l.receivedQty)]))); setScanMsg(undefined); setCode(""); }
    window.scrollTo({ top: 0, behavior: "smooth" }); // the form opens at the top of the page; take the person there
  };
  async function run(f: () => Promise<unknown>) {
    setBusy(true); setError(undefined);
    try { await f(); setMode(""); await load(); } catch (e) { fail(e); } finally { setBusy(false); }
  }
  /** A barcode reader types the code and presses Enter: every scan counts one piece of that item as arrived. */
  async function scanIn(e: React.FormEvent) {
    e.preventDefault();
    const q = code.trim(); if (!q || !po) return;
    setCode("");
    const found = await sales.items(s.team.id, q, po.partyId, undefined, true).catch(() => []);
    const f = found.find((i) => i.sku.toLowerCase() === q.toLowerCase()) ?? found[0];
    if (!f) return setScanMsg({ ok: false, t: `No product has the barcode ${q}.` });
    const l = po.lines.find((x) => x.variantId === f.variantId);
    if (!l) return setScanMsg({ ok: false, t: `${f.name} ${f.colour} ${f.size} is not on this order.` });
    const dueQty = roundQty(l.qty - l.receivedQty), have = counted.current?.has(l.variantId) ? recv[l.variantId] ?? 0 : 0;
    if (have >= dueQty) return setScanMsg({ ok: false, t: `${l.label}: all ${fmtQty(dueQty)} have already been counted in.` });
    const kept = counted.current ?? new Set<string>();
    counted.current = new Set([...kept, l.variantId]);
    setRecv((r) => ({ ...Object.fromEntries(Object.entries(r).map(([v, n]) => [v, kept.has(v) ? n : 0])), [l.variantId]: roundQty(have + 1) }));
    setScanMsg({ ok: true, t: `${l.label}: ${fmtQty(have + 1)} of ${fmtQty(dueQty)}` });
  }
  const vendorId = po?.partyId;
  useEffect(() => { void settings.company(s.team.id).then(setCo, () => undefined); }, [s.team.id]);
  useEffect(() => { if (vendorId) void parties.get(s.team.id, vendorId).then(setVendor, () => undefined); }, [vendorId, s.team.id]);
  const billKey = (po?.bills ?? []).map((b) => b.id).join(",");
  const loadBills = useCallback(() => { const ids = billKey ? billKey.split(",") : []; return Promise.all(ids.map((b) => sales.getBill(s.team.id, b).catch(() => null))).then((r) => setBills(r.filter((b): b is SalesDoc => !!b))); }, [billKey, s.team.id]);
  useEffect(() => { void loadBills(); }, [loadBills]);
  if (!po) return <>{error ? <p className="err" role="alert">{error}</p> : <SkelBlock />}</>;

  const due = po.lines.some((l) => l.receivedQty < l.qty), unbilled = po.lines.some((l) => l.billedQty < l.receivedQty);
  const canEdit = s.can("purchase", "edit"), canCreate = s.can("purchase", "create");
  const receiving = po.lines.map((l) => ({ variantId: l.variantId, qty: recv[l.variantId] ?? 0 })).filter((l) => l.qty > 0);
  const open_ = po.status === "sent" || po.status === "part_received";
  const placeOrder = () => run(() => purchaseOrders.update(s.team.id, po.id, { partyId: po.partyId, date: po.date, expectedDate: po.expectedDate, godownId: po.godownId, note: po.note, status: "sent", lines: po.lines.map((l) => ({ variantId: l.variantId, qty: l.qty, rate: l.rate, taxPct: l.taxPct })) }));
  const vendorPhone = vendor?.phone ?? "";
  const msg = `Hello ${po.partyName}, please find purchase order ${po.number} dated ${fmtDay(po.date)} for ${rupee(po.total)}${po.expectedDate ? `, needed by ${fmtDay(po.expectedDate)}` : ""}. Thank you.`;
  const billTotal = bills.reduce((a, b) => a + b.total, 0), owed = bills.reduce((a, b) => a + b.outstanding, 0);
  const billStatus = bills.length ? (owed <= 0 ? "Paid in full" : `${rupee(owed)} to pay`) : "Not billed yet";
  // Fully received is worked out from the quantities, so an order never sits at "Placed" with every metre in.
  const shownStatus = (po.status === "sent" || po.status === "part_received") ? (po.lines.length > 0 && po.lines.every((l) => l.receivedQty >= l.qty) ? "received" : po.lines.some((l) => l.receivedQty > 0) ? "part_received" : po.status) : po.status;
  const status: [string, string][] = [
    ["Order", po.status === "draft" ? "Draft, not sent" : po.status === "cancelled" ? "Cancelled" : shownStatus === "part_received" ? "Partly received" : shownStatus === "received" ? "Received" : "Placed"],
    ["Goods", `${po.receivedQty.toLocaleString("en-IN")} of ${po.qty.toLocaleString("en-IN")}${unitOf(po.lines) ? ` ${unitOf(po.lines)}` : ""} received`],
    ["Bills", bills.length ? `${bills.length} bill${bills.length === 1 ? "" : "s"}, ${rupee(billTotal)} in all` : "Not billed yet"],
    ["Payment", billStatus],
  ];
  return (
    <>
      <PageHead title={po.number} sub={<>{po.partyName} · <StatusChip status={shownStatus} /></>} crumbs={[{ href: "/app/purchase-orders", label: "Purchase orders" }, { label: po.number }]} primary={po.status === "draft" || po.status === "sent" || po.status === "part_received" ? { label: "Send to supplier", icon: "chat", onClick: () => window.open(whatsappLink(vendorPhone, msg), "_blank", "noopener"), inline: true } : undefined}
        more={[
          { label: "Edit", icon: "edit", href: `/app/purchase-orders/${po.id}/edit`, keep: true, hidden: !(canEdit && (po.status === "draft" || po.status === "sent")) },
          { label: "Print", icon: "print", href: `/app/purchase-orders/${po.id}/print?auto=1`, keep: true },
          { label: "Download PDF", icon: "download", keep: true, onClick: () => void paperToPdf([...document.querySelectorAll<HTMLElement>(".sl-inv")]).then((b) => downloadBlob(b, `${po.number.replace(/[^\w.-]+/g, "-")}.pdf`), () => setError("Could not make the PDF. Try Print, then Save as PDF.")) },
          { label: "Email supplier", icon: "share", href: `mailto:${vendor?.email ?? ""}?subject=${encodeURIComponent(`Purchase order ${po.number}`)}&body=${encodeURIComponent(msg)}`, hidden: po.status === "cancelled" || !vendor?.email },
          { label: "Copy message", icon: "chat", onClick: () => void navigator.clipboard.writeText(msg).then(() => setNotice("Message copied. Paste it in WhatsApp, SMS or email."), () => setError("Could not copy. Select the text and copy it yourself.")), hidden: po.status === "cancelled" },
          { label: "Duplicate order", icon: "receipt", href: `/app/purchase-orders/new?copy=${po.id}`, hidden: !canCreate },
        ]} />
      <ArchivedNote kind="po" id={po.id} show={po.archived} canEdit={s.can("purchase", "edit")} onBack={load} />
      {notice && <p className="ok" role="status">{notice}</p>}
      {error && <p className="err" role="alert">{error}</p>}
      {mode === "receive" && (
        <Card title="Receive goods" sub="Type what came in for each item, or scan each roll or piece. Stock goes up when you confirm." action={<Btn kind="secondary" onClick={() => { counted.current = new Set(po.lines.map((l) => l.variantId)); setRecv(Object.fromEntries(po.lines.map((l) => [l.variantId, roundQty(l.qty - l.receivedQty)]))); }}>Receive everything due</Btn>}>
          <div className="fgrid c2" style={{ marginTop: 4 }}>
            <Sel label="Goods arrive in" value={godownId} onChange={(e) => setGodown(e.target.value)}>{godowns.map((g) => <option key={g.id} value={g.id}>{g.name}</option>)}</Sel>
            <form onSubmit={(e) => void scanIn(e)}><Input label="Scan barcode or SKU" autoFocus value={code} onChange={(e) => setCode(e.target.value)} placeholder="Scan, or type the code and press Enter" /></form>
          </div>
          {scanMsg && <p role="status" className={scanMsg.ok ? "ok" : "err"} style={{ margin: "8px 0 0" }}>{scanMsg.t}</p>}
          <div style={{ marginTop: 12 }}>
            <Tbl cards min={520} head={[{ label: "Item" }, { label: "Ordered", right: true }, { label: "Already in", right: true }, { label: "Due", right: true }, { label: "Receiving now", right: true, w: 150 }]}>
              {po.lines.filter((l) => l.receivedQty < l.qty).map((l) => {
                const dueQty = roundQty(l.qty - l.receivedQty);
                return (
                  <tr key={l.variantId}>
                    <td className="b">{l.label}</td><td className="r">{fmtQty(l.qty)}</td><td className="r">{fmtQty(l.receivedQty)}</td><td className="r">{fmtQty(dueQty)}</td>
                    <td className="r"><input className="r" style={{ width: 110, minHeight: 40, textAlign: "end", border: "1px solid var(--ctl)", borderRadius: 10, padding: "0 10px", font: "400 14px Inter,system-ui,sans-serif" }} aria-label={`Received now of ${l.label}`} type="number" min={0} step="any" inputMode="decimal" max={dueQty} value={recv[l.variantId] ?? 0} onChange={(e) => { counted.current = new Set([...(counted.current ?? []), l.variantId]); setRecv({ ...recv, [l.variantId]: Math.min(dueQty, Math.max(0, roundQty(Number(e.target.value) || 0))) }); }} /></td>
                  </tr>);
              })}
            </Tbl>
          </div>
          {canCreate && due && <label className="chk" style={{ marginTop: 14 }}><input type="checkbox" checked={makeBill} onChange={() => setMakeBill(!makeBill)} />The purchase bill has arrived: make the bill now from what was counted</label>}
          {canCreate && due && makeBill && <div style={{ maxWidth: 320, marginTop: 8 }}><Input label="Supplier bill number (optional)" maxLength={60} value={billNo} onChange={(e) => setBillNo(e.target.value)} /></div>}
          <div style={{ margin: "16px 0 0", display: "flex", gap: 8, alignItems: "center", flexWrap: "wrap", justifyContent: "flex-end" }}>
            <span className="muted" style={{ marginInlineEnd: "auto" }}>{receiving.reduce((a, l) => a + l.qty, 0).toLocaleString("en-IN")} counted in</span>
            <Btn kind="secondary" onClick={() => setMode("")}>Close</Btn>
            <Btn busy={busy} disabled={!godownId || receiving.length === 0} onClick={() => run(() => (makeBill && canCreate && due ? purchaseOrders.toBill(s.team.id, po.id, { godownId, vendorBillNo: billNo, lines: receiving }, key.current) : purchaseOrders.receive(s.team.id, po.id, { godownId, lines: receiving }, key.current)))}>Confirm receipt</Btn>
          </div>
        </Card>
      )}
      {mode === "cancel" && (
        <Card title="Cancel this order">
          {stop && stop.length > 0 && <Blockers list={stop} title="This cannot be cancelled yet. Do these first" />}
          <div style={{ marginTop: 12, maxWidth: 480 }}><Area label="Reason" rows={2} maxLength={300} value={reason} onChange={(e) => setReason(e.target.value)} /></div>
          <p style={{ margin: "16px 0 0", display: "flex", gap: 8 }}><Btn kind="danger" busy={busy} disabled={reason.trim().length < 3 || stop === null || stop.length > 0} onClick={() => run(() => purchaseOrders.cancel(s.team.id, po.id, reason.trim()))}>Cancel order</Btn><Btn kind="secondary" onClick={() => setMode("")}>Keep order</Btn></p>
        </Card>
      )}
      <div className="sl-form po-page">
        <PoPaper po={po} co={co} vendor={vendor} />
        <div className="sl-side">
          <Card title="Status"><div className="sl-rows">{status.map(([k, v]) => <div className="tr" key={k}><span>{k}</span><strong>{v}</strong></div>)}</div></Card>
          {po.source && <Card title="Made for"><div className="sl-rows"><div className="tr"><Link href={`/app/${po.source.kind === "sales_order" ? "sales-orders" : po.source.kind === "production" ? "production-plan" : "job-work"}/${po.source.id}`}>{po.source.kind === "sales_order" ? "Sales order" : po.source.kind === "production" ? "Production" : "Job work"} {po.source.number}</Link></div></div></Card>}
          <Card title="Next steps">
            <div className="stack" style={{ gap: 10 }}>
              {po.status === "draft" && canEdit && <Btn busy={busy} onClick={() => void placeOrder()}>Place order</Btn>}
              {canCreate && (open_ || po.status === "received") && !due && unbilled && <Btn busy={busy} disabled={!godownId} onClick={() => run(async () => { await purchaseOrders.toBill(s.team.id, po.id, { godownId, vendorBillNo: billNo, lines: [] }, key.current); })}>Bill the goods received</Btn>}
              {canEdit && open_ && due && <Btn onClick={() => open("receive")}>Receive goods</Btn>}
              {bills.filter((b) => b.outstanding > 0).map((b) => s.can("payments", "create") && <Btn key={`p${b.id}`} onClick={() => setPay(b)}>Pay {b.number} {rupee(b.outstanding)}</Btn>)}
              {bills.map((b) => <LinkBtn key={b.id} kind="secondary" href={`/app/vendor-bills/${b.id}`}>Open bill {b.number}, {rupee(b.total)}{b.outstanding > 0 ? `, ${rupee(b.outstanding)} due` : ", paid"}</LinkBtn>)}
              {s.can("purchase", "delete") && po.status === "draft" && <Btn kind="danger" busy={busy} onClick={() => { if (window.confirm(`Delete this draft? ${toArchive()}`)) { setBusy(true); setError(undefined); purchaseOrders.removeDraft(s.team.id, po.id).then(() => router.push("/app/purchase-orders"), (e) => { fail(e); setBusy(false); }); } }}>Delete draft</Btn>}
              {s.can("purchase", "delete") && (po.status === "sent") && <Btn kind="danger" onClick={() => open("cancel")}>Cancel order</Btn>}
            </div>
          </Card>
        </div>
      </div>
      {pay && <QuickPay d={pay} onClose={() => setPay(null)} onDone={() => void loadBills()} />}
    </>
  );
}
