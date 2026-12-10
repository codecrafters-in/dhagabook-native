"use client";
import { useEffect, useState } from "react";
import type { DeleteBlocker } from "@dhagabook/shared";
import { ApiError, parties } from "../lib/api";
import { Btn } from "./ds";
import { Modal } from "./acct-ui";
import { Blockers } from "./delete-flow";

/**
 * Delete a customer, vendor, agent or transporter. First it shows what is still open (receipts, invoices, deliveries, orders, quotations,
 * purchase orders, old balances) in the order to clear it, with a link to each. Only when nothing is open can it be deleted.
 * A party that already has cancelled documents stays in the books, so Archive is offered instead.
 */
export function DeleteParty({ tid, id, name, onClose, onDone }: { tid: string; id: string; name: string; onClose: () => void; onDone: () => void }) {
  const [archive, setArchive] = useState(false), [busy, setBusy] = useState(false), [error, setError] = useState<string>();
  const [stop, setStop] = useState<DeleteBlocker[] | null>(null);
  useEffect(() => { void parties.deleteCheck(tid, id).then((r) => setStop(r.blockers), () => setStop([])); }, [tid, id]);
  async function go() {
    setBusy(true); setError(undefined);
    try {
      if (archive) await parties.update(tid, id, { archived: true }); else await parties.remove(tid, id);
      onDone();
    } catch (x) {
      if (!archive && x instanceof ApiError && x.status === 409) setArchive(true);
      else setError(x instanceof ApiError ? x.message : archive ? "Could not archive." : "Could not delete.");
      setBusy(false);
    }
  }
  const blocked = !!stop && stop.length > 0 && !archive;
  return (
    <Modal title={archive ? `Archive ${name}?` : `Delete ${name}?`} onClose={onClose}
      footer={<><Btn kind="secondary" onClick={onClose}>Keep it</Btn><Btn kind={archive ? "primary" : "danger"} busy={busy} disabled={stop === null || blocked} onClick={() => void go()}>{archive ? "Archive" : "Delete"}</Btn></>}>
      {stop === null && <p style={{ margin: 0 }} aria-busy="true">Checking what {name} is used in…</p>}
      {blocked && <><p style={{ margin: 0 }}>{name} cannot be deleted yet. Clear these one by one, in this order, then come back.</p><Blockers list={stop} title="Open items" /></>}
      {stop !== null && !blocked && <p style={{ margin: 0 }}>{archive ? `${name} has cancelled documents, which stay in your books, so it cannot be deleted. Archive it instead: it leaves your lists but the history stays.` : `${name} is removed for good. This cannot be undone.`}</p>}
      {error && <p className="err" role="alert">{error}</p>}
    </Modal>
  );
}
