"use client";
import { useEffect, useMemo, useState } from "react";
import type { PartyListItem } from "@dhagabook/shared";
import { EWAY_MODES, GSP_NOTE, type EWayBillRow } from "@dhagabook/shared";
import { Btn, Card, Chip, Empty, Input, Kpi, PageHead, SearchBox, Sel, TabsBar, Tbl } from "../../components/ds";
import { parties } from "../../lib/api";
import { gst } from "../../lib/ext-api";
import { useSession } from "../session";
import { CheckAll, CheckRow, Err, ExportPrint, FSel, Modal, RowMenu, dm, errMsg, exportRows, monthOpts, rs, thisMonth, useLoad, useSelection } from "../_ext/ui";
import { todayIso } from "../../lib/dates";

type Tab = "active" | "ending" | "done" | "cancelled";
const TONE = { draft: "yellow", active: "green", done: "grey", cancelled: "red" } as const;
const stamp = (iso: string | null) => { if (!iso) return "Not made yet"; const d = new Date(iso); return `${dm(iso)}, ${String(d.getHours()).padStart(2, "0")}:${String(d.getMinutes()).padStart(2, "0")}`; };

export function EWayList({ startOpen = false }: { startOpen?: boolean }) {
  const s = useSession();
  const { data, error, reload } = useLoad(() => gst.eways(s.team.id), [s.team.id]);
  const [tab, setTab] = useState<Tab>("active"), [q, setQ] = useState(""), [month, setMonth] = useState(thisMonth()), [tr, setTr] = useState("");
  const { sel, toggle, all } = useSelection();
  const [open, setOpen] = useState(startOpen);
  const rows = data?.rows ?? [];
  const today = todayIso();
  const shown = useMemo(() => rows.filter((r) => {
    const t = tab === "active" ? r.status === "active" || r.status === "draft" : tab === "ending" ? r.status === "active" && !!r.validTill?.startsWith(today) : r.status === tab;
    return t && r.madeOn.startsWith(month) && (!tr || r.transporter === tr) && (!q || `${r.billNo} ${r.vehicleNo} ${r.invoice}`.toLowerCase().includes(q.toLowerCase()));
  }), [rows, tab, tr, q, today, month]);
  const trs = [...new Set(rows.map((r) => r.transporter).filter(Boolean))].sort();
  const [fail, setFail] = useState<string>();
  const cancel = async (r: EWayBillRow) => { try { await gst.cancelEway(s.team.id, r.id); await reload(); } catch (e) { setFail(errMsg(e)); } };
  return (
    <>
      <PageHead title="e-Way bill" sub="Move goods worth more than ₹50,000 with a valid bill">{s.can("sales", "create") && <Btn icon="truck" onClick={() => setOpen(true)}>Make e-way bill</Btn>}</PageHead>
      <p className="xt-note" role="note">{GSP_NOTE}</p>
      <Err>{error ?? fail}</Err>
      <div className="kpis">
        <Kpi tone="green" label="Active" value={data?.active ?? 0} note="on the road" />
        <Kpi tone="orange" label="End today" value={data?.endingToday ?? 0} note="extend or close" />
        <Kpi tone="blue" label="Made this month" value={data?.madeThisMonth ?? 0} />
      </div>
      <TabsBar items={[{ id: "active", label: "Active" }, { id: "ending", label: "Ending soon" }, { id: "done", label: "Done" }, { id: "cancelled", label: "Cancelled" }]} value={tab} onChange={(v) => setTab(v as Tab)} />
      <div className="xt-bar">
        <div className="l"><SearchBox value={q} onChange={setQ} placeholder="Search bill or vehicle" /><FSel label="Month" value={month} onChange={setMonth} options={monthOpts().map((m) => ({ v: m.v, label: m.v === thisMonth() ? "This month" : m.label }))} />
          <FSel label="Transporter" value={tr} onChange={setTr} options={[{ v: "", label: "All transporters" }, ...trs.map((p) => ({ v: p, label: p }))]} /></div>
        <ExportPrint onExport={() => exportRows("e-way-bills.csv", ["E-way bill", "Invoice", "Customer", "Vehicle", "Valid till", "Status"], shown.map((r) => [r.billNo, r.invoice, r.party, r.vehicleNo, r.validTill ?? "", r.status]))} />
      </div>
      {shown.length === 0 ? <Card><Empty>No e-way bills here.</Empty></Card> : (
        <Tbl cards min={820} head={[{ label: <CheckAll ids={shown.map((r) => r.id)} sel={sel} all={all} />, w: 44 }, { label: "E-way bill" }, { label: "Invoice" }, { label: "Customer" }, { label: "Vehicle" }, { label: "Valid till" }, { label: "Status" }, { label: <span className="sr">Actions</span>, w: 56 }]}>
          {shown.map((r) => (
            <tr key={r.id} className={sel.has(r.id) ? "sel" : undefined}>
              <td><CheckRow id={r.id} sel={sel} toggle={toggle} /></td><td className="b">{r.billNo || "Awaiting GSP"}</td><td>{r.invoice}</td><td>{r.party}</td><td>{r.vehicleNo || "-"}</td><td>{stamp(r.validTill)}</td>
              <td><Chip tone={TONE[r.status]}>{r.status === "draft" ? "Draft, not sent" : r.status === "active" && r.validTill?.startsWith(today) ? "Ends today" : r.status[0]!.toUpperCase() + r.status.slice(1)}</Chip></td>
              <td className="r">{s.can("sales", "edit") && r.status !== "cancelled" ? <RowMenu items={[{ label: "Cancel e-way bill", danger: true, onClick: () => void cancel(r) }]} /> : null}</td>
            </tr>
          ))}
        </Tbl>
      )}
      {open && <MakeBill onClose={() => setOpen(false)} onSaved={() => { setOpen(false); void reload(); }} />}
    </>
  );
}
/** Also used on the invoice page: with `pre`, the invoice is fixed and the trip details are filled in from it. */
export function MakeBill({ onClose, onSaved, pre }: { onClose: () => void; onSaved: () => void; pre?: { docId: string; number: string; party: string; total: number; transporterId?: string | null; fromPlace?: string; toPlace?: string } }) {
  const s = useSession();
  const inv = useLoad(() => (pre ? Promise.resolve([]) : gst.ewayInvoices(s.team.id)), [s.team.id, pre]);
  const [trs, setTrs] = useState<PartyListItem[]>([]);
  useEffect(() => { void parties.search(s.team.id, "", "transporter").then(setTrs).catch(() => undefined); }, [s.team.id]);
  const [f, setF] = useState({ docId: pre?.docId ?? "", mode: "road", transporterId: pre?.transporterId ?? "", vehicleNo: "", distanceKm: "", fromPlace: pre?.fromPlace ?? "", toPlace: pre?.toPlace ?? "" });
  const [err, setErr] = useState<string>(), [busy, setBusy] = useState(false);
  const cur = pre ? { total: pre.total } : inv.data?.find((i) => i.id === f.docId);
  const km = Number(f.distanceKm) || 0, valid = Math.max(1, Math.ceil(km / 200));
  const save = async () => {
    if (!f.docId) { setErr("Choose an invoice."); return; }
    setBusy(true); setErr(undefined);
    try { await gst.createEway(s.team.id, { docId: f.docId, mode: f.mode, transporterId: f.transporterId || null, vehicleNo: f.vehicleNo, distanceKm: km, fromPlace: f.fromPlace, toPlace: f.toPlace }); onSaved(); } catch (e) { setErr(errMsg(e)); } finally { setBusy(false); }
  };
  return (
    <Modal title="Make e-way bill" onClose={onClose} wide footer={<><Btn kind="secondary" onClick={onClose}>Cancel</Btn><Btn icon="truck" busy={busy} onClick={() => void save()}>Make e-way bill</Btn></>}>
      <div className="fgrid">
        {pre ? <Input label="Invoice" readOnly value={`${pre.number} · ${pre.party}`} /> : <Sel label="Invoice" value={f.docId} onChange={(e) => setF({ ...f, docId: e.target.value })}><option value="">Choose an invoice</option>{inv.data?.map((i) => <option key={i.id} value={i.id}>{i.number} · {i.party}</option>)}</Sel>}
        <Input label="Goods value" readOnly value={cur ? rs(cur.total) : ""} />
        <Sel label="Transport mode" value={f.mode} onChange={(e) => setF({ ...f, mode: e.target.value })}>{EWAY_MODES.map((m) => <option key={m} value={m}>{m[0]!.toUpperCase() + m.slice(1)}</option>)}</Sel>
        <Sel label="Transporter" value={f.transporterId} onChange={(e) => setF({ ...f, transporterId: e.target.value })}><option value="">Own vehicle</option>{trs.map((t) => <option key={t.id} value={t.id}>{t.name}</option>)}</Sel>
        <Input label="Vehicle number" value={f.vehicleNo} maxLength={20} placeholder="GJ 05 AB 4412" onChange={(e) => setF({ ...f, vehicleNo: e.target.value })} />
        <Input label="Distance" type="number" min={0} max={4000} value={f.distanceKm} placeholder="280" hint="in km" onChange={(e) => setF({ ...f, distanceKm: e.target.value })} />
        <Input label="From" value={f.fromPlace} maxLength={80} placeholder="Surat 395002" onChange={(e) => setF({ ...f, fromPlace: e.target.value })} />
        <Input label="To" value={f.toPlace} maxLength={80} placeholder="Mumbai 400003" onChange={(e) => setF({ ...f, toPlace: e.target.value })} />
      </div>
      <span className="sub">Valid for 1 day for every 200 km.{km > 0 ? ` This trip: ${valid} day${valid > 1 ? "s" : ""}.` : ""}</span>
      <p className="xt-note" role="note">{GSP_NOTE}</p>
      <Err>{err ?? inv.error}</Err>
    </Modal>
  );
}
