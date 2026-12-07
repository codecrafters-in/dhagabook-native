"use client";
import { useState } from "react";
import type { SalesDocItem } from "@dhagabook/shared";
import { ApiError, sales } from "../lib/api";
import { Btn, Ico } from "./ds";
import { useSession } from "../app/session";

/** Asks why, then cancels the document. Closes itself when done. */
export function CancelDialog({ doc, label, onClose, onDone }: { doc: Pick<SalesDocItem, "id" | "number" | "kind">; label: string; onClose: () => void; onDone: () => void }) {
  const s = useSession();
  const [reason, setReason] = useState(""); const [err, setErr] = useState<string>(); const [busy, setBusy] = useState(false);
  const go = async () => {
    setBusy(true); setErr(undefined);
    try { await sales.cancel(s.team.id, doc.id, reason.trim()); onDone(); onClose(); }
    catch (e) { setErr(e instanceof ApiError ? e.message : "Could not reach the server. Try again."); setBusy(false); }
  };
  return (
    <div className="mdl-bg" role="presentation" onMouseDown={(e) => { if (e.target === e.currentTarget) onClose(); }}>
      <div className="mdl" role="dialog" aria-modal="true" aria-label={`Cancel ${label} ${doc.number}`}>
        <div className="mdl-h"><h2>Cancel {label} {doc.number}</h2><button type="button" className="iconbtn" aria-label="Close" onClick={onClose}><Ico n="close" /></button></div>
        <form onSubmit={(e) => { e.preventDefault(); void go(); }}>
          <div className="mdl-b">
            <label className="fld">Reason<span className="box"><input value={reason} onChange={(e) => setReason(e.target.value)} minLength={3} maxLength={300} required autoFocus aria-label="Reason" /></span><span className="hint">Stock goes back and the amount is taken off the customer or vendor balance.</span></label>
            {err && <p className="err" role="alert">{err}</p>}
          </div>
          <div className="mdl-f"><Btn kind="secondary" onClick={onClose}>Go back</Btn><Btn kind="danger" type="submit" busy={busy} disabled={reason.trim().length < 3}>Cancel {label}</Btn></div>
        </form>
      </div>
    </div>
  );
}
