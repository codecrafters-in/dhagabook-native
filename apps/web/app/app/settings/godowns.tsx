"use client";
import { ArchiveFold } from "../../components/archive-list";
import { useState } from "react";
import { Area, Btn, Card, Chip, Input, PageHead, Sel, Tbl, SkelRows } from "../../components/ds";
import { inr } from "../../lib/money";
import { Modal, useMasters, RenameBtn } from "./ui";

const KINDS = { godown: "Godown", shop: "Shop", agent: "Agent" } as const;
const empty = { name: "", kind: "godown", city: "", inCharge: "", address: "" };

export function Godowns() {
  const m = useMasters("godowns", true);
  const [open, setOpen] = useState(false);
  const [f, setF] = useState(empty);
  const close = () => { setOpen(false); setF(empty); };
  const rupees = (n: number) => `₹${inr(n).replace(/\.00$/, "")}`;
  return (
    <>
      <PageHead title="Godowns and shops" sub="Places where you keep stock" crumbs={[{ href: "/app/settings", label: "Settings" }]} primary={{ label: "Add godown", onClick: () => setOpen(true), hidden: !m.canCreate }} />
      {m.error && <p className="set-err" role="alert">{m.error}</p>}
      <Card>
        <Tbl head={[{ label: "Name" }, { label: "Type" }, { label: "City" }, { label: "In charge" }, { label: "Stock value" }, { label: "Status" }, { label: "" }]} min={720}>
          {!m.items && !m.error && <SkelRows cols={7} rows={6} />}
          {(m.items ?? []).map((g) => (
            <tr key={g.id}><td className="b">{g.name}</td><td>{KINDS[g.kind as keyof typeof KINDS] ?? String(g.kind)}</td><td>{String(g.city || "–")}</td><td>{String(g.inCharge || "–")}</td><td>{rupees(m.usage[g.id] ?? 0)}</td><td><Chip tone="green">Active</Chip></td>
              <td className="r">{m.canEdit && <RenameBtn name={g.name} onSave={(n) => m.update(g.id, { name: n })} />}{m.canDelete && <Btn kind="danger" className="sm" aria-label={`Delete ${g.name}`} disabled={(m.usage[g.id] ?? 0) > 0} title={(m.usage[g.id] ?? 0) > 0 ? "Move the stock out of this godown first" : undefined} onClick={() => void m.remove(g.id)}>Delete</Btn>}</td></tr>
          ))}
        </Tbl>
        {m.items?.length === 0 && <p className="empty">No godowns yet.</p>}
        {(m.items ?? []).some((g) => (m.usage[g.id] ?? 0) > 0) && <p className="hint">A godown that still holds stock cannot be deleted: move the stock to another godown first.</p>}
      </Card>
      <ArchiveFold kinds="godown" reload={m.load} />
      {open && (
        <Modal title="Add godown or shop" onClose={close} footer={<><Btn kind="secondary" onClick={close}>Cancel</Btn>
          <Btn disabled={!f.name.trim()} onClick={() => void m.add({ name: f.name, kind: f.kind, city: f.city, inCharge: f.inCharge, address: f.address || null }).then((ok) => ok && close())}>Save</Btn></>}>
          <div className="set-mb">
            <Input label="Name" placeholder="Bhiwandi godown" value={f.name} onChange={(e) => setF({ ...f, name: e.target.value })} />
            <Sel label="Type" value={f.kind} onChange={(e) => setF({ ...f, kind: e.target.value })}><option value="godown">Godown</option><option value="shop">Shop</option><option value="agent">Agent</option></Sel>
            <Input label="City" placeholder="Bhiwandi" value={f.city} onChange={(e) => setF({ ...f, city: e.target.value })} />
            <Input label="In charge" placeholder="Choose person" value={f.inCharge} onChange={(e) => setF({ ...f, inCharge: e.target.value })} />
            <div style={{ gridColumn: "1 / -1" }}><Area label="Address" rows={3} value={f.address} onChange={(e) => setF({ ...f, address: e.target.value })} /></div>
          </div>
        </Modal>
      )}
    </>
  );
}
