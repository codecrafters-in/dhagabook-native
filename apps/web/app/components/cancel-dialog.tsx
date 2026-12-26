"use client";
import Link from "next/link";
import { useEffect, useState } from "react";
import type { OpenProduction, SalesDocItem, UndoPlan } from "@dhagabook/shared";
import { ApiError, sales } from "../lib/api";
import { Btn, Ico } from "./ds";
import { useSession } from "../app/session";

/**
 * Cancel a document. An invoice or bill keeps its number in the books as Cancelled (the GST series has no gap); a quotation or order is simply removed from the live lists.
 * If the sale has other documents (order, invoice, receipt), they are listed and cancelled together with one reason ("Undo this sale").
 */
const blockedNow = (s: { text: string }[] | null) => !!s && s.length > 0;
export function CancelDialog({ doc, label, onClose, onDone }: { doc: Pick<SalesDocItem, "id" | "number" | "kind">; label: string; onClose: () => void; onDone: () => void }) {
  const s = useSession();
  const [stop, setStop] = useState<{ text: string; href: string }[] | null>(null), [notes, setNotes] = useState<string[]>([]);
  const [plan, setPlan] = useState<UndoPlan | null>(null), [planErr, setPlanErr] = useState<string>();
  const [making, setMaking] = useState<OpenProduction[] | null>(null), [stopIt, setStopIt] = useState(true);
  const mayStop = s.can("production", "edit");
  const note = doc.kind === "credit_note" || doc.kind === "debit_note";
  const money = doc.kind === "invoice" || doc.kind === "bill" || note;
  useEffect(() => {
    void sales.deleteCheck(s.team.id, doc.id).then((r) => { setStop(r.blockers); setNotes(r.notes ?? []); }, () => setStop([]));
    if (doc.kind === "bill" || note) { setMaking([]); return; }
    void sales.openProduction(s.team.id, doc.id).then(setMaking, () => setMaking([]));
    void sales.undoCheck(s.team.id, doc.id).then(setPlan, (e) => setPlanErr(e instanceof ApiError ? e.message : undefined));
  }, [s.team.id, doc.id, doc.kind, note]);
  const [reason, setReason] = useState(""); const [err, setErr] = useState<string>(); const [busy, setBusy] = useState(false);
  const stays = plan?.stays ?? [];
  const needReason = money || !!(plan && (plan.items.length > 1 || (plan.stays?.length ?? 0) > 0));
  const chain = !!plan && (plan.items.length > 1 || stays.length > 0);
  const verb = chain ? `Cancel ${label} and everything linked` : `Cancel ${label}`;
  const go = async () => {
    setBusy(true); setErr(undefined);
    const production = stopIt && mayStop && !!making?.length;
    try { if (chain) await sales.undo(s.team.id, doc.id, reason.trim() || "Cancelled", production); else await sales.cancel(s.team.id, doc.id, reason.trim(), production); onDone(); onClose(); }
    catch (e) { setErr(e instanceof ApiError ? e.message : "Could not reach the server. Try again."); setBusy(false); }
  };
  const blocked = !chain && stop !== null && stop.length > 0;
  return (
    <div className="mdl-bg" role="presentation" onMouseDown={(e) => { if (e.target === e.currentTarget) onClose(); }}>
      <div className="mdl" role="dialog" aria-modal="true" aria-label={`${verb} ${doc.number}`}>
        <div className="mdl-h"><h2>{verb} {doc.number}</h2><button type="button" className="iconbtn" aria-label="Close" onClick={onClose}><Ico n="close" /></button></div>
        <form onSubmit={(e) => { e.preventDefault(); void go(); }}>
          <div className="mdl-b">
            {chain && plan.items.length > 1 && <div className="warnbox" role="status"><b>This also cancels {plan.items.length - 1} other document{plan.items.length > 2 ? "s" : ""} from the same sale</b><ul>{plan.items.map((i) => <li key={i.href}>{i.label} {i.number}{i.detail ? ` (${i.detail})` : ""} <Link href={i.href}>Open</Link></li>)}</ul></div>}
            {stays.length > 0 && <div className="warnbox" role="status"><b>Money already received is not cancelled</b><ul>{stays.map((i) => <li key={i.href}>{i.label} {i.number}: {i.text} <Link href={i.href}>Open</Link></li>)}</ul></div>}
            {notes.length > 0 && !blockedNow(stop) && <div className="warnbox" role="status"><b>Also cancelled with this {doc.kind === "debit_note" ? "purchase return" : doc.kind === "bill" ? "bill" : "bill"}</b><ul>{[...new Set(notes)].map((n) => <li key={n}>{n}</li>)}</ul></div>}
            {planErr && <div className="warnbox" role="alert"><b>This cannot be undone</b><p style={{ margin: "4px 0 0" }}>{planErr}</p></div>}
            {blocked && !planErr && <div className="warnbox" role="alert"><b>This cannot be cancelled yet</b><ul>{stop.map((b) => <li key={b.href}>{b.text} <Link href={b.href}>Open</Link></li>)}</ul></div>}
            {!!making?.length && !blocked && !planErr && <div className="warnbox" role="status"><b>Production is still open for this order</b><ul>{making.map((m) => <li key={m.id}>{m.number}, {m.item} ({m.step || (m.status === "in_progress" ? "being made" : "not started")}) <Link href={`/app/production-plan/${m.id}`}>Open</Link></li>)}</ul>
              {mayStop ? <><label style={{ display: "flex", gap: 8, alignItems: "center", fontWeight: 600 }}><input type="checkbox" checked={stopIt} onChange={(e) => setStopIt(e.target.checked)} /> Cancel this production too</label><span>{stopIt ? "Workers cannot go on with it, and its material goes back to stock." : "Workers go on with it, and the pieces come into your stock."}</span></> : <span>It goes on. Ask the person who looks after production to cancel it.</span>}</div>}
            <label className="fld">{needReason ? "Reason" : "Reason (optional)"}<span className="box"><input value={reason} onChange={(e) => setReason(e.target.value)} minLength={needReason ? 3 : undefined} maxLength={300} required={needReason} autoFocus aria-label="Reason" /></span>
              <span className="hint">{doc.kind === "debit_note" ? "The goods that went back to the supplier come into your stock again and the purchase bill balance is corrected. The number stays in your records as Cancelled." : note ? "The goods that came back go out of stock again and the bill balance is corrected. The number stays in your records as Cancelled." : money || chain ? "Stock goes back and the balance is corrected. The number stays in your records as Cancelled." : making?.length ? "It moves out of your live list." : "It moves out of your live list. Nothing else changes."}</span></label>
            {err && <p className="err" role="alert">{err}</p>}
          </div>
          <div className="mdl-f"><Btn kind="secondary" onClick={onClose}>Go back</Btn><Btn kind="danger" type="submit" busy={busy} disabled={(needReason && reason.trim().length < 3) || stop === null || making === null || blocked}>{verb}</Btn></div>
        </form>
      </div>
    </div>
  );
}
