"use client";
import { useMemo, useState } from "react";
import { GSP_NOTE, type EInvoiceRow } from "@dhagabook/shared";
import { Btn, Card, Chip, Empty, Kpi, PageHead, SearchBox, TabsBar, Tbl } from "../../components/ds";
import { gst } from "../../lib/ext-api";
import { useSession } from "../session";
import { CheckAll, CheckRow, Err, ExportPrint, FSel, Modal, RowMenu, dm, errMsg, exportRows, monthOpts, rs, thisMonth, useLoad, useSelection } from "../_ext/ui";

type Tab = "pending" | "done" | "cancelled";
const TONE = { pending: "yellow", queued: "blue", done: "green", failed: "red", cancelled: "grey" } as const;
const LABEL = { pending: "Ready", queued: "Queued, not sent", done: "Done", failed: "Failed", cancelled: "Cancelled" } as const;
const mask = (g: string) => (g ? `${g.slice(0, 2)} •••••••••• ${g.slice(-3)}` : "No GSTIN");

export function EInvoiceList({ startOpen = false }: { startOpen?: boolean }) {
  const s = useSession();
  const [month, setMonth] = useState(thisMonth()), [tab, setTab] = useState<Tab>("pending"), [q, setQ] = useState(""), [cust, setCust] = useState("");
  const { data, error, reload } = useLoad(() => gst.einvoices(s.team.id, month), [s.team.id, month]);
  const { sel, toggle, all, clear } = useSelection();
  const [open, setOpen] = useState(startOpen), [ids, setIds] = useState<string[]>([]), [saved, setSaved] = useState(false), [fail, setFail] = useState<string>(), [busy, setBusy] = useState(false);
  const canCreate = s.can("sales", "create");
  const rows = data?.rows ?? [];
  const shown = useMemo(() => rows.filter((r) => (tab === "pending" ? r.status === "pending" || r.status === "queued" || r.status === "failed" : r.status === tab) && (!cust || r.party === cust) && (!q || `${r.number} ${r.party}`.toLowerCase().includes(q.toLowerCase()))), [rows, tab, cust, q]);
  const parties = [...new Set(rows.map((r) => r.party))].sort();
  const pick = (list: string[]) => { setIds(list); setSaved(false); setFail(undefined); setOpen(true); };
  const chosen = rows.filter((r) => ids.includes(r.docId));
  const selected = [...sel];
  const save = async () => { setBusy(true); setFail(undefined); try { await gst.requestEinvoices(s.team.id, ids); setSaved(true); clear(); await reload(); } catch (e) { setFail(errMsg(e)); } finally { setBusy(false); } };
  const row = (r: EInvoiceRow) => (
    <tr key={r.docId} className={sel.has(r.docId) ? "sel" : undefined}>
      <td><CheckRow id={r.docId} sel={sel} toggle={toggle} /></td><td className="b">{r.number}</td><td>{dm(r.date)}</td><td>{r.party}</td><td>{mask(r.gstin)}</td><td className="r">{rs(r.total)}</td>
      <td><Chip tone={TONE[r.status]}>{LABEL[r.status]}</Chip></td>
      <td className="r">{canCreate && r.status === "pending" ? <RowMenu items={[{ label: "Create e-invoice", onClick: () => pick([r.docId]) }]} /> : null}</td>
    </tr>
  );
  return (
    <>
      <PageHead title="e-Invoice" sub="Create the IRN and QR code for tax invoices">
        {canCreate && <Btn icon="receipt" disabled={selected.length === 0} onClick={() => pick(selected)}>Create for {selected.length} selected</Btn>}
      </PageHead>
      <p className="xt-note" role="note">{GSP_NOTE}</p>
      <Err>{error}</Err>
      <div className="kpis">
        <Kpi tone="yellow" label="Pending" value={data?.pending ?? 0} note="Create IRN now" testId="einv-pending" />
        <Kpi tone="green" label="Done this month" value={data?.doneThisMonth ?? 0} note="with QR code" />
        <Kpi tone="blue" label="Failed" value={data?.failed ?? 0} note={data?.failed ? "Check and try again" : "Nothing to fix"} />
      </div>
      <TabsBar items={[{ id: "pending", label: "Pending" }, { id: "done", label: "Done" }, { id: "cancelled", label: "Cancelled" }]} value={tab} onChange={(v) => setTab(v as Tab)} />
      <div className="xt-bar">
        <div className="l"><SearchBox value={q} onChange={setQ} placeholder="Search invoice" /><FSel label="Month" value={month} onChange={setMonth} options={monthOpts().map((m) => ({ v: m.v, label: m.v === thisMonth() ? "This month" : m.label }))} />
          <FSel label="Customer" value={cust} onChange={setCust} options={[{ v: "", label: "All customers" }, ...parties.map((p) => ({ v: p, label: p }))]} /></div>
        <ExportPrint onExport={() => exportRows(`e-invoices-${month}.csv`, ["Invoice", "Date", "Customer", "GSTIN", "Amount", "Status"], shown.map((r) => [r.number, r.date, r.party, r.gstin, r.total, LABEL[r.status]]))} />
      </div>
      {shown.length === 0 ? <Card><Empty>No invoices here. Only confirmed GST invoices of customers with a GSTIN need an e-invoice.</Empty></Card> : (
        <Tbl cards min={760} head={[{ label: <CheckAll ids={shown.map((r) => r.docId)} sel={sel} all={all} />, w: 44 }, { label: "Invoice" }, { label: "Date" }, { label: "Customer" }, { label: "GSTIN" }, { label: "Amount", right: true }, { label: "Status" }, { label: <span className="sr">Actions</span>, w: 56 }]}>{shown.map(row)}</Tbl>
      )}
      {open && (
        <Modal title={`Create e-invoice for ${ids.length} invoice${ids.length === 1 ? "" : "s"}`} onClose={() => setOpen(false)}
          footer={<><Btn kind="secondary" onClick={() => setOpen(false)}>Close</Btn>{!saved && <Btn icon="receipt" busy={busy} disabled={ids.length === 0} onClick={() => void save()}>Save request</Btn>}</>}>
          <span className="sub">{saved ? "Saved. These invoices stay queued until a GSP provider is connected." : GSP_NOTE}</span>
          <Err>{fail}</Err>
          <div className="stack" style={{ gap: 8 }}>
            {chosen.map((r) => <div key={r.docId} className="xt-item"><span><strong>{r.number}</strong> · {r.party}</span><Chip tone={saved ? "blue" : "yellow"}>{saved ? "Queued, not sent" : "Ready"}</Chip></div>)}
            {chosen.length === 0 && <Empty>Pick invoices from the list first.</Empty>}
          </div>
        </Modal>
      )}
    </>
  );
}
