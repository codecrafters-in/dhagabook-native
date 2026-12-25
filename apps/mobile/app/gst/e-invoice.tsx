import { useState } from "react";
import type { EInvoiceList, EInvoiceRow } from "@dhagabook/shared";
import { useAccess } from "../../lib/access";
import { api } from "../../lib/client";
import { friendlyError } from "../../lib/errors";
import { rupees, shortDate, todayIso } from "../../lib/format";
import { useLoad } from "../../lib/hooks";
import { Stats } from "../../lib/report-ui";
import { saveFile } from "../../lib/save-file";
import { ActionSheet, ConfirmSheet } from "../../lib/sheets";
import { MonthStepper } from "../../lib/staff-ui";
import { Async, Button, Chips, Empty, Field, Note, Row, Screen, go } from "../../lib/ui";
import { DateBox, SheetFrame } from "../../lib/ui-forms";

/** e-Invoices by hand: send the file to the portal, then write back the IRN it gives. */
export default function EInvoices() {
  const [month, setMonth] = useState(todayIso().slice(0, 7)), [tab, setTab] = useState<EInvoiceRow["status"]>("pending"), [pick, setPick] = useState<EInvoiceRow | null>(null), [done, setDone] = useState<EInvoiceRow | null>(null), [drop, setDrop] = useState<EInvoiceRow | null>(null), [err, setErr] = useState(""), [busy, setBusy] = useState(false);
  const load = useLoad(() => api.get<EInvoiceList>("/e-invoices", { month }), [month]), edit = useAccess().can("sales", "edit");
  const file = async (ids: string[]) => { setBusy(true); setErr(""); try { await saveFile(`e-invoices-${month}.json`, JSON.stringify(await api.get<unknown>("/e-invoices/json", { ids: ids.join(",") }), null, 2), "application/json"); } catch (x) { setErr(friendlyError(x)); } finally { setBusy(false); } };
  return (
    <Screen title="e-Invoice" back="/menu" refresh={load}>
      <MonthStepper month={month} onChange={setMonth} max={todayIso().slice(0, 7)} />
      <Async load={load}>{(d) => {
        const rows = d.rows.filter((r) => r.status === tab);
        return (
          <>
            <Stats items={[{ label: "Ready to upload", value: d.pending, tone: d.pending ? "warn" : "plain" }, { label: "IRN received", value: d.doneThisMonth, note: "this month", tone: "good" }]} />
            <Note>Not connected to the GST portal. Send the file from here, upload it on the e-invoice portal, then write back the IRN.</Note>
            <Chips value={tab} onChange={setTab} items={[{ value: "pending", label: "Ready to upload" }, { value: "done", label: "IRN received" }, { value: "cancelled", label: "Cancelled" }]} />
            {err ? <Note bad>{err}</Note> : null}
            {tab === "pending" && rows.length > 1 ? <Button kind="ghost" busy={busy} label={`Send the file for all ${rows.length}`} onPress={() => void file(rows.map((r) => r.docId))} /> : null}
            {rows.length === 0 ? <Empty title="No invoices here" hint="Only confirmed invoices of customers with a GSTIN need an e-invoice." /> : rows.map((r, i) => <Row key={r.docId} first={i === 0} title={r.party} sub={`${r.number} · ${shortDate(r.date)}\n${r.irn ? `IRN ${r.irn.slice(0, 12)}…` : r.gstin}`} right={rupees(r.total)} onPress={() => setPick(r)} />)}
          </>
        );
      }}</Async>
      <ActionSheet visible={!!pick} title={pick?.number} onClose={() => setPick(null)} actions={pick ? [{ label: "Open the invoice", onPress: () => go(`/invoice/${pick.docId}`) }, ...(pick.status === "pending" ? [{ label: "Send the file", onPress: () => void file([pick.docId]) }] : []), ...(pick.status === "pending" && edit ? [{ label: "Write the IRN", onPress: () => setDone(pick) }] : []), ...(pick.status === "done" && edit ? [{ label: "Mark IRN as cancelled", danger: true, onPress: () => setDrop(pick) }] : [])] : []} />
      {done ? <Irn r={done} onClose={() => setDone(null)} onSaved={() => { setDone(null); load.reload(); }} /> : null}
      <ConfirmSheet visible={!!drop} title={`Mark the IRN of ${drop?.number ?? ""} as cancelled?`} message="Do this after you cancelled it on the e-invoice portal." confirmLabel="Mark as cancelled" onConfirm={async () => { if (drop) await api.post(`/e-invoices/${drop.docId}/cancel`, {}); load.reload(); }} onClose={() => setDrop(null)} />
    </Screen>
  );
}

function Irn({ r, onClose, onSaved }: { r: EInvoiceRow; onClose: () => void; onSaved: () => void }) {
  const [f, setF] = useState({ irn: "", ackNo: "", ackDate: todayIso() }), [err, setErr] = useState(""), [busy, setBusy] = useState(false);
  const save = async () => {
    if (!/^[0-9a-fA-F]{64}$/.test(f.irn.trim())) return setErr("The IRN has 64 letters and digits. Copy it from the portal.");
    if (!/^\d{1,20}$/.test(f.ackNo.trim())) return setErr("Enter the acknowledgement number (digits only).");
    setBusy(true); setErr("");
    try { await api.post(`/e-invoices/${r.docId}/done`, { irn: f.irn.trim(), ackNo: f.ackNo.trim(), ackDate: f.ackDate }); onSaved(); } catch (x) { setErr(friendlyError(x)); setBusy(false); }
  };
  return (
    <SheetFrame visible title={`IRN of ${r.number}`} onClose={onClose}>
      <Field label="IRN (64 letters and digits)" value={f.irn} onChangeText={(irn) => setF({ ...f, irn })} multiline maxLength={64} />
      <Field label="Acknowledgement number" value={f.ackNo} onChangeText={(ackNo) => setF({ ...f, ackNo })} keyboardType="number-pad" maxLength={20} />
      <DateBox label="Acknowledgement date" value={f.ackDate} max={todayIso()} onChange={(ackDate) => setF({ ...f, ackDate })} />
      {err ? <Note bad>{err}</Note> : null}
      <Button label="Save" onPress={() => void save()} busy={busy} />
    </SheetFrame>
  );
}
