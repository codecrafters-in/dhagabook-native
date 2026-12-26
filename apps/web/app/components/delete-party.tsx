"use client";
import { useState } from "react";
import { ApiError, parties } from "../lib/api";
import { toArchive } from "../lib/archive-words";
import { Btn } from "./ds";
import { Modal } from "./acct-ui";

/** Delete a customer, supplier, agent or transporter: they move to the Archive. Their bills and balances stay in the books. */
export function DeleteParty({ tid, id, name, balance, onClose, onDone }: { tid: string; id: string; name: string; /** What is still open, in words. */ balance?: string; onClose: () => void; onDone: () => void }) {
  const [busy, setBusy] = useState(false), [error, setError] = useState<string>();
  async function go() {
    setBusy(true); setError(undefined);
    try { await parties.remove(tid, id); onDone(); } catch (x) { setError(x instanceof ApiError ? x.message : "Could not delete."); setBusy(false); }
  }
  return (
    <Modal title={`Delete ${name}?`} onClose={onClose} footer={<><Btn kind="secondary" onClick={onClose}>Keep it</Btn><Btn kind="danger" busy={busy} onClick={() => void go()}>Delete</Btn></>}>
      <p style={{ margin: 0 }}>{toArchive("Bills and balances stay in your books.")}{balance ? ` ${balance}` : ""}</p>
      {error && <p className="err" role="alert">{error}</p>}
    </Modal>
  );
}
