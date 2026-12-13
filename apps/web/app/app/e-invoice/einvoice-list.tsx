"use client";
import { useMemo, useState } from "react";
import { GSP_NOTE, type EInvoiceRow } from "@dhagabook/shared";
import { Btn, Card, Chip, Empty, Input, Kpi, PageHead, ListToolbar, TabsBar, Tbl, ListSkel } from "../../components/ds";
import { gst } from "../../lib/ext-api";
import { todayIso } from "../../lib/dates";
import { useSession } from "../session";
import { CheckAll, CheckRow, Err, ExportPrint, FSel, Modal, RowMenu, dm, downloadJson, errMsg, exportRows, monthOpts, rs, thisMonth, useLoad, useSelection } from "../_ext/ui";

type Tab = "pending" | "done" | "cancelled";
const TONE = { pending: "yellow", done: "green", cancelled: "grey" } as const;
const LABEL = { pending: "Ready to upload", done: "IRN received", cancelled: "Cancelled" } as const;
const mask = (g: string) => g || "No GSTIN";

/** Manual upload: the app builds the portal's JSON; the owner uploads it on the e-invoice portal and types back the IRN, acknowledgement number and date. */
export function EInvoiceList() {
  const s = useSession();
  const [month, setMonth] = useState(thisMonth()), [tab, setTab] = useState<Tab>("pending"), [q, setQ] = useState(""), [cust, setCust] = useState("");
  const { data, error, reload } = useLoad(() => gst.einvoices(s.team.id, month), [s.team.id, month]);
  const { sel, toggle, all, clear } = useSelection();
  const [done, setDone] = useState<EInvoiceRow | null>(null), [fail, setFail] = useState<string>(), [busy, setBusy] = useState(false);
  const canEdit = s.can("sales", "edit");
  const rows = data?.rows ?? [];
  const shown = useMemo(() => rows.filter((r) => r.status === tab && (!cust || r.party === cust) && (!q || `${r.number} ${r.party}`.toLowerCase().includes(q.toLowerCase()))), [rows, tab, cust, q]);
  const parties = [...new Set(rows.map((r) => r.party))].sort();
  const selected = [...sel];
  const download = async (ids: string[]) => {
    setFail(undefined); setBusy(true);
    try { downloadJson(ids.length === 1 ? `e-invoice-${rows.find((r) => r.docId === ids[0])?.number.replace(/[^\w-]+/g, "-")}.json` : `e-invoices-${month}.json`, await gst.einvoiceFile(s.team.id, ids)); clear(); }
    catch (e) { setFail(errMsg(e)); } finally { setBusy(false); }
  };
  const cancelIrn = async (r: EInvoiceRow) => { setFail(undefined); try { await gst.einvoiceCancel(s.team.id, r.docId); await reload(); } catch (e) { setFail(errMsg(e)); } };
  const row = (r: EInvoiceRow) => (
    <tr key={r.docId} className={sel.has(r.docId) ? "sel" : undefined}>
      <td>{r.status === "pending" ? <CheckRow id={r.docId} sel={sel} toggle={toggle} /> : null}</td><td className="b">{r.number}</td><td>{dm(r.date)}</td><td>{r.party}</td><td>{mask(r.gstin)}</td><td className="r">{rs(r.total)}</td>
      <td><Chip tone={TONE[r.status]}>{LABEL[r.status]}</Chip>{r.irn && <small className="sub" style={{ display: "block" }} title={r.irn}>IRN {r.irn.slice(0, 10)}... · Ack {r.ackNo}</small>}</td>
      <td className="r"><RowMenu items={[
        ...(r.status === "pending" ? [{ label: "Download e-invoice JSON", onClick: () => void download([r.docId]) }] : []),
        ...(r.status === "pending" && canEdit ? [{ label: "Mark as generated", onClick: () => { setFail(undefined); setDone(r); } }] : []),
        ...(r.status === "done" && canEdit ? [{ label: "Mark IRN as cancelled", danger: true, onClick: () => void cancelIrn(r) }] : []),
      ]} /></td>
    </tr>
  );
  return (
    <>
      <PageHead title="e-Invoice (manual upload)" sub="Make the file here, upload it on the e-invoice portal, then type back the IRN" primary={{ label: `Download JSON for ${selected.length} selected`, icon: "download", onClick: () => { if (!busy) void download(selected); }, hidden: selected.length === 0 }} />
      <div className="warnbox" role="note"><b>Not connected to the GST portal</b><p style={{ margin: "4px 0 0" }}>{GSP_NOTE}</p></div>
      <Err>{error ?? fail}</Err>
      <div className="kpis">
        <Kpi tone="yellow" label="Ready to upload" value={data?.pending ?? 0} note="Download the JSON" testId="einv-pending" />
        <Kpi tone="green" label="IRN received this month" value={data?.doneThisMonth ?? 0} note="typed in from the portal" />
      </div>
      <TabsBar items={[{ id: "pending", label: "Ready to upload" }, { id: "done", label: "IRN received" }, { id: "cancelled", label: "Cancelled" }]} value={tab} onChange={(v) => setTab(v as Tab)} />
      <ListToolbar search={{ value: q, onChange: setQ, placeholder: "Search invoice" }} active={(month !== thisMonth() ? 1 : 0) + (cust ? 1 : 0)} filters={<><FSel label="Month" value={month} onChange={setMonth} options={monthOpts().map((m) => ({ v: m.v, label: m.v === thisMonth() ? "This month" : m.label }))} />
          <FSel label="Customer" value={cust} onChange={setCust} options={[{ v: "", label: "All customers" }, ...parties.map((p) => ({ v: p, label: p }))]} /></>} actions={<ExportPrint onExport={() => exportRows(`e-invoices-${month}.csv`, ["Invoice", "Date", "Customer", "GSTIN", "Amount", "Status", "IRN", "Ack no", "Ack date"], shown.map((r) => [r.number, r.date, r.party, r.gstin, r.total, LABEL[r.status], r.irn, r.ackNo, r.ackDate ?? ""]))} />} />
      {!data && !error ? <ListSkel cols={[4,12,12,24,18,12,12]} /> : shown.length === 0 ? <Card><Empty>No invoices here. Only confirmed GST invoices of customers with a GSTIN need an e-invoice.</Empty></Card> : (
        <Tbl cards min={760} head={[{ label: tab === "pending" ? <CheckAll ids={shown.map((r) => r.docId)} sel={sel} all={all} /> : "", w: 44 }, { label: "Invoice" }, { label: "Date" }, { label: "Customer" }, { label: "GSTIN" }, { label: "Amount", right: true }, { label: "Status" }, { label: <span className="sr">Actions</span>, w: 56 }]}>{shown.map(row)}</Tbl>
      )}
      {done && <MarkDone r={done} onClose={() => setDone(null)} onSave={async (b) => { await gst.einvoiceDone(s.team.id, done.docId, b); setDone(null); await reload(); }} />}
    </>
  );
}

