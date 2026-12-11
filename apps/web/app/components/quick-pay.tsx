"use client";
import { useEffect, useRef, useState } from "react";
import type { AccountInfo, SalesDoc } from "@dhagabook/shared";
import { ApiError, parties, payments } from "../lib/api";
import { Btn, Ico, Input, Sel } from "./ds";
import { rs } from "./sales-bits";
import { useSession } from "../app/session";

const MODES = [["cash", "Cash"], ["upi", "UPI"], ["bank", "Bank"], ["cheque", "Cheque"], ["card", "Card"]] as const;

/** Receive (or pay) money for one document without leaving its page. Older bills are cleared first by the server. */
export function QuickPay({ d, onClose, onDone, refund }: { d: SalesDoc; onClose: () => void; onDone: () => void; refund?: number }) {
  const s = useSession();
  const bill = d.kind === "bill", back = refund != null; // a refund goes the other way: a credit note pays the customer, a debit note is paid back by the vendor
  const out = back ? d.kind === "credit_note" : bill;
  const [accounts, setAccounts] = useState<AccountInfo[]>([]);
  const [accountId, setAccountId] = useState(""), [mode, setMode] = useState<string>("cash");
  const [amount, setAmount] = useState(String(back ? refund : d.outstanding || d.total)), [reference, setReference] = useState("");
  const [error, setError] = useState<string>(), [busy, setBusy] = useState(false);
  const key = useRef(crypto.randomUUID());
  useEffect(() => {
    void parties.accounts(s.team.id).then((a) => {
      const mine = a.filter((x) => !x.archived && x.book === d.book);
      if (mine.length === 0) { // a book with no cash account yet (the CH book starts empty): make one so money can be received straight away
        void parties.createAccount(s.team.id, { name: d.book === "ch" ? "Cash (CH)" : "Cash", kind: "cash", book: d.book, openingAmount: 0 }).then((all) => { const m = all.filter((x) => !x.archived && x.book === d.book); setAccounts(m); setAccountId((c) => c || m[0]?.id || ""); }, () => undefined);
        return;
      }
      setAccounts(mine); setAccountId((c) => c || mine.find((x) => x.kind === "cash")?.id || mine[0]?.id || "");
    }, () => undefined);
  }, [s.team.id, d.book]);
  /** Cash goes to the cash account; UPI, bank, cheque and card go to a bank account. */
  const pickMode = (m: string) => { setMode(m); const want = m === "cash" ? "cash" : "bank"; const a = accounts.find((x) => x.kind === want); if (a) setAccountId(a.id); };
  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    const n = Number(amount);
    if (!(n > 0)) return setError("Enter an amount.");
    if (!accountId) return setError("Choose where the money goes. Add a cash or bank account under Cash and bank first.");
    setBusy(true); setError(undefined);
    try {
      await payments.create(s.team.id, { kind: out ? "payment" : "receipt", mode, partyId: d.partyId, accountId, book: d.book, amount: n, reference, ...(back ? { refund: true, note: `Refund against ${d.number}` } : { againstId: d.id }) }, key.current);
      onDone(); onClose();
    } catch (x) { setError(x instanceof ApiError ? x.message : "Could not reach the server. Press the button again: it will not record twice."); setBusy(false); }
  };
  return (
    <div className="mdl-bg" role="presentation" onMouseDown={(e) => { if (e.target === e.currentTarget) onClose(); }}>
      <form className="mdl" role="dialog" aria-modal="true" aria-label={back ? "Refund" : bill ? "Pay vendor" : "Receive payment"} onSubmit={(e) => void submit(e)}>
        <div className="mdl-h"><h2>{back ? "Refund" : bill ? "Pay" : "Receive from"} {d.partyName}</h2><button type="button" className="iconbtn" aria-label="Close" onClick={onClose}><Ico n="close" /></button></div>
        <div className="mdl-b">
          <p style={{ margin: 0 }} className="muted">{back ? `${d.number} · up to ${rs(refund)} can be ${out ? "given back" : "taken back"}` : `${d.number} · ${rs(d.outstanding)} still to ${bill ? "pay" : "receive"}`}</p>
          <div className="fgrid">
            <Input label="Amount" type="number" min={1} step="0.01" autoFocus value={amount} onChange={(e) => setAmount(e.target.value)} />
            <div className="fld span2" role="radiogroup" aria-label="How"><span>How</span>
              <div className="qp-modes">{MODES.map(([k, l]) => <button key={k} type="button" role="radio" aria-checked={mode === k} className={mode === k ? "on" : ""} onClick={() => pickMode(k)}>{l}</button>)}</div></div>
            <Sel label={out ? "Paid from" : "Into"} value={accountId} onChange={(e) => setAccountId(e.target.value)}>{accounts.length === 0 && <option value="">No account</option>}{accounts.map((a) => <option key={a.id} value={a.id}>{a.name}</option>)}</Sel>
            {mode !== "cash" && <Input label="Reference (UTR or cheque no)" value={reference} maxLength={60} onChange={(e) => setReference(e.target.value)} />}
          </div>
          {error && <p className="err" role="alert">{error}</p>}
        </div>
        <div className="mdl-f"><Btn kind="secondary" onClick={onClose}>Cancel</Btn><Btn type="submit" busy={busy}>{back ? "Refund" : bill ? "Record payment" : "Receive"} {rs(Number(amount) || 0)}</Btn></div>
      </form>
    </div>
  );
}
