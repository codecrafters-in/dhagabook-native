"use client";
import Link from "next/link";
import { useParams } from "next/navigation";
import { useCallback, useEffect, useRef, useState } from "react";
import type { SalesDoc } from "@dhagabook/shared";
import { ApiError, api, sales } from "../../../lib/api";
import { inr } from "../../../lib/money";
import { Button, ErrorText, Field, Notice, Select, Skeleton } from "../../../components/ui";
import { useSession } from "../../session";

const KIND: Record<string, string> = { quotation: "Quotation", order: "Order", invoice: "Invoice", credit_note: "Credit note", bill: "Purchase bill", debit_note: "Debit note" };

export default function SaleView() {
  const { id } = useParams<{ id: string }>();
  const s = useSession();
  const [d, setD] = useState<SalesDoc | null>(null);
  const [error, setError] = useState<string>(), [done, setDone] = useState<string>();
  const [mode, setMode] = useState<"" | "cancel" | "credit" | "convert">("");
  const [reason, setReason] = useState("");
  const [godowns, setGodowns] = useState<{ id: string; name: string }[]>([]);
  const [godownId, setGodown] = useState("");
  const [back, setBack] = useState<Record<string, number>>({});
  const [restock, setRestock] = useState(true);
  const key = useRef(crypto.randomUUID());
  const load = useCallback(() => sales.get(s.team.id, id).then(setD, (e) => setError(e instanceof ApiError ? e.message : "Could not load.")), [s.team.id, id]);
  useEffect(() => { void load(); void api<{ id: string; name: string }[]>(`/teams/${s.team.id}/masters/godowns`, { auth: true }).then((g) => { setGodowns(g); setGodown(g[0]?.id ?? ""); }); }, [load, s.team.id]);
  if (!d) return <div className="card" aria-busy="true"><ErrorText>{error}</ErrorText><Skeleton h={140} /></div>;

  const run = async (f: () => Promise<SalesDoc>, msg: string) => {
    setError(undefined); setDone(undefined);
    try { const r = await f(); setMode(""); setReason(""); key.current = crypto.randomUUID(); if (r.id === d.id) setD(r); else { setDone(msg); await load(); window.location.href = `/app/sales/${r.id}`; } }
    catch (e) { setError(e instanceof ApiError ? e.message : "Could not reach the server. Press the button again: it will not make a second document."); }
  };
  const editable = (d.kind === "quotation" && d.status === "draft") || (d.kind === "order" && d.status === "confirmed");
  const canConvert = (d.kind === "quotation" && d.status === "draft") || (d.kind === "order" && d.status === "confirmed");
  const canCancel = d.status !== "cancelled" && d.kind !== "credit_note" && d.kind !== "debit_note" && d.status !== "converted" && d.status !== "invoiced" && s.can("sales", "delete");
  const canCredit = (d.kind === "invoice" || d.kind === "bill") && d.status !== "cancelled" && s.can("sales", "create");
  const share = `${KIND[d.kind]} ${d.number} for ${d.partyName}: ₹${inr(d.total)}`;
  return (
    <>
      <div className="page-h"><div><p className="muted" style={{ margin: 0 }}><Link href={d.kind === "bill" || d.kind === "debit_note" ? "/app/purchase" : "/app/sales"}>{d.kind === "bill" || d.kind === "debit_note" ? "Purchase" : "Sales"}</Link></p><h1>{KIND[d.kind]} {d.number}</h1></div>
        <span className="inline">
          <Link className="btn ghost sm" href={`/app/sales/${d.id}/print`}>Print</Link>
          <a className="btn ghost sm" href={`https://wa.me/?text=${encodeURIComponent(share)}`} target="_blank" rel="noreferrer">WhatsApp</a>
          {editable && s.can("sales", "edit") && <Link className="btn ghost sm" href={`/app/sales/${d.id}/edit`}>Edit</Link>}
        </span>
      </div>
      <ErrorText>{error}</ErrorText><Notice>{done}</Notice>
      <section className="card">
        <p style={{ marginTop: 0 }}><span className="badge">{d.status}</span> <span className="badge">{d.book.toUpperCase()}</span> {d.chPercent ? <span className="badge">CH share {d.chPercent}%</span> : null}</p>
        <p><strong>{d.partyName}</strong> · {d.date}{d.dueDate ? ` · due ${d.dueDate}` : ""}</p>
        {d.cancelReason && <p className="err">Cancelled: {d.cancelReason}</p>}
        <div className="tbl-wrap" tabIndex={0}><table className="tbl"><thead><tr><th>Item</th><th className="num">Qty</th><th className="num">Rate</th><th className="num">Tax %</th><th className="num">Amount</th></tr></thead><tbody>
          {d.lines.map((l) => <tr key={l.id}><td>{l.label}</td><td className="num">{l.qty}</td><td className="num">{inr(l.rate)}</td><td className="num">{l.taxPct}</td><td className="num">{inr(l.taxable)}</td></tr>)}
        </tbody></table></div>
        <dl style={{ display: "grid", gridTemplateColumns: "1fr auto", gap: "4px 16px", maxWidth: 320, marginInlineStart: "auto" }}>
          <dt>Subtotal</dt><dd className="num" style={{ margin: 0 }}>{inr(d.subtotal)}</dd>
          {d.cgst > 0 && <><dt>CGST</dt><dd className="num" style={{ margin: 0 }}>{inr(d.cgst)}</dd><dt>SGST</dt><dd className="num" style={{ margin: 0 }}>{inr(d.sgst)}</dd></>}
          {d.igst > 0 && <><dt>IGST</dt><dd className="num" style={{ margin: 0 }}>{inr(d.igst)}</dd></>}
          {d.roundOff !== 0 && <><dt>Round off</dt><dd className="num" style={{ margin: 0 }}>{inr(d.roundOff)}</dd></>}
          <dt><strong>Total</strong></dt><dd className="num" style={{ margin: 0 }} data-testid="total"><strong>{inr(d.total)}</strong></dd>
        </dl>
        {d.note && <p className="muted">{d.note}</p>}
      </section>
      {d.related.length > 0 && <section className="card" style={{ marginTop: 16 }}><h2 style={{ marginTop: 0 }}>Linked documents</h2><ul style={{ margin: 0, paddingInlineStart: 18 }}>{d.related.map((r) => <li key={r.id}><Link href={`/app/sales/${r.id}`}>{KIND[r.kind]} {r.number}</Link> · {r.book.toUpperCase()} · {r.status} · {inr(r.total)}</li>)}</ul></section>}
      <div className="inline" style={{ marginTop: 16 }}>
        {canConvert && s.can("sales", "create") && <Button onClick={() => (d.kind === "quotation" ? void run(() => sales.convert(s.team.id, d.id, {}, key.current), "Order created.") : setMode("convert"))}>{d.kind === "quotation" ? "Convert to order" : "Make invoice"}</Button>}
        {canCredit && <Button variant="ghost" onClick={() => setMode(mode === "credit" ? "" : "credit")}>{d.kind === "bill" ? "Debit note" : "Credit note"}</Button>}
        {canCancel && <Button variant="danger" onClick={() => setMode(mode === "cancel" ? "" : "cancel")}>Cancel {(KIND[d.kind] ?? "").toLowerCase()}</Button>}
      </div>
      {mode === "convert" && (
        <form className="card" style={{ marginTop: 12 }} onSubmit={(e) => { e.preventDefault(); void run(() => sales.convert(s.team.id, d.id, { godownId }, key.current), "Invoice issued."); }}>
          <Select label="Goods leave from" value={godownId} onChange={(e) => setGodown(e.target.value)}>{godowns.map((g) => <option key={g.id} value={g.id}>{g.name}</option>)}</Select>
          <Button type="submit">Issue invoice{d.chPercent ? " and CH bill" : ""}</Button>
        </form>
      )}
      {mode === "cancel" && (
        <form className="card" style={{ marginTop: 12 }} onSubmit={(e) => { e.preventDefault(); void run(() => sales.cancel(s.team.id, d.id, reason), ""); }}>
          <Field label="Reason" required minLength={3} maxLength={300} value={reason} onChange={(e) => setReason(e.target.value)} />
          <Button type="submit" variant="danger">Confirm cancel</Button>
        </form>
      )}
      {mode === "credit" && (
        <form className="card" style={{ marginTop: 12 }} onSubmit={(e) => { e.preventDefault(); const lines = Object.entries(back).filter(([, q]) => q > 0).map(([variantId, qty]) => ({ variantId, qty })); void run(() => sales.creditNote(s.team.id, d.id, { reason, godownId: restock ? godownId : null, lines }, key.current), "Note issued."); }}>
          <div className="tbl-wrap" tabIndex={0}><table className="tbl"><thead><tr><th>Item</th><th className="num">Sold</th><th className="num">Returned</th></tr></thead><tbody>
            {d.lines.map((l) => { const left = l.qty - (d.credited[l.variantId] ?? 0); return <tr key={l.id}><td>{l.label}</td><td className="num">{l.qty}</td><td className="num"><input aria-label={`Return of ${l.sku}`} type="number" min={0} max={left} value={back[l.variantId] ?? ""} onChange={(e) => setBack({ ...back, [l.variantId]: Number(e.target.value) })} style={{ width: 70, minHeight: 36, textAlign: "end" }} /></td></tr>; })}
          </tbody></table></div>
          <Field label="Reason" required minLength={3} maxLength={300} value={reason} onChange={(e) => setReason(e.target.value)} />
          <label className="inline"><input type="checkbox" checked={restock} onChange={() => setRestock(!restock)} /> {d.kind === "bill" ? "Take the pieces out of stock" : "Put the pieces back in stock"} ({godowns.find((g) => g.id === godownId)?.name})</label>
          <Button type="submit" disabled={!Object.values(back).some((q) => q > 0)}>Issue credit note</Button>
        </form>
      )}
    </>
  );
}
