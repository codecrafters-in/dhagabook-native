"use client";
import { toArchive } from "../lib/archive-words";
import { useState } from "react";
import type { PartyDetail } from "@dhagabook/shared";
import { ApiError, parties } from "../lib/api";
import { Btn, Card, Empty, Input, Sel, Tbl } from "./ds";
import { rs } from "./sales-bits";

const day = (iso: string) => new Date(`${iso}T00:00:00`).toLocaleDateString("en-IN", { day: "2-digit", month: "short", year: "numeric" });

/** Old unpaid bills from before this app, one row each with its own bill date and due date, so ageing and reminders are right. */
export function OpeningBills({ tid, party, canEdit, canDelete, onChanged }: { tid: string; party: PartyDetail; canEdit: boolean; canDelete: boolean; onChanged: () => void }) {
  const vendorOnly = party.kinds.includes("vendor") && !party.kinds.includes("customer");
  const [open, setOpen] = useState(false), [err, setErr] = useState<string>(), [busy, setBusy] = useState(false);
  const [f, setF] = useState({ ref: "", billDate: "", dueDate: "", amount: "", type: vendorOnly ? "payable" : "receivable" });
  if (!canEdit && party.openings.length === 0) return null;
  async function save() {
    if (!(Number(f.amount) > 0)) return setErr("Enter the amount");
    if (!f.billDate) return setErr("Enter the bill date");
    if (f.dueDate && f.dueDate < f.billDate) return setErr("The due date cannot be before the bill date");
    setBusy(true); setErr(undefined);
    try { await parties.addOpening(tid, party.id, { book: "gst", type: f.type as "receivable" | "payable", amount: Number(f.amount), billDate: f.billDate, dueDate: f.dueDate || null, ref: f.ref }); setOpen(false); setF({ ...f, ref: "", amount: "" }); onChanged(); }
    catch (e) { setErr(e instanceof ApiError ? e.message : "Could not save."); } finally { setBusy(false); }
  }
  return (
    <Card title="Old bills (opening balance)" sub="Unpaid bills from before you started. Each keeps its own date so ageing is right." action={canEdit ? <Btn kind="secondary" onClick={() => setOpen(!open)}>Add old bill</Btn> : undefined}>
      {open && (
        <div style={{ marginBottom: 12 }}>
          <div className="fgrid">
            <Input label="Bill number" value={f.ref} maxLength={60} onChange={(e) => setF({ ...f, ref: e.target.value })} />
            <Input label="Bill date" type="date" value={f.billDate} onChange={(e) => setF({ ...f, billDate: e.target.value })} />
            <Input label="Due date" type="date" value={f.dueDate} onChange={(e) => setF({ ...f, dueDate: e.target.value })} />
            <Input label="Amount" type="number" min={0} step="0.01" value={f.amount} onChange={(e) => setF({ ...f, amount: e.target.value })} />
            <Sel label="Type" value={f.type} onChange={(e) => setF({ ...f, type: e.target.value })}><option value="receivable">They owe me</option><option value="payable">I owe them</option></Sel>
          </div>
          {err && <p className="err" role="alert" style={{ marginBottom: 0 }}>{err}</p>}
          <div style={{ display: "flex", gap: 8, flexWrap: "wrap", marginTop: 16 }}><Btn busy={busy} onClick={() => void save()}>Save old bill</Btn><Btn kind="secondary" onClick={() => setOpen(false)}>Cancel</Btn></div>
        </div>
      )}
      {party.openings.length === 0 ? <Empty>No old bills.</Empty> : (
        <Tbl cards min={520} head={[{ label: "Bill" }, { label: "Date" }, { label: "Due" }, { label: "Amount", right: true }, { label: "Paid", right: true }, { label: <span className="sr">Actions</span>, w: 80 }]}>
          {party.openings.map((o) => (
            <tr key={o.id}><td className="b">{o.ref || "Opening balance"}{o.type === "payable" ? " (you owe)" : ""}</td><td>{day(o.billDate)}</td><td>{o.dueDate ? day(o.dueDate) : "–"}</td><td className="r">{rs(o.amount)}</td><td className="r">{rs(o.settled ?? 0)}</td>
              <td className="r">{canDelete && !(o.settled && o.settled > 0) && <Btn kind="secondary" onClick={() => { if (window.confirm(`Delete this old bill? ${toArchive()}`)) void parties.removeOpening(tid, o.id).then(onChanged, (e) => setErr(e instanceof ApiError ? e.message : "Could not remove.")); }}>Delete</Btn>}</td></tr>
          ))}
        </Tbl>
      )}
    </Card>
  );
}
