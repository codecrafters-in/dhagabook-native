import { useState } from "react";
import type { EInvoiceList, EInvoiceRow } from "@dhagabook/shared";
import { useAccess } from "../../lib/access";
import { api } from "../../lib/client";
import { friendlyError } from "../../lib/errors";
import { rupees, shortDate, todayIso } from "../../lib/format";
import { useLoad, useSlice } from "../../lib/hooks";
import { ListScreen } from "../../lib/list";
import { saveFile } from "../../lib/save-file";
import { ActionSheet, ConfirmSheet } from "../../lib/sheets";
import { GST_PAGE } from "../../lib/pages";
import { MonthStepper } from "../../lib/staff-ui";
import { Badge, Button, Field, Note, Row, Txt, go } from "../../lib/ui";
import { DateBox, SheetFrame } from "../../lib/ui-forms";

/** e-Invoices by hand: send the file to the portal, then write back the IRN it gives. */
export default function EInvoices() {
  const [month, setMonth] = useState(todayIso().slice(0, 7)), [tab, setTab] = useState<EInvoiceRow["status"]>("pending"), [pick, setPick] = useState<EInvoiceRow | null>(null), [done, setDone] = useState<EInvoiceRow | null>(null), [drop, setDrop] = useState<EInvoiceRow | null>(null), [err, setErr] = useState(""), [busy, setBusy] = useState(false), [q, setQ] = useState("");
  const load = useLoad(() => api.get<EInvoiceList>("/e-invoices", { month }), [month]), edit = useAccess().can("sales", "edit");
  const file = async (ids: string[]) => { setBusy(true); setErr(""); try { await saveFile(`e-invoices-${month}.json`, JSON.stringify(await api.get<unknown>("/e-invoices/json", { ids: ids.join(",") }), null, 2), "application/json"); } catch (x) { setErr(friendlyError(x)); } finally { setBusy(false); } };
  const all = load.data?.rows ?? [], of = (x: EInvoiceRow["status"]) => all.filter((r) => r.status === x), w = q.trim().toLowerCase(), waiting = of("pending");
  const { rows, pages } = useSlice(of(tab).filter((r) => !w || `${r.number} ${r.party} ${r.gstin} ${r.irn}`.toLowerCase().includes(w)), [month, tab, w], GST_PAGE);
  return (
    <ListScreen numbered title="e-Invoice" load={load} pages={pages} noun={["invoice", "invoices"]} tabs={<MonthStepper month={month} onChange={setMonth} max={todayIso().slice(0, 7)} />}
      add={waiting.length ? { label: `Send the file for all ${waiting.length} ready invoices`, short: { text: busy ? "Wait" : "Send all", icon: "share" }, onPress: () => { if (!busy) void file(waiting.map((r) => r.docId)); } } : undefined}
      search={{ value: q, onChange: setQ, placeholder: "Search invoice, customer or GSTIN" }}
      chips={{ value: tab, onChange: setTab, items: [{ value: "pending", label: `Ready (${waiting.length})` }, { value: "done", label: `IRN received (${of("done").length})` }, { value: "cancelled", label: `Cancelled (${of("cancelled").length})` }] }}
      summary={<>{err ? <Note bad>{err}</Note> : null}{tab === "pending" && waiting.length ? <Note>Send the file, upload it on the e-invoice portal, then tap the invoice here and write its IRN.</Note> : null}</>}
      empty={{ narrowed: !!w, title: "No invoices here", hint: "Only confirmed invoices of customers with a GSTIN need an e-invoice." }}
      sheets={<>
      <ActionSheet visible={!!pick} title={pick?.number} onClose={() => setPick(null)} actions={pick ? [{ label: "Open the invoice", onPress: () => go(`/invoice/${pick.docId}`) }, ...(pick.status === "pending" ? [{ label: "Send the file", onPress: () => void file([pick.docId]) }] : []), ...(pick.status === "pending" && edit ? [{ label: "Write the IRN", onPress: () => setDone(pick) }] : []), ...(pick.status === "done" && edit ? [{ label: "Mark IRN as cancelled", danger: true, onPress: () => setDrop(pick) }] : [])] : []} />
      {done ? <Irn r={done} onClose={() => setDone(null)} onSaved={() => { setDone(null); load.reload(); }} /> : null}
      <ConfirmSheet visible={!!drop} title={`Mark the IRN of ${drop?.number ?? ""} as cancelled?`} message="Do this after you cancelled it on the e-invoice portal." confirmLabel="Mark as cancelled" onConfirm={async () => { if (drop) await api.post(`/e-invoices/${drop.docId}/cancel`, {}); load.reload(); }} onClose={() => setDrop(null)} />
      </>}>
      {rows.map((r) => <Row key={r.docId} short title={r.party} sub={[r.number, shortDate(r.date), r.irn ? `IRN ${r.irn.slice(0, 8)}…` : ""].filter(Boolean).join(" · ")} right={<><Txt size={15} weight="700">{rupees(r.total)}</Txt><Badge label={r.status === "pending" ? "Ready" : r.status === "done" ? "IRN received" : "Cancelled"} tone={r.status === "pending" ? "warn" : r.status === "done" ? "good" : "muted"} /></>} onPress={() => setPick(r)} />)}
    </ListScreen>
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
