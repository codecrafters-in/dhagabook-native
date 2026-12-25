"use client";
import { useState } from "react";
import { type SetInfo } from "@dhagabook/shared";
import { stock } from "../../lib/api";
import { Btn, Swatch } from "../../components/ds";
import { Modal, ModalActions } from "../../components/acct-ui";
import { fail } from "./bits";

/** Pack any mix of this set's colours and sizes as one bundle, e.g. leftover colours and sizes. */
export function CustomBundle({ set, tid, onClose, onDone }: { set: SetInfo; tid: string; onClose: () => void; onDone: (m: string) => void }) {
  const cols = set.colours.length ? set.colours : [{ id: "", name: "All", hex: null as string | null }];
  const [name, setName] = useState(`${set.name} - custom`), [q, setQ] = useState<Record<string, string>>({}), [all, setAll] = useState("1");
  const [error, setError] = useState<string>(), [busy, setBusy] = useState(false);
  const key = (c: string, z: string) => `${c}|${z}`;
  const cells = cols.flatMap((c) => set.sizes.map((z) => ({ colourId: c.id || null, sizeId: z.id, sets: Math.floor(Number(q[key(c.id, z.id)])) || 0 }))).filter((x) => x.sets > 0);
  const total = cells.reduce((a, x) => a + x.sets, 0);
  async function save() {
    if (!name.trim()) return setError("Enter the bundle name");
    if (!cells.length) return setError("Type how many sets for at least one colour and size");
    setBusy(true); setError(undefined);
    try { await stock.customBundle(tid, set.id, { name: name.trim(), cells }); onDone(`${name.trim()} built. Press Make to pack it.`); } catch (e) { setError(fail(e)); setBusy(false); }
  }
  const fill = () => { const v = String(Math.max(1, Math.floor(Number(all)) || 1)); setQ(Object.fromEntries(cols.flatMap((c) => set.sizes.map((z) => [key(c.id, z.id), v])))); };
  return (
    <Modal title="Build custom bundle" wide onClose={onClose} footer={<ModalActions onCancel={onClose} save="Build bundle" busy={busy} onSave={save} />}>
      <p className="sub" style={{ margin: 0 }}>Pack any mix of this set into one bundle: type how many sets of each colour and size.</p>
      <label className="fld">Bundle name<input value={name} maxLength={80} onChange={(e) => setName(e.target.value)} aria-label="Bundle name" /></label>
      <div className="bs-fill">
        <label className="fld">Same number for all<input inputMode="numeric" value={all} onChange={(e) => setAll(e.target.value.replace(/\D/g, ""))} aria-label="Same number for all" /></label>
        <Btn kind="soft" onClick={fill}>Fill all</Btn><Btn kind="secondary" onClick={() => setQ({})}>Clear</Btn>
      </div>
      <div className="bs-wrap"><table className="tb bs-tb">
        <thead><tr><th>Color</th>{set.sizes.map((z) => <th key={z.id} className="r">{z.name}</th>)}</tr></thead>
        <tbody>{cols.map((c) => <tr key={c.id}><td><span className="cellp">{c.id && <Swatch hex={c.hex ?? "#DCE8E1"} size={28} />}<b>{c.name}</b></span></td>
          {set.sizes.map((z) => <td key={z.id} className="r"><input className="bs-in" inputMode="numeric" placeholder="0" aria-label={`${c.name} ${z.name} sets`} onFocus={(e) => e.currentTarget.select()} value={q[key(c.id, z.id)] ?? ""} onChange={(e) => setQ((o) => ({ ...o, [key(c.id, z.id)]: e.target.value.replace(/\D/g, "") }))} /></td>)}</tr>)}</tbody>
      </table></div>
      <p className="muted" style={{ margin: 0 }}>{total ? `${total} ${total === 1 ? "set" : "sets"} = ${total * set.pieces.reduce((a, p) => a + p.qty, 0)} pieces in one bundle.` : "Leave a box empty to skip it."}</p>
      {error && <p className="err" role="alert">{error}</p>}
    </Modal>
  );
}

