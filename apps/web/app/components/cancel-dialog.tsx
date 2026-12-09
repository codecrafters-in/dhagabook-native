"use client";
import Link from "next/link";
import { useEffect, useState } from "react";
import type { SalesDocItem } from "@dhagabook/shared";
import { ApiError, sales } from "../lib/api";
import { Btn, Ico } from "./ds";
import { useSession } from "../app/session";

/** Delete a document. If an order, invoice, payment or note depends on it, says so with a link to each, and does not delete until those are dealt with. A deleted document stays in the books under Cancelled. */
export function CancelDialog({ doc, label, onClose, onDone }: { doc: Pick<SalesDocItem, "id" | "number" | "kind">; label: string; onClose: () => void; onDone: () => void }) {
  const s = useSession();
  const [stop, setStop] = useState<{ text: string; href: string }[] | null>(null);
  useEffect(() => { void sales.deleteCheck(s.team.id, doc.id).then((r) => setStop(r.blockers), () => setStop([])); }, [s.team.id, doc.id]);
  const [reason, setReason] = useState(""); const [err, setErr] = useState<string>(); const [busy, setBusy] = useState(false);
  const go = async () => {
    setBusy(true); setErr(undefined);
    try { await sales.cancel(s.team.id, doc.id, reason.trim()); onDone(); onClose(); }
    catch (e) { setErr(e instanceof ApiError ? e.message : "Could not reach the server. Try again."); setBusy(false); }
  };
  return (
    <div className="mdl-bg" role="presentation" onMouseDown={(e) => { if (e.target === e.currentTarget) onClose(); }}>
      <div className="mdl" role="dialog" aria-modal="true" aria-label={`Delete ${label} ${doc.number}`}>
        <div className="mdl-h"><h2>Delete {label} {doc.number}</h2><button type="button" className="iconbtn" aria-label="Close" onClick={onClose}><Ico n="close" /></button></div>
        <form onSubmit={(e) => { e.preventDefault(); void go(); }}>
          <div className="mdl-b">
            {stop && stop.length > 0 && <div className="warnbox" role="alert"><b>This cannot be deleted yet</b><ul>{stop.map((b) => <li key={b.href}>{b.text} <Link href={b.href}>Open</Link></li>)}</ul></div>}
            <label className="fld">Reason<span className="box"><input value={reason} onChange={(e) => setReason(e.target.value)} minLength={3} maxLength={300} required autoFocus aria-label="Reason" /></span><span className="hint">Stock goes back and the amount is taken off the customer or vendor balance.</span></label>
            {err && <p className="err" role="alert">{err}</p>}
          </div>
          <div className="mdl-f"><Btn kind="secondary" onClick={onClose}>Go back</Btn><Btn kind="danger" type="submit" busy={busy} disabled={reason.trim().length < 3 || stop === null || stop.length > 0}>Delete {label}</Btn></div>
        </form>
      </div>
    </div>
  );
}
