"use client";
import { ArchiveFold } from "../../components/archive-list";
import { useState } from "react";
import type { MasterItem } from "@dhagabook/shared";
import { Btn, Card, Input, PageHead, Tbl, SkelRows } from "../../components/ds";
import { Modal, useMasters, RenameBtn } from "./ui";

const due = (t: MasterItem) => (t.onAgent ? "When agent collects" : Number(t.days) === 0 ? "Same day" : `${t.days} days after bill`);
const early = (t: MasterItem) => (Number(t.earlyDiscountPct) > 0 ? `${t.earlyDiscountPct}% if paid in ${t.earlyDiscountDays} days` : "–");
const empty = { name: "", days: "0", pct: "", pctDays: "" };

export function Terms() {
  const m = useMasters("terms", true);
  const [open, setOpen] = useState(false);
  const [f, setF] = useState(empty);
  const close = () => { setOpen(false); setF(empty); };
  return (
    <>
      <PageHead title="Payment terms" sub="When customers and suppliers should pay" crumbs={[{ href: "/app/settings", label: "Settings" }]} primary={{ label: "Add payment term", onClick: () => setOpen(true), hidden: !m.canCreate }} />
      {m.error && <p className="set-err" role="alert">{m.error}</p>}
      <Card>
        <Tbl head={[{ label: "Name" }, { label: "Due" }, { label: "Early payment discount" }, { label: "Used by" }, { label: "" }]} min={620}>
          {!m.items && !m.error && <SkelRows cols={5} rows={6} />}
          {(m.items ?? []).map((t) => (
            <tr key={t.id}><td className="b">{t.name}</td><td>{due(t)}</td><td>{early(t)}</td><td>{m.usage[t.id] ?? 0} parties</td>
              <td className="r">{m.canEdit && <RenameBtn name={t.name} onSave={(n) => m.update(t.id, { name: n })} />}{m.canDelete && <Btn kind="danger" className="sm" aria-label={`Delete ${t.name}`} onClick={() => void m.remove(t.id)}>Delete</Btn>}</td></tr>
          ))}
        </Tbl>
        {m.items?.length === 0 && <p className="empty">No payment terms yet.</p>}
      </Card>
      <ArchiveFold kinds="term" reload={m.load} />
      {open && (
        <Modal title="Add payment term" onClose={close} footer={<><Btn kind="secondary" onClick={close}>Cancel</Btn>
          <Btn disabled={!f.name.trim()} onClick={() => void m.add({ name: f.name, days: Number(f.days) || 0, earlyDiscountPct: Number(f.pct) || 0, earlyDiscountDays: Number(f.pctDays) || 0 }).then((ok) => ok && close())}>Save</Btn></>}>
          <div className="set-mb">
            <Input label="Name" value={f.name} onChange={(e) => setF({ ...f, name: e.target.value })} /><Input label="Due (days after bill)" inputMode="numeric" value={f.days} onChange={(e) => setF({ ...f, days: e.target.value })} />
            <Input label="Early payment discount %" inputMode="decimal" value={f.pct} onChange={(e) => setF({ ...f, pct: e.target.value })} /><Input label="If paid within (days)" inputMode="numeric" value={f.pctDays} onChange={(e) => setF({ ...f, pctDays: e.target.value })} />
          </div>
        </Modal>
      )}
    </>
  );
}
