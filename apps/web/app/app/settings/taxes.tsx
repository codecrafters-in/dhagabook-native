"use client";
import { ArchiveFold } from "../../components/archive-list";
import { useState } from "react";
import { GST_STATES } from "@dhagabook/shared";
import { Btn, Card, Chip, Input, PageHead, Sel, Tbl, SkelRows } from "../../components/ds";
import { Modal, useMasters, RenameBtn, usePref } from "./ui";

const split = (r: number) => (r === 0 ? "Nil rated" : `CGST ${r / 2}% + SGST ${r / 2}%`);
const empty = { name: "", rate: "", hsnDefault: "", appliesTo: "Sales and purchase" };

function EwayLimit() {
  const p = usePref("eway");
  const [code, setCode] = useState(""), [amt, setAmt] = useState(""), [gen, setGen] = useState<string>();
  if (!p.v) return null;
  const v = p.v;
  return (
    <Card title="e-Way bill limit" sub="An e-way bill is needed when the goods are worth more than this. Some states allow a higher limit inside the state.">
      <div className="set-mb">
        <Input label="General limit (Rs)" inputMode="numeric" value={gen ?? String(v.limit)} disabled={!p.canEdit} onChange={(e) => setGen(e.target.value.replace(/\D/g, ""))} />
        {p.canEdit && gen !== undefined && gen !== String(v.limit) && <Btn onClick={() => void p.save({ ...v, limit: Number(gen) || 0 }).then(() => setGen(undefined))}>Save limit</Btn>}
      </div>
      {Object.entries(v.stateLimits).map(([c, n]) => <p key={c} style={{ margin: "6px 0" }}>{GST_STATES[c] ?? c}: Rs {n.toLocaleString("en-IN")} {p.canEdit && <Btn kind="secondary" className="sm" onClick={() => { const rest = Object.fromEntries(Object.entries(v.stateLimits).filter(([k]) => k !== c)); void p.save({ ...v, stateLimits: rest }); }}>Remove</Btn>}</p>)}
      {p.canEdit && <div className="set-mb">
        <Sel label="Seller state" value={code} onChange={(e) => setCode(e.target.value)}><option value="">Choose state</option>{Object.entries(GST_STATES).map(([c, n]) => <option key={c} value={c}>{n}</option>)}</Sel>
        <Input label="Limit for this state (Rs)" inputMode="numeric" value={amt} onChange={(e) => setAmt(e.target.value.replace(/\D/g, ""))} />
        <Btn disabled={!code || amt === ""} onClick={() => void p.save({ ...v, stateLimits: { ...v.stateLimits, [code]: Number(amt) } }).then(() => { setCode(""); setAmt(""); })}>Add state limit</Btn>
      </div>}
    </Card>
  );
}

export function Taxes() {
  const m = useMasters("taxes", true);
  const [open, setOpen] = useState(false);
  const [f, setF] = useState(empty);
  const close = () => { setOpen(false); setF(empty); };
  const rate = Number(f.rate);
  return (
    <>
      <PageHead title="Taxes and GST rates" sub="Rates applied on products" crumbs={[{ href: "/app/settings", label: "Settings" }]} primary={{ label: "Add tax rate", onClick: () => setOpen(true), hidden: !m.canCreate }} />
      {m.error && <p className="set-err" role="alert">{m.error}</p>}
      <Card>
        <Tbl cards head={[{ label: "Name" }, { label: "Rate" }, { label: "Split" }, { label: "Used on" }, { label: "Status" }, { label: "" }]} min={620}>
          {!m.items && !m.error && <SkelRows cols={6} rows={6} />}
          {(m.items ?? []).map((t) => (
            <tr key={t.id}><td className="b">{t.name}</td><td>{Number(t.rate)}%</td><td>{split(Number(t.rate))}</td><td>{m.usage[t.id] ?? 0} products</td><td><Chip tone="green">Active</Chip></td>
              <td className="r">{m.canEdit && <RenameBtn name={t.name} onSave={(n) => m.update(t.id, { name: n })} />}{m.canDelete && <Btn kind="danger" className="sm" aria-label={`Delete ${t.name}`} onClick={() => void m.remove(t.id)}>Delete</Btn>}</td></tr>
          ))}
        </Tbl>
        {m.items?.length === 0 && <p className="empty">No tax rates yet.</p>}
      </Card>
      <ArchiveFold kinds="tax" reload={m.load} />
      <Card title="How tax is worked out">
        <p className="muted" style={{ margin: 0 }}>Prices on bills, estimates and the counter are before GST, and the tax is added on top, using the rate set on each product. Another state is charged IGST; your own state is charged CGST and SGST. Tax is always shown separately: taxable value, then CGST and SGST (or IGST). If one fabric needs 5% below ₹1,000 and 12% above, give the products different rates.</p>
      </Card>
      <EwayLimit />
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
