"use client";
import { ArchivedNote } from "../../../components/archive-list";
import Link from "next/link";
import { useParams } from "next/navigation";
import { useEffect, useState } from "react";
import { whatsappLink, type AccountInfo, type PaymentInfo } from "@dhagabook/shared";
import { ApiError, parties, payments } from "../../../lib/api";
import { Btn, Card, PageHead, SkelBlock } from "../../../components/ds";
import { fmtDay, rs2 } from "../../../components/sales-bits";
import { useSession } from "../../session";
import { Attachments } from "../../../components/attachments";

const MODE: Record<string, string> = { cash: "Cash", upi: "UPI", bank: "Bank transfer", cheque: "Cheque", card: "Card" };

export default function PaymentView() {
  const { id } = useParams<{ id: string }>();
  const s = useSession();
  const [p, setP] = useState<PaymentInfo | null>(null);
  const [acct, setAcct] = useState<AccountInfo | null>(null);
  const [phone, setPhone] = useState("");
  const [error, setError] = useState<string>();
  const [editing, setEditing] = useState(false), [ed, setEd] = useState({ date: "", mode: "cash", reference: "", note: "", accountId: "" }), [accts, setAccts] = useState<AccountInfo[]>([]);
  const [asking, setAsking] = useState(false), [reason, setReason] = useState(""), [busy, setBusy] = useState(false);
  useEffect(() => { void payments.get(s.team.id, id).then(setP, (e) => setError(e instanceof ApiError ? e.message : "Could not load.")); }, [s.team.id, id]);
  useEffect(() => {
    if (!p) return;
    void parties.accounts(s.team.id).then((a) => setAcct(a.find((x) => x.id === p.accountId) ?? null), () => undefined);
    void parties.get(s.team.id, p.partyId).then((x) => setPhone(x.phone), () => undefined);
  }, [p, s.team.id]);
  useEffect(() => { if (p?.status === "confirmed" && new URLSearchParams(window.location.search).get("cancel") === "1") setAsking(true); }, [p?.status]);
  const [auto, setAuto] = useState(false);
  useEffect(() => {
    if (!p || auto) return; setAuto(true);
    const q = new URLSearchParams(window.location.search);
    if (q.get("edit") === "1" && p.status === "confirmed") { setEd({ date: p.date, mode: p.mode, reference: p.reference, note: p.note, accountId: p.accountId }); void parties.accounts(s.team.id).then(setAccts, () => undefined); setEditing(true); }
    if (q.get("print") === "1") setTimeout(() => window.print(), 400);
    if (q.get("share") === "1") setTimeout(() => document.getElementById("pay-wa")?.click(), 400);
  }, [p, auto, s.team.id]);
  function startEdit() { if (!p) return; setEd({ date: p.date, mode: p.mode, reference: p.reference, note: p.note, accountId: p.accountId }); void parties.accounts(s.team.id).then(setAccts, () => undefined); setEditing(true); }
  async function saveEdit(e: React.FormEvent) {
    e.preventDefault(); setBusy(true); setError(undefined);
    try { setP(await payments.edit(s.team.id, id, ed)); setEditing(false); } catch (x) { setError(x instanceof ApiError ? x.message : "Could not save. Try again."); } finally { setBusy(false); }
  }
  if (!p) return error ? <Card title="Receipt"><p className="err" role="alert">{error}</p></Card> : <SkelBlock lines={6} />;
  const isReceipt = p.kind === "receipt";
  const msg = `${isReceipt ? "Receipt" : "Payment"} ${p.number}: ${rs2(p.amount)} ${isReceipt ? "received from" : "paid to"} ${p.partyName} on ${fmtDay(p.date, true)} by ${MODE[p.mode] ?? p.mode}. Thank you.`;
  const wa = whatsappLink(phone, msg);
  async function cancel(e: React.FormEvent) {
    e.preventDefault(); setBusy(true); setError(undefined);
    try { setP(await payments.cancel(s.team.id, id, reason)); setAsking(false); } catch (x) { setError(x instanceof ApiError ? x.message : "Could not cancel."); } finally { setBusy(false); }
  }
  return (
    <>
      <PageHead title={`${isReceipt ? "Receipt" : "Payment"} ${p.number}`} sub={`${p.partyName} · ${fmtDay(p.date, true)}${p.status === "confirmed" ? "" : " · Cancelled"}`} more={[
          { label: "Print", icon: "print", onClick: () => window.print(), keep: true },
          { label: "Share on WhatsApp", icon: "chat", href: wa, keep: true },
          { label: "Edit details", onClick: () => (editing ? setEditing(false) : startEdit()), hidden: !(p.status === "confirmed" && s.can("payments", "edit")) },
          { label: `Cancel ${isReceipt ? "receipt" : "payment"}`, danger: true, onClick: () => setAsking(!asking), hidden: !(p.status === "confirmed" && s.can("payments", "delete")) },
          { label: "All payments", href: "/app/payments" },
        ]} />
      {error && <p className="err" role="alert">{error}</p>}
      <ArchivedNote kind={isReceipt ? "receipt" : "payout"} id={p.id} show={p.archived} canEdit={s.can("payments", "edit")} onBack={() => setP({ ...p, archived: false })} />
      {editing && (
        <form className="card" style={{ marginBottom: 12 }} onSubmit={(e) => void saveEdit(e)}>
          <p className="hint">Fix the date, how it was paid, the reference or the account. To change the amount, cancel this and enter it again.</p>
          <label className="fld">Date<span className="box"><input type="date" required value={ed.date} onChange={(e) => setEd({ ...ed, date: e.target.value })} /></span></label>
          <label className="fld">How<span className="box"><select value={ed.mode} onChange={(e) => setEd({ ...ed, mode: e.target.value })}>{Object.entries(MODE).filter(([k]) => (k === "cheque") === (p.mode === "cheque")).map(([k, v]) => <option key={k} value={k}>{v}</option>)}</select></span></label>
          <label className="fld">{isReceipt ? "Into" : "Paid from"}<span className="box"><select value={ed.accountId} onChange={(e) => setEd({ ...ed, accountId: e.target.value })}>{accts.map((a) => <option key={a.id} value={a.id}>{a.name}</option>)}</select></span></label>
          <label className="fld">Reference<span className="box"><input value={ed.reference} maxLength={60} onChange={(e) => setEd({ ...ed, reference: e.target.value })} /></span></label>
          <label className="fld">Note<span className="box"><input value={ed.note} maxLength={300} onChange={(e) => setEd({ ...ed, note: e.target.value })} /></span></label>
          <div className="wa-actions"><Btn type="submit" busy={busy} disabled={!ed.accountId}>Save</Btn><Btn kind="secondary" onClick={() => setEditing(false)}>Go back</Btn></div>
        </form>)}
      {asking && (
        <form className="card" style={{ marginBottom: 12 }} onSubmit={(e) => void cancel(e)}>
          <label className="fld">Why is it being cancelled?<span className="box"><input value={reason} required minLength={3} maxLength={300} autoFocus onChange={(e) => setReason(e.target.value)} /></span></label>
          <div className="wa-actions"><Btn type="submit" kind="danger" busy={busy} disabled={reason.trim().length < 3}>Confirm cancel</Btn><Btn kind="secondary" onClick={() => setAsking(false)}>Go back</Btn></div>
        </form>)}
      <Card title="Details">
        <dl className="rc-dl">
          <div><dt>Amount</dt><dd data-testid="amount" className="rc-big">{rs2(p.amount)}</dd></div>
          {p.deduction > 0 && <div><dt>{p.deductionKind ? p.deductionKind[0]!.toUpperCase() + p.deductionKind.slice(1) : "Deduction"}</dt><dd>{rs2(p.deduction)}</dd></div>}
          <div><dt>Customer</dt><dd><Link href={`/app/parties/${p.partyId}`}>{p.partyName}</Link></dd></div>
          <div><dt>Date</dt><dd>{fmtDay(p.date, true)}</dd></div>
          <div><dt>How</dt><dd>{MODE[p.mode] ?? p.mode}{p.chequeStatus ? ` · cheque ${p.chequeStatus}` : ""}</dd></div>
          <div><dt>{isReceipt ? "Into" : "Paid from"}</dt><dd>{acct?.name ?? "…"}</dd></div>
          {p.reference && <div><dt>Reference</dt><dd>{p.reference}</dd></div>}
          <div><dt>Book</dt><dd>{p.book === "gst" ? "GST" : "CH"}</dd></div>
        </dl>
        {p.cancelReason && <p className="err">Cancelled: {p.cancelReason}</p>}
      </Card>
      <Attachments tid={s.team.id} kind="payment" entityId={id} canEdit={s.can("payments", "edit")} />
      <Card title="Applied to">
        {p.allocations.length === 0 && p.advanceLeft <= 0 ? <p className="hint">Not applied to any bill.</p> : (
          <ul className="rc-al">
            {p.allocations.map((a) => <li key={a.id}>{a.target === "invoice" ? <Link href={`/app/invoices/${a.id}`}>{a.ref}</Link> : <span>{a.ref}</span>}<b>{rs2(a.amount)}</b></li>)}
            {p.advanceLeft > 0 && <li><span>Advance kept for later</span><b>{rs2(p.advanceLeft)}</b></li>}
          </ul>)}
      </Card>
    </>
  );
}