function MarkDone({ r, onClose, onSave }: { r: EInvoiceRow; onClose: () => void; onSave: (b: { irn: string; ackNo: string; ackDate: string; signedQr?: string }) => Promise<void> }) {
  const [f, setF] = useState({ irn: "", ackNo: "", ackDate: todayIso(), signedQr: "" }), [e, setE] = useState<string>(), [busy, setBusy] = useState(false);
  const go = async () => {
    if (!/^[0-9a-fA-F]{64}$/.test(f.irn.trim())) return setE("The IRN has 64 letters and digits. Copy it from the portal.");
    if (!/^\d{1,20}$/.test(f.ackNo.trim())) return setE("Enter the acknowledgement number (digits only).");
    if (!f.ackDate) return setE("Enter the acknowledgement date.");
    setE(undefined); setBusy(true);
    try { await onSave({ irn: f.irn.trim(), ackNo: f.ackNo.trim(), ackDate: f.ackDate, ...(f.signedQr.trim() ? { signedQr: f.signedQr.trim() } : {}) }); } catch (x) { setE(errMsg(x)); setBusy(false); }
  };
  return (
    <Modal title={`Mark ${r.number} as generated`} onClose={onClose} footer={<><Btn kind="secondary" onClick={onClose}>Cancel</Btn><Btn busy={busy} onClick={() => void go()}>Save</Btn></>}>
      <p className="xt-note">{r.party}. Copy these from the e-invoice portal after you upload the JSON. The IRN then shows on the invoice and its print.</p>
      <div className="fgrid">
        <Input label="IRN" value={f.irn} maxLength={64} placeholder="64 letters and digits" onChange={(x) => setF({ ...f, irn: x.target.value.replace(/\s/g, "") })} />
        <Input label="Acknowledgement number" inputMode="numeric" value={f.ackNo} onChange={(x) => setF({ ...f, ackNo: x.target.value.replace(/\D/g, "") })} />
        <Input label="Signed QR code text (optional)" value={f.signedQr} maxLength={5000} hint="The SignedQRCode value in the portal file. It prints as the QR on the invoice." onChange={(x) => setF({ ...f, signedQr: x.target.value.replace(/\s/g, "") })} />
        <Input label="Acknowledgement date" type="date" value={f.ackDate} onChange={(x) => setF({ ...f, ackDate: x.target.value })} />
      </div>
      <Err>{e}</Err>
    </Modal>
  );
}
