"use client";
import { useState } from "react";
import { Btn, Card, Chip, Input, PageHead, Sel, Tbl } from "../../components/ds";
import { Modal, ToggleRow, useMasters, usePref } from "./ui";

const split = (r: number) => (r === 0 ? "Nil rated" : `CGST ${r / 2}% + SGST ${r / 2}%`);
const empty = { name: "", rate: "", hsnDefault: "", appliesTo: "Sales and purchase" };

export function Taxes() {
  const m = useMasters("taxes", true);
  const p = usePref("taxes");
  const [open, setOpen] = useState(false);
  const [f, setF] = useState(empty);
  const close = () => { setOpen(false); setF(empty); };
  const rate = Number(f.rate);
  return (
    <>
      <PageHead title="Taxes and GST rates" sub="Rates applied on products" crumbs={[{ href: "/app/settings", label: "Settings" }]}>
        {m.canCreate && <Btn icon="plus" onClick={() => setOpen(true)}>Add tax rate</Btn>}
      </PageHead>
      {m.error && <p className="set-err" role="alert">{m.error}</p>}
      <Card>
        <Tbl head={[{ label: "Name" }, { label: "Rate" }, { label: "Split" }, { label: "Used on" }, { label: "Status" }, { label: "" }]} min={620}>
          {(m.items ?? []).map((t) => (
            <tr key={t.id}><td className="b">{t.name}</td><td>{Number(t.rate)}%</td><td>{split(Number(t.rate))}</td><td>{m.usage[t.id] ?? 0} products</td><td><Chip tone="green">Active</Chip></td>
              <td className="r">{m.canDelete && <Btn kind="danger" className="sm" aria-label={`Delete ${t.name}`} onClick={() => void m.remove(t.id)}>Delete</Btn>}</td></tr>
          ))}
        </Tbl>
        {m.items?.length === 0 && <p className="empty">No tax rates yet.</p>}
      </Card>
      <Card title="Rules">
        <ToggleRow title="Cheaper fabric below ₹1,000 per piece gets 5%" sub="Rate changes by price automatically" on={p.v?.priceBasedFivePct ?? false} disabled={!p.canEdit || !p.v} onChange={(x) => void p.save({ ...p.v!, priceBasedFivePct: x })} />
        <ToggleRow title="Show tax separately on invoice" sub="Taxable value, CGST, SGST, IGST" on={p.v?.showTaxSeparate ?? false} disabled={!p.canEdit || !p.v} onChange={(x) => void p.save({ ...p.v!, showTaxSeparate: x })} />
      </Card>
      {open && (
        <Modal title="Add tax rate" onClose={close} footer={<><Btn kind="secondary" onClick={close}>Cancel</Btn>
          <Btn disabled={!f.name.trim() || f.rate === "" || !(rate >= 0 && rate <= 100)} onClick={() => void m.add({ name: f.name, rate, hsnDefault: f.hsnDefault, appliesTo: f.appliesTo }).then((ok) => ok && close())}>Save</Btn></>}>
          <div className="set-mb">
            <Input label="Name" placeholder="GST 28%" value={f.name} onChange={(e) => setF({ ...f, name: e.target.value })} />
            <Input label="Rate" inputMode="decimal" placeholder="28" value={f.rate} hint="Split into CGST and SGST for same state, IGST for other states" onChange={(e) => setF({ ...f, rate: e.target.value })} />
            <Input label="HSN code default" placeholder="Optional" maxLength={10} value={f.hsnDefault} onChange={(e) => setF({ ...f, hsnDefault: e.target.value })} />
            <Sel label="Applies to" value={f.appliesTo} onChange={(e) => setF({ ...f, appliesTo: e.target.value })}><option>Sales and purchase</option><option>Sales only</option><option>Purchase only</option></Sel>
          </div>
        </Modal>
      )}
    </>
  );
}
