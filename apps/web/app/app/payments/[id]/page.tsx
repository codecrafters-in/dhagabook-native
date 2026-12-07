"use client";
import Link from "next/link";
import { useParams } from "next/navigation";
import { useEffect, useState } from "react";
import type { PaymentInfo } from "@dhagabook/shared";
import { ApiError, payments } from "../../../lib/api";
import { inr } from "../../../lib/money";
import { Button, ErrorText, Field, Skeleton } from "../../../components/ui";
import { useSession } from "../../session";

export default function PaymentView() {
  const { id } = useParams<{ id: string }>();
  const s = useSession();
  const [p, setP] = useState<PaymentInfo | null>(null);
  const [error, setError] = useState<string>();
  const [asking, setAsking] = useState(false), [reason, setReason] = useState("");
  useEffect(() => { void payments.get(s.team.id, id).then(setP, (e) => setError(e instanceof ApiError ? e.message : "Could not load.")); }, [s.team.id, id]);
  if (!p) return <div className="card" aria-busy="true"><ErrorText>{error}</ErrorText><Skeleton h={100} /></div>;
  return (
    <>
      <div className="page-h"><div><p className="muted" style={{ margin: 0 }}><Link href="/app/payments">Payments</Link></p><h1>{p.kind === "receipt" ? "Receipt" : "Payment"} {p.number}</h1></div>
        {p.status === "confirmed" && s.can("payments", "delete") && <Button variant="danger" size="sm" onClick={() => setAsking(!asking)}>Cancel</Button>}</div>
      <ErrorText>{error}</ErrorText>
      <section className="card">
        <p style={{ marginTop: 0 }}><span className="badge">{p.status}</span> <span className="badge">{p.book.toUpperCase()}</span></p>
        <p><strong>{p.partyName}</strong> · {p.date}</p>
        <p>Amount <strong data-testid="amount">{inr(p.amount)}</strong>{p.deduction > 0 && <> · {p.deductionKind} {inr(p.deduction)}</>}</p>
        <p className="muted">{p.mode}{p.reference ? ` · ${p.reference}` : ""}{p.chequeStatus ? ` · cheque ${p.chequeStatus}` : ""}</p>
        {p.cancelReason && <p className="err">Cancelled: {p.cancelReason}</p>}
        <div className="tbl-wrap" tabIndex={0}><table className="tbl"><thead><tr><th>Applied to</th><th className="num">Amount</th></tr></thead><tbody>
          {p.allocations.map((a) => <tr key={a.id}><td>{a.ref}</td><td className="num">{inr(a.amount)}</td></tr>)}
          {p.advanceLeft > 0 && <tr><td>Advance kept for later</td><td className="num">{inr(p.advanceLeft)}</td></tr>}
        </tbody></table></div>
      </section>
      {asking && (
        <form className="card" style={{ marginTop: 12 }} onSubmit={async (e) => { e.preventDefault(); setError(undefined); try { setP(await payments.cancel(s.team.id, id, reason)); setAsking(false); } catch (x) { setError(x instanceof ApiError ? x.message : "Could not cancel."); } }}>
          <Field label="Reason" required minLength={3} maxLength={300} value={reason} onChange={(e) => setReason(e.target.value)} />
          <Button type="submit" variant="danger">Confirm cancel</Button>
        </form>
      )}
    </>
  );
}
