"use client";
import { useState } from "react";
import { Btn, Card, Chip, Input, PageHead, Tbl } from "../../components/ds";
import { Modal, NotConnected, SaveBar, usePref } from "./ui";

export function Printers() {
  const p = usePref("printers");
  const [open, setOpen] = useState(false);
  const [f, setF] = useState({ name: "", useFor: "", paper: "" });
  if (!p.v) return <Card><p className="muted">Loading…</p></Card>;
  const v = p.v, off = !p.canEdit;
  const close = () => { setOpen(false); setF({ name: "", useFor: "", paper: "" }); };
  return (
    <>
      <PageHead title="Printers" sub="Label printer and normal printer" crumbs={[{ href: "/app/settings", label: "Settings" }]}>
        {!off && <Btn icon="plus" onClick={() => setOpen(true)}>Add printer</Btn>}
      </PageHead>
      <NotConnected>Printers are saved here for your team. Direct printing from Dhagabook needs the print helper on the shop computer, so every printer shows Not connected for now.</NotConnected>
      <Card>
        <Tbl head={[{ label: "Printer" }, { label: "Use for" }, { label: "Paper" }, { label: "Status" }, { label: "" }]} min={620}>
          {v.list.map((x, i) => (
            <tr key={`${x.name}${i}`}><td className="b">{x.name}</td><td>{x.useFor}</td><td>{x.paper}</td><td><Chip tone="grey">Not connected</Chip></td>
              <td className="r">{!off && <Btn kind="danger" className="sm" aria-label={`Delete ${x.name}`} onClick={() => void p.save({ ...v, list: v.list.filter((_, j) => j !== i) })}>Delete</Btn>}</td></tr>
          ))}
        </Tbl>
      </Card>
      <Card title="Label defaults">
        <div className="set-g3">
          <Input label="Barcode type" value={v.barcodeType} disabled={off} onChange={(e) => p.patch({ barcodeType: e.target.value })} />
          <Input label="Show on label" value={v.labelShow} disabled={off} onChange={(e) => p.patch({ labelShow: e.target.value })} />
          <Input label="Labels per row" inputMode="numeric" value={String(v.perRow)} disabled={off} onChange={(e) => p.patch({ perRow: Math.min(6, Math.max(1, Number(e.target.value) || 1)) })} />
        </div>
      </Card>
      {!off && <SaveBar busy={p.busy} saved={p.saved} error={p.error} onSave={() => void p.save()} />}
      {open && (
        <Modal title="Add printer" onClose={close} footer={<><Btn kind="secondary" onClick={close}>Cancel</Btn><Btn disabled={!f.name.trim()} onClick={() => { void p.save({ ...v, list: [...v.list, f] }); close(); }}>Save</Btn></>}>
          <div className="set-mb"><Input label="Printer" value={f.name} onChange={(e) => setF({ ...f, name: e.target.value })} /><Input label="Use for" value={f.useFor} onChange={(e) => setF({ ...f, useFor: e.target.value })} /><Input label="Paper" value={f.paper} onChange={(e) => setF({ ...f, paper: e.target.value })} /></div>
        </Modal>
      )}
    </>
  );
}
