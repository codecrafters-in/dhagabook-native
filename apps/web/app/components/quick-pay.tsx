"use client";
import { useEffect, useRef, useState } from "react";
import { r2, type AccountInfo, type OpenBill, type PaymentInfo, type SalesDoc } from "@dhagabook/shared";
import { ApiError, parties, payments } from "../lib/api";
import { Btn, Ico, Input, Sel } from "./ds";
import { rs, ymd } from "./sales-bits";
import { useSession } from "../app/session";

const MODES = [["cash", "Cash"], ["upi", "UPI"], ["bank", "Bank transfer"], ["cheque", "Cheque"], ["card", "Card"]] as const;

/** Receive (or pay) money for one document without leaving its page. Older bills are cleared first by the server. */
export function QuickPay({ d, onClose, onDone, refund }: { d: SalesDoc; onClose: () => void; onDone: () => void; refund?: number }) {
  const s = useSession();
  const bill = d.kind === "bill", back = refund != null; // a refund goes the other way: a credit note pays the customer, a debit note is paid back by the vendor
  const out = back ? d.kind === "credit_note" : bill;
  const [accounts, setAccounts] = useState<AccountInfo[]>([]);
  const [accountId, setAccountId] = useState(""), [mode, setMode] = useState<string>("cash");
  const [amount, setAmount] = useState(String(back ? refund : d.outstanding || d.total)), [reference, setReference] = useState("");
  const [date, setDate] = useState(ymd(new Date())), [pct, setPct] = useState(""), [roundUp, setRoundUp] = useState(false);
  const [error, setError] = useState<string>(), [busy, setBusy] = useState(false);
  const key = useRef(crypto.randomUUID());
  const [others, setOthers] = useState<OpenBill[]>([]), [rest, setRest] = useState<"advance" | "oldest">("advance"), [okAdvance, setOkAdvance] = useState(false), [done, setDone] = useState<PaymentInfo | null>(null);
  useEffect(() => { if (!back) void payments.openBills(s.team.id, d.partyId, d.book, bill ? "payment" : "receipt").then((b) => setOthers(b.filter((x) => x.id !== d.id)), () => undefined); }, [s.team.id, d.partyId, d.book, d.id, bill, back]);
  // Round off: paise in the amount go up to the next rupee; the few paise extra stay as advance.
  const typedAmt = Number(amount) || 0, hasPaise = typedAmt > 0 && r2(typedAmt % 1) > 0, n0 = roundUp && hasPaise ? Math.ceil(typedAmt) : typedAmt, roundExtra = r2(n0 - typedAmt), mine = r2(d.outstanding), over = back ? 0 : r2(Math.max(0, n0 - mine));
  const otherDues = r2(others.reduce((a, b) => a + b.outstanding, 0));
  const advance = rest === "oldest" ? r2(Math.max(0, over - otherDues)) : over; // what ends up as an advance
  const toOthers = r2(over - advance);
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
    const n = n0;
    if (!(n > 0)) return setError("Enter an amount.");
    if (!accountId) return setError("Choose where the money goes. Add a cash or bank account under Cash and bank first.");
    if (over > 0 && advance > 0 && !okAdvance && !(roundExtra > 0 && advance <= roundExtra)) return setError(`Tick the box to keep ${rs(advance)} as an advance, or lower the amount.`);
    setBusy(true); setError(undefined);
    try {
      const r = await payments.create(s.team.id, { kind: out ? "payment" : "receipt", mode, partyId: d.partyId, accountId, book: d.book, amount: n, reference, date, ...(back ? { refund: true, note: `Refund against ${d.number}` } : { againstId: d.id, rest }) }, key.current);
      if (back || (r.allocations.length === 1 && r.advanceLeft === 0)) { onDone(); onClose(); } else { setDone(r); onDone(); setBusy(false); }
    } catch (x) { setError(x instanceof ApiError ? x.message : "Could not reach the server. Press the button again: it will not record twice."); setBusy(false); }
  };
  if (done) return (
    <div className="mdl-bg" role="presentation">
      <div className="mdl" role="dialog" aria-modal="true" aria-label="Payment recorded">
        <div className="mdl-h"><h2>{done.number} recorded</h2></div>
        <div className="mdl-b">
          <p style={{ margin: 0 }}><b>{rs(done.amount)}</b> {bill ? "paid" : "received"} from {done.partyName}. Where it went:</p>
          <ul style={{ margin: "8px 0 0", paddingLeft: 18 }}>
            {done.allocations.map((a) => <li key={a.id}>{rs(a.amount)} to {a.ref}</li>)}
            {done.advanceLeft > 0 && <li>{rs(done.advanceLeft)} kept as an advance (not on any bill yet)</li>}
          </ul>
        </div>
        <div className="mdl-f"><Btn onClick={() => { onClose(); }}>Done</Btn></div>
      </div>
    </div>
  );
  return (
    <div className="mdl-bg" role="presentation" onMouseDown={(e) => { if (e.target === e.currentTarget) onClose(); }}>
      <form className="mdl" role="dialog" aria-modal="true" aria-label={back ? "Refund" : bill ? "Pay vendor" : "Receive payment"} onSubmit={(e) => void submit(e)}>
        <div className="mdl-h"><h2>{back ? "Refund" : bill ? "Pay" : "Receive from"} {d.partyName}</h2><button type="button" className="iconbtn" aria-label="Close" onClick={onClose}><Ico n="close" /></button></div>
        <div className="mdl-b">
          <p style={{ margin: 0 }} className="muted">{back ? `${d.number} · up to ${rs(refund)} can be ${out ? "given back" : "taken back"}` : `${d.number} · ${rs(d.outstanding)} still to ${bill ? "pay" : "receive"}`}</p>
          <div className="fgrid">
            <Input label="Amount" type="number" min={1} step="0.01" autoFocus value={amount} onChange={(e) => { setAmount(e.target.value); setPct(""); }} />
            {!back && <Input label={`Percent of this ${bill ? "bill" : "invoice"}`} type="number" min={0} max={100} step="any" placeholder="%" value={pct} onChange={(e) => { const v = e.target.value; setPct(v); const p = Math.min(100, Math.max(0, Number(v) || 0)); if (p > 0) setAmount(String(r2(Math.min(d.outstanding, (d.total * p) / 100)))); }} />}
            <div className="fld span2" role="radiogroup" aria-label="How"><span>How</span>
              <div className="qp-modes">{MODES.map(([k, l]) => <button key={k} type="button" role="radio" aria-checked={mode === k} className={mode === k ? "on" : ""} onClick={() => pickMode(k)}>{l}</button>)}</div></div>
            <Sel label={out ? "Paid from" : "Into"} value={accountId} onChange={(e) => setAccountId(e.target.value)}>{accounts.length === 0 && <option value="">No account</option>}{accounts.map((a) => <option key={a.id} value={a.id}>{a.name}</option>)}</Sel>
            <Input label="Date" type="date" icon="calendar" max={ymd(new Date())} value={date} onChange={(e) => setDate(e.target.value || ymd(new Date()))} />
            {mode !== "cash" && <Input label="Reference (UTR or cheque no)" value={reference} maxLength={60} onChange={(e) => setReference(e.target.value)} />}
          </div>
          {hasPaise && !back && <label className="chk"><input type="checkbox" checked={roundUp} onChange={(e) => setRoundUp(e.target.checked)} />Round off: take {rs(Math.ceil(typedAmt))} instead of {rs(typedAmt)}{roundUp && roundExtra > 0 ? ` (${rs(roundExtra)} extra is kept as advance)` : ""}</label>}
          {over > 0 && !(roundExtra > 0 && advance <= roundExtra) && (
            <div className="warnbox" role="status">
              <b>{rs(over)} is more than this {bill ? "bill" : "invoice"} ({rs(mine)})</b>
              <div className="qp-modes" role="radiogroup" aria-label="What to do with the extra" style={{ marginTop: 8 }}>
                <button type="button" role="radio" aria-checked={rest === "advance"} className={rest === "advance" ? "on" : ""} onClick={() => { setRest("advance"); setOkAdvance(false); }}>Keep the extra as an advance</button>
                {otherDues > 0 && <button type="button" role="radio" aria-checked={rest === "oldest"} className={rest === "oldest" ? "on" : ""} onClick={() => { setRest("oldest"); setOkAdvance(false); }}>Use it for {bill ? "other bills" : "their other unpaid invoices"} ({rs(otherDues)} due)</button>}
              </div>
              <p style={{ margin: "8px 0 0" }}>{rest === "oldest" && toOthers > 0 ? `${rs(toOthers)} will settle ${others.slice(0, 3).map((o) => o.ref).join(", ")}${others.length > 3 ? " and more" : ""}, oldest first.` : ""}{advance > 0 ? ` ${rs(advance)} will be kept as an advance${otherDues === 0 ? ` (nothing else is due)` : ""}.` : ""}</p>
              {advance > 0 && <label className="chk"><input type="checkbox" checked={okAdvance} onChange={(e) => setOkAdvance(e.target.checked)} />Yes, keep {rs(advance)} as an advance</label>}
            </div>
          )}
          {error && <p className="err" role="alert">{error}</p>}
        </div>
        <div className="mdl-f"><Btn kind="secondary" onClick={onClose}>Cancel</Btn><Btn type="submit" busy={busy}>{back ? "Refund" : bill ? "Record payment" : "Receive"} {rs(n0)}</Btn></div>
      </form>
    </div>
  );
}
