"use client";
import Link from "next/link";
import { useParams, useRouter } from "next/navigation";
import { useCallback, useEffect, useState } from "react";
import type { PartyDetail } from "@dhagabook/shared";
import { inr } from "../../../lib/money";
import { ApiError, parties } from "../../../lib/api";
import { Button, ErrorText, Field, Select, Skeleton } from "../../../components/ui";
import { useSession } from "../../session";


export default function PartyPage() {
  const { id } = useParams<{ id: string }>();
  const s = useSession();
  const r = useRouter();
  const [p, setP] = useState<PartyDetail | null>(null);
  const [error, setError] = useState<string>();
  const [o, setO] = useState({ type: "receivable", book: "gst", amount: "", billDate: new Date().toISOString().slice(0, 10), ref: "" });
  const load = useCallback(() => parties.get(s.team.id, id).then(setP, (e) => setError(e instanceof ApiError ? e.message : "Could not load.")), [s.team.id, id]);
  useEffect(() => { void load(); }, [load]);
  const edit = s.can("parties", "edit");

  async function addOpening(e: React.FormEvent) {
    e.preventDefault(); setError(undefined);
    try { setP(await parties.addOpening(s.team.id, id, { type: o.type as "receivable", book: o.book as "gst", amount: Number(o.amount), billDate: o.billDate, ref: o.ref })); setO({ ...o, amount: "", ref: "" }); }
    catch (x) { setError(x instanceof ApiError ? x.message : "Could not save."); }
  }
  async function del() {
    if (!confirm("Delete this party?")) return;
    try { await parties.remove(s.team.id, id); r.push("/app/parties"); } catch (x) { setError(x instanceof ApiError ? x.message : "Could not delete."); }
  }
  if (!p) return <div className="card" aria-busy="true"><ErrorText>{error}</ErrorText><Skeleton h={120} /></div>;
  return (
    <>
      <div className="page-h"><div><p className="muted" style={{ margin: 0 }}><Link href="/app/parties">Parties</Link></p><h1>{p.name}</h1></div>
        <span className="inline">
          {s.can("payments", "view") && <Link className="btn ghost sm" href={`/app/parties/${id}/ledger`}>Ledger</Link>}
          {edit && <Button variant="ghost" size="sm" onClick={async () => setP(await parties.update(s.team.id, id, { archived: !p.archived }))}>{p.archived ? "Unarchive" : "Archive"}</Button>}
          {s.can("parties", "delete") && <Button variant="danger" size="sm" onClick={del}>Delete</Button>}
        </span>
      </div>
      <ErrorText>{error}</ErrorText>
      <section className="card">
        <p style={{ marginTop: 0 }}>{p.kinds.map((k) => <span key={k} className="badge" style={{ marginInlineEnd: 6 }}>{k}</span>)}</p>
        <dl style={{ display: "grid", gridTemplateColumns: "auto 1fr", gap: "6px 16px", margin: 0 }}>
          <dt className="muted">Phone</dt><dd style={{ margin: 0 }}>{p.phone || "—"}</dd>
          <dt className="muted">Email</dt><dd style={{ margin: 0 }}>{p.email || "—"}</dd>
          <dt className="muted">GSTIN</dt><dd style={{ margin: 0 }}>{p.gstin || "—"}</dd>
          <dt className="muted">Address</dt><dd style={{ margin: 0 }}>{[p.address, p.city, p.pincode].filter(Boolean).join(", ") || "—"}</dd>
          <dt className="muted">Credit days</dt><dd style={{ margin: 0 }}>{p.creditDays}</dd>
        </dl>
      </section>
      <section className="card" style={{ marginTop: 16 }}>
        <h2 style={{ marginTop: 0 }}>Opening balance</h2>
        <p>To receive: <strong data-testid="receivable">{inr(p.receivable)}</strong> · To pay: <strong data-testid="payable">{inr(p.payable)}</strong></p>
        {p.openings.length > 0 && <div className="tbl-wrap" tabIndex={0}><table className="tbl"><thead><tr><th>Bill date</th><th>Type</th><th>Book</th><th>Ref</th><th className="num">Amount</th><th /></tr></thead><tbody>
          {p.openings.map((b) => <tr key={b.id}><td>{b.billDate}</td><td>{b.type}</td><td>{b.book.toUpperCase()}</td><td>{b.ref}</td><td className="num">{inr(b.amount)}</td><td>{edit && <Button variant="ghost" size="sm" onClick={async () => { await parties.removeOpening(s.team.id, b.id); await load(); }}>Remove</Button>}</td></tr>)}
        </tbody></table></div>}
        {edit && (
          <form onSubmit={addOpening} style={{ marginTop: 12 }}>
            <div className="grid c2">
              <Select label="Type" value={o.type} onChange={(e) => setO({ ...o, type: e.target.value })}><option value="receivable">To receive</option><option value="payable">To pay</option></Select>
              <Select label="Book" value={o.book} onChange={(e) => setO({ ...o, book: e.target.value })}><option value="gst">GST</option>{s.team.ch && <option value="ch">CH</option>}</Select>
              <Field label="Amount" type="number" min={0} step="0.01" required value={o.amount} onChange={(e) => setO({ ...o, amount: e.target.value })} />
              <Field label="Bill date" type="date" required value={o.billDate} onChange={(e) => setO({ ...o, billDate: e.target.value })} />
              <Field label="Bill number" maxLength={60} value={o.ref} onChange={(e) => setO({ ...o, ref: e.target.value })} />
            </div>
            <Button type="submit">Add opening bill</Button>
          </form>
        )}
      </section>
    </>
  );
}
