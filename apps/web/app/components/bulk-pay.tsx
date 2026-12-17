"use client";
import { useState } from "react";
import type { SalesDocItem } from "@dhagabook/shared";
import { ApiError, parties, payments } from "../lib/api";
import { Sel } from "./ds";
import { Modal, ModalActions } from "./acct-ui";
import { rs } from "./sales-bits";
import { useSession } from "../app/session";

/** Receive (or pay) the full balance of every ticked invoice (or bill) in one go: one receipt per document. */
export function BulkPay({ docs, bill, onClose, onDone }: { docs: SalesDocItem[]; bill: boolean; onClose: () => void; onDone: () => void }) {
  const s = useSession(), [roundUp, setRoundUp] = useState(false), [mode, setMode] = useState("cash"), [busy, setBusy] = useState(false), [error, setError] = useState<string>();
  const open = docs.filter((d) => d.status !== "cancelled" && d.outstanding > 0), amt = (d: SalesDocItem) => (roundUp ? Math.ceil(d.outstanding) : d.outstanding), total = open.reduce((a, d) => a + amt(d), 0), anyPaise = open.some((d) => Math.ceil(d.outstanding) !== d.outstanding);
  async function go() {
    setBusy(true); setError(undefined);
    const accts = await parties.accounts(s.team.id).catch(() => []);
    const done: string[] = [];
    try {
      for (const d of open) {
        const acc = accts.find((a) => a.book === d.book && (mode === "cash" ? a.kind === "cash" : a.kind === "bank")) ?? accts.find((a) => a.book === d.book);
        if (!acc) throw new Error(`No ${d.book === "ch" ? "CH " : ""}account to ${bill ? "pay from" : "deposit to"}`);
        await payments.create(s.team.id, { kind: bill ? "payment" : "receipt", mode, partyId: d.partyId, accountId: acc.id, amount: amt(d), book: d.book, againstId: d.id, note: `${d.number} (${bill ? "paid" : "received"} in bulk)` }, crypto.randomUUID());
        done.push(d.id);
      }
      onDone();
    } catch (x) { setError(`${done.length} of ${open.length} saved. ${x instanceof ApiError || x instanceof Error ? x.message : "Could not reach the server."}${done.length ? " Close this to see what is left." : ""}`); setBusy(false); }
  }
  return (
    <Modal title={bill ? `Pay ${open.length} bills` : `Receive payment on ${open.length} invoices`} onClose={onClose} footer={<ModalActions onCancel={onClose} save={`${bill ? "Pay" : "Receive"} ${rs(total)}`} busy={busy} disabled={open.length === 0} onSave={() => void go()} />}>
      {error && <p className="err" role="alert">{error}</p>}
      {open.length === 0 ? <p>Nothing is due on the ticked documents.</p> : <ul style={{ margin: 0, paddingLeft: 18 }}>{open.map((d) => <li key={d.id}>{d.number}, {d.partyName}: <b>{rs(amt(d))}</b></li>)}</ul>}
      {anyPaise && <label className="chk"><input type="checkbox" checked={roundUp} onChange={(e) => setRoundUp(e.target.checked)} />Round off: take each amount up to the next rupee (the few paise extra stay as advance)</label>}
      <Sel label="Mode" value={mode} onChange={(e) => setMode(e.target.value)}><option value="cash">Cash</option><option value="upi">UPI</option><option value="bank">Bank transfer</option></Sel>
      <p className="sub" style={{ margin: 0 }}>The full balance of each document is {bill ? "paid" : "received"} today, one {bill ? "payment" : "receipt"} per document.</p>
    </Modal>
  );
}
