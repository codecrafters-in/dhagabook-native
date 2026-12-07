"use client";
import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { Suspense, useEffect, useMemo, useRef, useState } from "react";
import { DEDUCTION_KINDS, r2, type AccountBalance, type OpenBill, type PartyListItem } from "@dhagabook/shared";
import { ApiError, payments } from "../../../lib/api";
import { inr } from "../../../lib/money";
import { PartyPicker } from "../../../components/party-picker";
import { Button, ErrorText, Field, Select } from "../../../components/ui";
import { useSession } from "../../session";

function Form({ kind }: { kind: "receipt" | "payment" }) {
  const s = useSession();
  const r = useRouter();
  const [party, setParty] = useState<PartyListItem | null>(null);
  const [book, setBook] = useState<"gst" | "ch">("gst");
  const [accounts, setAccounts] = useState<AccountBalance[]>([]);
  const [accountId, setAccount] = useState("");
  const [amount, setAmount] = useState(""), [deduction, setDed] = useState(""), [dkind, setDkind] = useState("kasar");
  const [date, setDate] = useState(new Date().toISOString().slice(0, 10)), [note, setNote] = useState("");
  const [bills, setBills] = useState<OpenBill[]>([]);
  const [error, setError] = useState<string>(), [busy, setBusy] = useState(false);
  const key = useRef(crypto.randomUUID());
  useEffect(() => { void payments.balances(s.team.id).then(setAccounts); }, [s.team.id]);
  const mine = accounts.filter((a) => a.book === book);
  useEffect(() => { setAccount(accounts.find((a) => a.book === book)?.id ?? ""); }, [book, accounts]);
  useEffect(() => { if (party) void payments.openBills(s.team.id, party.id, book, kind).then(setBills, () => setBills([])); else setBills([]); }, [party, book, kind, s.team.id]);

  const settle = r2((Number(amount) || 0) + (Number(deduction) || 0));
  const plan = useMemo(() => { let left = settle; return bills.map((b) => { const a = Math.min(left, b.outstanding); left = r2(left - a); return { ...b, pay: r2(a) }; }).concat([]).concat(left > 0 ? [{ target: "opening" as const, id: "adv", ref: "Advance (kept for later)", date: "", due: "", outstanding: 0, pay: left }] : []); }, [bills, settle]);

  async function save(e: React.FormEvent) {
    e.preventDefault(); setBusy(true); setError(undefined);
    try {
      const p = await payments.create(s.team.id, { kind, partyId: party!.id, accountId, book, amount: Number(amount) || 0, deduction: Number(deduction) || 0, deductionKind: Number(deduction) > 0 ? dkind : undefined, date, note }, key.current);
      r.push(`/app/payments/${p.id}`);
    } catch (x) { setError(x instanceof ApiError ? x.message : "Could not reach the server. Press Save again: it will not record the payment twice."); setBusy(false); }
  }
  return (
    <>
      <div className="page-h"><div><p className="muted" style={{ margin: 0 }}><Link href="/app/payments">Payments</Link></p><h1>{kind === "receipt" ? "Receive payment" : "Pay vendor"}</h1></div></div>
      <form className="card" onSubmit={save}>
        <div className="grid c2">
          <div><PartyPicker label={kind === "receipt" ? "Customer" : "Vendor"} kind={kind === "receipt" ? "customer" : "vendor"} onPick={setParty} />{party && <p style={{ margin: "6px 0 0" }}><span className="badge">{party.name}</span></p>}</div>
          {s.team.ch && <Select label="Book" value={book} onChange={(e) => setBook(e.target.value as "gst" | "ch")}><option value="gst">GST</option><option value="ch">CH</option></Select>}
          <Select label="Cash or bank account" value={accountId} onChange={(e) => setAccount(e.target.value)}>{mine.map((a) => <option key={a.id} value={a.id}>{a.name} ({inr(a.balance)})</option>)}</Select>
          <Field label="Date" type="date" value={date} onChange={(e) => setDate(e.target.value)} />
          <Field label="Amount received" type="number" min={0} step="0.01" value={amount} onChange={(e) => setAmount(e.target.value)} />
          <div className="inline" style={{ alignItems: "end" }}>
            <Field label="Deduction" type="number" min={0} step="0.01" value={deduction} onChange={(e) => setDed(e.target.value)} />
            {Number(deduction) > 0 && <Select label="Kind" value={dkind} onChange={(e) => setDkind(e.target.value)}>{DEDUCTION_KINDS.map((k) => <option key={k} value={k}>{k}</option>)}</Select>}
          </div>
        </div>
        {party && (
          <div className="tbl-wrap" tabIndex={0} style={{ margin: "12px 0" }}><table className="tbl" aria-label="How it will be applied"><thead><tr><th>Bill</th><th>Date</th><th className="num">Outstanding</th><th className="num">Applied</th></tr></thead><tbody>
            {plan.length === 0 && <tr><td colSpan={4}>No open bills.</td></tr>}
            {plan.map((b) => <tr key={b.id}><td>{b.ref}</td><td>{b.date}</td><td className="num">{b.outstanding ? inr(b.outstanding) : ""}</td><td className="num">{b.pay ? inr(b.pay) : ""}</td></tr>)}
          </tbody></table></div>
        )}
        <label className="field">Note<input maxLength={300} value={note} onChange={(e) => setNote(e.target.value)} style={{ minHeight: 44, width: "100%", padding: "0 12px", font: "inherit", border: "1px solid var(--color-border)", borderRadius: 10 }} /></label>
        <ErrorText>{error}</ErrorText>
        <Button busy={busy} type="submit" disabled={!party || !accountId || settle <= 0}>Save</Button>
      </form>
    </>
  );
}
function Inner() { return <Form kind={useSearchParams().get("kind") === "payment" ? "payment" : "receipt"} />; }
export default function NewPayment() { return <Suspense><Inner /></Suspense>; }
