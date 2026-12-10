"use client";
import Link from "next/link";
import { useParams } from "next/navigation";
import { useEffect, useState } from "react";
import { whatsappLink, type AccountInfo, type PaymentInfo } from "@dhagabook/shared";
import { ApiError, parties, payments } from "../../../lib/api";
import { Btn, Card, Chip, Ico, LinkBtn, PageHead, SkelBlock } from "../../../components/ds";
import { fmtDay, rs2 } from "../../../components/sales-bits";
import { useSession } from "../../session";

const MODE: Record<string, string> = { cash: "Cash", upi: "UPI", bank: "Bank transfer", cheque: "Cheque", card: "Card" };

export default function PaymentView() {
  const { id } = useParams<{ id: string }>();
  const s = useSession();
  const [p, setP] = useState<PaymentInfo | null>(null);
  const [acct, setAcct] = useState<AccountInfo | null>(null);
  const [phone, setPhone] = useState("");
  const [error, setError] = useState<string>();
  const [asking, setAsking] = useState(false), [reason, setReason] = useState(""), [busy, setBusy] = useState(false);
  useEffect(() => { void payments.get(s.team.id, id).then(setP, (e) => setError(e instanceof ApiError ? e.message : "Could not load.")); }, [s.team.id, id]);
  useEffect(() => {
    if (!p) return;
    void parties.accounts(s.team.id).then((a) => setAcct(a.find((x) => x.id === p.accountId) ?? null), () => undefined);
    void parties.get(s.team.id, p.partyId).then((x) => setPhone(x.phone), () => undefined);
  }, [p, s.team.id]);
  useEffect(() => { if (p?.status === "confirmed" && new URLSearchParams(window.location.search).get("cancel") === "1") setAsking(true); }, [p?.status]);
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
      <PageHead title={`${isReceipt ? "Receipt" : "Payment"} ${p.number}`} sub={`${p.partyName} · ${fmtDay(p.date, true)}`}>
        <Chip tone={p.status === "confirmed" ? "green" : "grey"}>{p.status === "confirmed" ? "Confirmed" : "Cancelled"}</Chip>
        <Btn kind="secondary" icon="print" onClick={() => window.print()}>Print</Btn>
        <a className="btn secondary" href={wa} target="_blank" rel="noreferrer"><Ico n="chat" size={18} />Share on WhatsApp</a>
        {p.status === "confirmed" && s.can("payments", "delete") && <Btn kind="danger" onClick={() => setAsking(!asking)}>Cancel {isReceipt ? "receipt" : "payment"}</Btn>}
        <LinkBtn kind="secondary" href="/app/payments">All payments</LinkBtn>
      </PageHead>
      {error && <p className="err" role="alert">{error}</p>}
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
