"use client";
import { useState } from "react";
import { ApiError, parties } from "../lib/api";
import { Btn } from "./ds";
import { Modal } from "./acct-ui";

/** Delete a customer, vendor, agent or transporter. When it has documents or balances, offer to archive it instead. */
export function DeleteParty({ tid, id, name, onClose, onDone }: { tid: string; id: string; name: string; onClose: () => void; onDone: () => void }) {
  const [archive, setArchive] = useState(false), [busy, setBusy] = useState(false), [error, setError] = useState<string>();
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
  return (
    <Modal title={archive ? `Archive ${name}?` : `Delete ${name}?`} onClose={onClose}
      footer={<><Btn kind="secondary" onClick={onClose}>Keep it</Btn><Btn kind={archive ? "primary" : "danger"} busy={busy} onClick={() => void go()}>{archive ? "Archive" : "Delete"}</Btn></>}>
      <p style={{ margin: 0 }}>{archive ? `${name} has balances or documents, so it cannot be deleted. Archive it instead: it leaves your lists but stays in your books.` : `${name} is removed for good. This cannot be undone.`}</p>
      {error && <p className="err" role="alert">{error}</p>}
    </Modal>
  );
}
