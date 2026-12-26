"use client";
import { useState } from "react";
import type { PartyListItem } from "@dhagabook/shared";
import { ApiError, api, parties } from "../lib/api";
import { Btn, Input } from "./ds";
import { Modal } from "../app/_ext/ui";
import { useSession } from "../app/session";

/** Moves a duplicate party's documents, payments and balances onto the party that stays. */
export function MergeParty({ id, name, onClose, onDone }: { id: string; name: string; onClose: () => void; onDone: (intoId: string) => void }) {
  const s = useSession();
  const [q, setQ] = useState(""), [hits, setHits] = useState<PartyListItem[]>([]), [pick, setPick] = useState<PartyListItem | null>(null), [busy, setBusy] = useState(false), [err, setErr] = useState<string>();
  const search = (v: string) => { setQ(v); setPick(null); if (v.trim().length < 2) return setHits([]); void parties.search(s.team.id, v.trim()).then((r) => setHits(r.filter((x) => x.id !== id)), () => undefined); };
  const go = async () => { if (!pick) return; setBusy(true); setErr(undefined); try { await api(`/teams/${s.team.id}/parties/${id}/merge`, { body: { intoId: pick.id }, auth: true }); onDone(pick.id); } catch (e) { setErr(e instanceof ApiError ? e.message : "Could not merge."); } finally { setBusy(false); } };
  return (
    <Modal title={`Merge ${name} into another party`} onClose={onClose} footer={<><Btn kind="secondary" onClick={onClose}>Cancel</Btn><Btn busy={busy} disabled={!pick} onClick={() => void go()}>Merge</Btn></>}>
      <p style={{ marginTop: 0 }}>All bills, payments, orders and balances of {name} move to the party you choose. {name} then goes to the Archive and its phone number is kept in the other party's notes. This cannot be undone.</p>
      <Input label="Search the party to keep" value={q} onChange={(e) => search(e.target.value)} />
      <div className="sl-rows">{hits.slice(0, 8).map((h) => <button type="button" key={h.id} className={`tr${pick?.id === h.id ? " sel" : ""}`} onClick={() => setPick(h)}><span>{h.name}</span><span className="muted">{pick?.id === h.id ? "Chosen" : h.phone}</span></button>)}</div>
      {err && <p className="err" role="alert">{err}</p>}
    </Modal>
  );
}
