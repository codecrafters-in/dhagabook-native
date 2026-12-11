"use client";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useMemo, useState } from "react";
import type { Company, PartyListItem } from "@dhagabook/shared";
import { EWAY_MODES, EWAY_NOTE, type EWayBillRow } from "@dhagabook/shared";
import { Btn, Card, Chip, Empty, Input, Kpi, PageHead, SearchBox, Sel, TabsBar, Tbl } from "../../components/ds";
import { parties, settings } from "../../lib/api";
import { gst } from "../../lib/ext-api";
import { useSession } from "../session";
import { CheckAll, CheckRow, Err, ExportPrint, FSel, Modal, RowMenu, dm, downloadJson, errMsg, exportRows, monthOpts, rs, thisMonth, useLoad, useSelection } from "../_ext/ui";
import { todayIso } from "../../lib/dates";

type Tab = "active" | "ending" | "done" | "cancelled";
const TONE = { draft: "yellow", active: "green", done: "grey", cancelled: "red" } as const;
const stamp = (iso: string | null) => (iso ? `${dm(iso)} ${iso.slice(0, 4)}` : "Not made yet");
/** Downloads the portal's upload file for these bills: EWB-<invoice>.json, or one file with many bills. */
const downloadPartA = async (tid: string, rows: { id: string; invoice: string }[]) => downloadJson(rows.length === 1 ? `EWB-${rows[0]!.invoice}.json` : `EWB-bulk-${rows.length}.json`, await gst.ewayPartA(tid, rows.map((r) => r.id)));

