"use client";
import { useState } from "react";
import { Btn, Card, Input, PageHead, Tbl } from "../../components/ds";
import { Modal, ToggleRow, useMasters, usePref } from "./ui";

export function Units() {
  const m = useMasters("units");
  const p = usePref("units");
  const [open, setOpen] = useState(false);
  const [f, setF] = useState({ name: "", code: "", usedFor: "", convertsTo: "" });
  const close = () => { setOpen(false); setF({ name: "", code: "", usedFor: "", convertsTo: "" }); };
  return (
    <>
      <PageHead title="Units" sub="How you count and sell" crumbs={[{ href: "/app/settings", label: "Settings" }]}>
        {m.canCreate && <Btn icon="plus" onClick={() => setOpen(true)}>Add unit</Btn>}
      </PageHead>
      {m.error && <p className="set-err" role="alert">{m.error}</p>}
      <Card>
        <Tbl head={[{ label: "Unit" }, { label: "Short" }, { label: "Used for" }, { label: "Converts to" }, { label: "" }]} min={560}>
          {(m.items ?? []).map((u) => (
            <tr key={u.id}><td className="b">{u.name}</td><td>{String(u.code)}</td><td>{String(u.usedFor || "-")}</td><td>{String(u.convertsTo || "-")}</td>
              <td className="r">{m.canDelete && <Btn kind="danger" className="sm" aria-label={`Delete ${u.name}`} onClick={() => void m.remove(u.id)}>Delete</Btn>}</td></tr>
          ))}
        </Tbl>
        {m.items?.length === 0 && <p className="empty">No units yet.</p>}
      </Card>
      <Card title="Fabric rolls">
        <ToggleRow title="Track each roll separately" sub="Every roll gets a number and a length" on={p.v?.trackRolls ?? false} disabled={!p.canEdit || !p.v} onChange={(x) => void p.save({ ...p.v!, trackRolls: x })} />
        <ToggleRow title="Sell by cut length" sub="Sell any meters from a roll" on={p.v?.cutLength ?? false} disabled={!p.canEdit || !p.v} onChange={(x) => void p.save({ ...p.v!, cutLength: x })} />
      </Card>
      {open && (
        <Modal title="Add unit" onClose={close} footer={<><Btn kind="secondary" onClick={close}>Cancel</Btn><Btn disabled={!f.name.trim() || !f.code.trim()} onClick={() => void m.add({ name: f.name, code: f.code, usedFor: f.usedFor, convertsTo: f.convertsTo }).then((ok) => ok && close())}>Save</Btn></>}>
          <div className="set-mb">
            <Input label="Unit" value={f.name} onChange={(e) => setF({ ...f, name: e.target.value })} /><Input label="Short" value={f.code} maxLength={10} onChange={(e) => setF({ ...f, code: e.target.value })} />
            <Input label="Used for" value={f.usedFor} onChange={(e) => setF({ ...f, usedFor: e.target.value })} /><Input label="Converts to" value={f.convertsTo} onChange={(e) => setF({ ...f, convertsTo: e.target.value })} />
          </div>
        </Modal>
      )}
    </>
  );
}
