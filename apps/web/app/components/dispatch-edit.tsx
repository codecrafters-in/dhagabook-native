"use client";
import { useEffect, useState } from "react";
import type { SalesDoc } from "@dhagabook/shared";
import { ApiError, parties, sales } from "../lib/api";
import { Btn, Input, Sel } from "./ds";
import { Modal } from "../app/_ext/ui";
import { useSession } from "../app/session";

/** Transporter, LR number, vehicle and dispatch date of an issued invoice or order. The LR often arrives after the bill is made. */
export function DispatchEdit({ d, onSaved }: { d: SalesDoc; onSaved: () => void }) {
  const s = useSession();
  const [open, setOpen] = useState(false), [busy, setBusy] = useState(false), [err, setErr] = useState<string>();
  const [trans, setTrans] = useState<{ id: string; name: string }[]>([]);
  const [f, setF] = useState({ transporterId: d.transporterId ?? "", lrNo: d.lrNo ?? "", vehicleNo: d.vehicleNo ?? "", dispatchedOn: d.dispatchedOn ?? "", note: d.note ?? "" });
  useEffect(() => { if (open) void parties.list(s.team.id, { kind: "transporter" }).then((p) => setTrans(p.items), () => undefined); }, [open, s.team.id]);
  if (!s.can("sales", "edit") || (d.kind !== "invoice" && d.kind !== "order") || d.status === "cancelled" || d.status === "draft") return null;
  const save = async () => {
    setBusy(true); setErr(undefined);
    try { await sales.dispatch(s.team.id, d.id, { transporterId: f.transporterId || null, lrNo: f.lrNo.trim(), vehicleNo: f.vehicleNo.trim(), dispatchedOn: f.dispatchedOn || null, note: f.note.trim() }); setOpen(false); onSaved(); }
    catch (e) { setErr(e instanceof ApiError ? e.message : "Could not save."); } finally { setBusy(false); }
  };
  return (
    <>
      <Btn kind="secondary" className="sm" onClick={() => setOpen(true)}>{d.lrNo || d.transporterName ? "Edit dispatch details" : "Add dispatch details"}</Btn>
      {open && <Modal title="Dispatch details" onClose={() => setOpen(false)} footer={<><Btn kind="secondary" onClick={() => setOpen(false)}>Cancel</Btn><Btn busy={busy} onClick={() => void save()}>Save</Btn></>}>
        <div className="fgrid">
          <Sel label="Transporter" value={f.transporterId} onChange={(e) => setF({ ...f, transporterId: e.target.value })}><option value="">None</option>{trans.map((t) => <option key={t.id} value={t.id}>{t.name}</option>)}</Sel>
          <Input label="LR number" value={f.lrNo} maxLength={40} onChange={(e) => setF({ ...f, lrNo: e.target.value })} />
          <Input label="Vehicle number" value={f.vehicleNo} maxLength={20} onChange={(e) => setF({ ...f, vehicleNo: e.target.value.toUpperCase() })} />
          <Input label="Sent on" type="date" value={f.dispatchedOn} onChange={(e) => setF({ ...f, dispatchedOn: e.target.value })} />
        </div>
        <Input label="Note for the customer (printed on the invoice)" value={f.note} maxLength={300} onChange={(e) => setF({ ...f, note: e.target.value })} />
        {err && <p className="err" role="alert">{err}</p>}
      </Modal>}
    </>
  );
}