export function EWayList({ startOpen = false }: { startOpen?: boolean }) {
  const s = useSession();
  const { data, error, reload } = useLoad(() => gst.eways(s.team.id), [s.team.id]);
  const [tab, setTab] = useState<Tab>("active"), [q, setQ] = useState(""), [month, setMonth] = useState(thisMonth()), [tr, setTr] = useState("");
  const { sel, toggle, all, clear } = useSelection(), router = useRouter(), [saving, setSaving] = useState<EWayBillRow | null>();
  const [open, setOpen] = useState(startOpen);
  const rows = data?.rows ?? [];
  const today = todayIso();
  const shown = useMemo(() => rows.filter((r) => {
    const t = tab === "active" ? r.status === "active" || r.status === "draft" : tab === "ending" ? r.status === "active" && !!r.validTill?.startsWith(today) : r.status === tab;
    return t && r.madeOn.startsWith(month) && (!tr || r.transporter === tr) && (!q || `${r.billNo} ${r.vehicleNo} ${r.invoice}`.toLowerCase().includes(q.toLowerCase()));
  }), [rows, tab, tr, q, today, month]);
  const trs = [...new Set(rows.map((r) => r.transporter).filter(Boolean))].sort();
  const [fail, setFail] = useState<string>();
  const run = async (f: () => Promise<unknown>) => { try { setFail(undefined); await f(); await reload(); } catch (e) { setFail(errMsg(e)); } };
  const picked = rows.filter((r) => sel.has(r.id) && r.status !== "cancelled");
  return (
    <>
      <PageHead title="e-Way bill" sub="Move goods worth more than ₹50,000 with a valid bill"><>{picked.length > 0 && <Btn kind="secondary" icon="download" onClick={() => void run(() => downloadPartA(s.team.id, picked))}>Download Part A ({picked.length})</Btn>}{s.can("sales", "create") && <Btn icon="truck" onClick={() => setOpen(true)}>Make e-way bill</Btn>}</></PageHead>
      <p className="xt-note" role="note">{EWAY_NOTE}</p>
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
              <td><CheckRow id={r.id} sel={sel} toggle={toggle} /></td><td className="b">{r.billNo || "Not made on portal yet"}</td><td>{r.invoice}</td><td>{r.party}</td><td>{r.vehicleNo || "-"}</td><td>{stamp(r.validTill)}</td>
              <td><Chip tone={TONE[r.status]}>{r.status === "draft" ? "Part A only" : r.status === "active" && r.validTill?.startsWith(today) ? "Ends today" : r.status[0]!.toUpperCase() + r.status.slice(1)}</Chip></td>
              <td className="r"><RowMenu items={[
                { label: "Download Part A", onClick: () => void run(() => downloadPartA(s.team.id, [r])) },
                { label: "Print challan", onClick: () => router.push(`/app/e-way-bill/${r.id}/print`) },
                ...(s.can("sales", "edit") && r.status !== "cancelled" && r.status !== "done" ? [{ label: "Save e-way bill number", onClick: () => setSaving(r) }] : []),
                ...(s.can("sales", "edit") && r.status === "active" ? [{ label: "Mark as done", onClick: () => void run(() => gst.doneEway(s.team.id, r.id)) }] : []),
                ...(s.can("sales", "edit") && r.status !== "cancelled" ? [{ label: "Cancel e-way bill", danger: true, onClick: () => void run(() => gst.cancelEway(s.team.id, r.id)) }] : []),
              ]} /></td>
            </tr>
          ))}
        </Tbl>
      )}
      {open && <MakeBill onClose={() => setOpen(false)} onSaved={() => { setOpen(false); clear(); void reload(); }} />}
      {saving && <SaveNumber row={saving} onClose={() => setSaving(null)} onSaved={() => { setSaving(null); void reload(); }} />}
    </>
  );
}
/** After the bill is made on the portal: keep its number, validity and vehicle. */
function SaveNumber({ row, onClose, onSaved }: { row: EWayBillRow; onClose: () => void; onSaved: () => void }) {
  const s = useSession(), router = useRouter();
  const [f, setF] = useState({ billNo: row.billNo, validTill: row.validTill?.slice(0, 10) ?? "", vehicleNo: row.vehicleNo });
  const [err, setErr] = useState<string>(), [busy, setBusy] = useState(false);
  const save = async (print = false) => {
    if (!/^\d{12}$/.test(f.billNo.trim())) { setErr("The e-way bill number has 12 digits."); return; }
    if (!f.validTill) { setErr("Enter the valid-till date from the portal."); return; }
    setBusy(true); setErr(undefined);
    try { await gst.saveEwayNumber(s.team.id, row.id, { ...f, billNo: f.billNo.trim() }); onSaved(); if (print) router.push(`/app/e-way-bill/${row.id}/print`); } catch (e) { setErr(errMsg(e)); } finally { setBusy(false); }
  };
  return (
    <Modal title="Save e-way bill number" onClose={onClose} footer={<><Btn kind="secondary" onClick={onClose}>Cancel</Btn><Btn kind="secondary" busy={busy} onClick={() => void save(true)}>Save and print</Btn><Btn busy={busy} onClick={() => void save()}>Save</Btn></>}>
      <p className="xt-note">Invoice {row.invoice} · {row.party}. Copy these from the e-way bill portal after you upload Part A.</p>
      <div className="fgrid">
        <Input label="E-way bill number" inputMode="numeric" maxLength={12} value={f.billNo} placeholder="12 digits" onChange={(e) => setF({ ...f, billNo: e.target.value.replace(/\D/g, "") })} />
        <Input label="Valid till" type="date" value={f.validTill} onChange={(e) => setF({ ...f, validTill: e.target.value })} />
        <Input label="Vehicle number" value={f.vehicleNo} maxLength={20} placeholder="Optional" onChange={(e) => setF({ ...f, vehicleNo: e.target.value })} />
      </div>
      <Err>{err}</Err>
    </Modal>
  );
}
type Pre = { docId: string; number: string; party: string; total: number; transporterId?: string | null };
/** Also used on the invoice page: with `pre`, the invoice is fixed. Part A comes from the invoice; only the trip details are typed here. */
export function MakeBill({ onClose, onSaved, pre }: { onClose: () => void; onSaved: () => void; pre?: Pre }) {
  const s = useSession(), router = useRouter();
  const inv = useLoad(() => gst.ewayInvoices(s.team.id), [s.team.id]);
  const [trs, setTrs] = useState<PartyListItem[]>([]), [co, setCo] = useState<Company | null>(null);
  useEffect(() => { void parties.search(s.team.id, "", "transporter").then(setTrs).catch(() => undefined); void settings.company(s.team.id).then(setCo).catch(() => undefined); }, [s.team.id]);
  const [f, setF] = useState({ docId: pre?.docId ?? "", mode: "road", transporterId: pre?.transporterId ?? "", vehicleNo: "", distanceKm: "" });
  const [err, setErr] = useState<string>(), [busy, setBusy] = useState(false), [made, setMade] = useState<{ id: string; invoice: string }>();
  const cur = inv.data?.find((i) => i.id === f.docId), total = cur?.total ?? pre?.total;
  const km = Number(f.distanceKm) || 0;
  const warn: { t: string; href?: string }[] = [];
  if (cur) {
    if (co && !co.gstin) warn.push({ t: "Your company GSTIN is missing.", href: "/app/settings/company" });
    if (co && !co.pincode) warn.push({ t: "Your company pincode is missing.", href: "/app/settings/company" });
    if (!cur.pincode) warn.push({ t: `${cur.party} has no pincode.`, href: `/app/parties/${cur.partyId}/edit` });
    if (cur.noHsn > 0) warn.push({ t: `${cur.noHsn} item${cur.noHsn > 1 ? "s have" : " has"} no HSN code.`, href: "/app/products" });
  }
  const save = async () => {
    if (!f.docId) { setErr("Choose an invoice."); return; }
    setBusy(true); setErr(undefined);
    try { const r = await gst.createEway(s.team.id, { docId: f.docId, mode: f.mode, transporterId: f.transporterId || null, vehicleNo: f.vehicleNo, distanceKm: km }); setMade({ id: r.id, invoice: cur?.number ?? pre?.number ?? "" }); } catch (e) { setErr(errMsg(e)); } finally { setBusy(false); }
  };
  if (made) return (
    <Modal title="Part A is ready" onClose={onSaved} footer={<><Btn kind="secondary" icon="print" onClick={() => router.push(`/app/e-way-bill/${made.id}/print`)}>Print challan</Btn><Btn kind="secondary" icon="download" onClick={() => void downloadPartA(s.team.id, [made]).catch((e) => setErr(errMsg(e)))}>Download Part A</Btn><Btn onClick={onSaved}>Done</Btn></>}>
      <p>Upload the file on the e-way bill portal (Bulk generation), then come back and use Save e-way bill number on the row.</p>
      <Err>{err}</Err>
    </Modal>
  );
  return (
    <Modal title="Make e-way bill" onClose={onClose} wide footer={<><Btn kind="secondary" onClick={onClose}>Cancel</Btn><Btn icon="truck" busy={busy} onClick={() => void save()}>Make e-way bill</Btn></>}>
      <div className="fgrid">
        {pre ? <Input label="Invoice" readOnly value={`${pre.number} · ${pre.party}`} /> : <Sel label="Invoice" value={f.docId} onChange={(e) => setF({ ...f, docId: e.target.value })}><option value="">Choose an invoice</option>{inv.data?.map((i) => <option key={i.id} value={i.id}>{i.number} · {i.party}</option>)}</Sel>}
        <Input label="Goods value" readOnly value={total != null ? rs(total) : ""} />
        <Sel label="Transport mode" value={f.mode} onChange={(e) => setF({ ...f, mode: e.target.value })}>{EWAY_MODES.map((m) => <option key={m} value={m}>{m[0]!.toUpperCase() + m.slice(1)}</option>)}</Sel>
        <Sel label="Transporter" value={f.transporterId} onChange={(e) => setF({ ...f, transporterId: e.target.value })}><option value="">Own vehicle</option>{trs.map((t) => <option key={t.id} value={t.id}>{t.name}</option>)}</Sel>
        <Input label="Vehicle number" value={f.vehicleNo} maxLength={20} placeholder="Optional, GJ 05 AB 4412" onChange={(e) => setF({ ...f, vehicleNo: e.target.value })} />
        <Input label="Distance" type="number" min={0} max={4000} value={f.distanceKm} placeholder="0" hint="in km, 0 lets the portal work it out from the pincodes" onChange={(e) => setF({ ...f, distanceKm: e.target.value })} />
      </div>
      <span className="sub">Part A (from, to, items, tax) is taken from the invoice and your company details. Vehicle is only needed for Part B.</span>
      {total != null && <p className="xt-note" role="note">{total >= 50000 ? "This invoice is ₹50,000 or more, so goods need an e-way bill." : "This invoice is below ₹50,000, so an e-way bill is usually not required."}</p>}
      {warn.length > 0 && <ul className="err" role="alert">{warn.map((w) => <li key={w.t}>{w.t} {w.href && <Link href={w.href}>Fix it</Link>}</li>)}</ul>}
      <p className="xt-note" role="note">{EWAY_NOTE}</p>
      <Err>{err ?? inv.error}</Err>
    </Modal>
  );
}
