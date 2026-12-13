"use client";
import Link from "next/link";
import { useParams, useRouter } from "next/navigation";
import { useCallback, useEffect, useRef, useState } from "react";
import type { EWayAddr, EWayBillDetail, EWayParty, PartyListItem } from "@dhagabook/shared";
import { EWAY_CANCEL_REASONS, EWAY_DOC_LABEL, EWAY_DOC_TYPES, EWAY_EXTEND_REASONS, EWAY_MODES, EWAY_NOTE, EWAY_PARTB_REASONS, EWAY_STAGES, EWAY_SUB_TYPES, GST_STATES, GSTIN_MESSAGES, ewayMaxDays, gstinProblem, vehicleNoProblem } from "@dhagabook/shared";
import { Btn, Card, Input, LinkBtn, PageHead, Sel, SkelBlock } from "../../../components/ds";
import { parties, settings } from "../../../lib/api";
import { gst } from "../../../lib/ext-api";
import { todayIso } from "../../../lib/dates";
import { ConfirmDelete, Err, Modal, downloadJson, errMsg } from "../../_ext/ui";
import { useSession } from "../../session";
import { day } from "../eway-paper";

const MODE_LABEL = { road: "By road", rail: "Rail", air: "Air", ship: "Ship or ship cum road/rail" } as const;
const STAGES = ["Pending", "Generated", "Cancelled"] as const;
const line = (...p: string[]) => p.filter(Boolean).join(", ");

/** One e-way bill, Odoo's way: status bar, action buttons, the blocking checks, then Document, Address, Transporter and Part B sections. */
export default function EwayForm() {
  const { id } = useParams<{ id: string }>(), s = useSession(), router = useRouter(), tid = s.team.id;
  const [d, setD] = useState<EWayBillDetail | null>(null), [err, setErr] = useState<string>(), [note, setNote] = useState<string>(), [trs, setTrs] = useState<PartyListItem[]>([]);
  const [dlg, setDlg] = useState<"gen" | "cancel" | "reset" | "delete" | "partb" | "extend" | null>(null), [busy, setBusy] = useState(false), [dirty, setDirty] = useState(false), [gstinDraft, setGstinDraft] = useState<string | null>(null);
  const load = useCallback(() => gst.ewayOne(tid, id).then(setD, (e) => setErr(errMsg(e))), [tid, id]);
  useEffect(() => { void load(); void parties.search(tid, "", "transporter").then(setTrs).catch(() => undefined); }, [load, tid]);
  const edit = d?.status === "draft" && s.can("sales", "edit");
  // Nothing is saved while typing: changes wait for the Save button (and a leave-page warning), then the checks and JSON are refreshed from the saved bill.
  const pend = useRef<Record<string, unknown>>({}), full = useRef(false);
  const save = useCallback(async () => {
    const b = pend.current; if (!Object.keys(b).length) return;
    if (typeof b.vehicleNo === "string") { const p = vehicleNoProblem(b.vehicleNo); if (p) { setErr(p); return; } }
    setBusy(true);
    try { await gst.editEway(tid, id, b); pend.current = {}; setDirty(false); setErr(undefined); const r = await gst.ewayOne(tid, id); setD((p) => p && (full.current ? r : { ...p, issues: r.issues, partA: r.partA })); full.current = false; setNote("Saved."); }
    catch (e) { setErr(errMsg(e)); } finally { setBusy(false); }
  }, [tid, id]);
  useEffect(() => {
    if (!dirty) return;
    const h = (e: BeforeUnloadEvent) => { e.preventDefault(); };
    window.addEventListener("beforeunload", h); return () => window.removeEventListener("beforeunload", h);
  }, [dirty]);
  const set = (patch: Record<string, unknown>, local: Partial<EWayBillDetail> = patch as Partial<EWayBillDetail>, reload = false) => {
    setD((p) => p && { ...p, ...local }); Object.assign(pend.current, patch); full.current ||= reload; setDirty(true); setNote(undefined);
  };
  const saveGstin = async () => {
    if (!d?.transporterId || gstinDraft === null) return;
    const p = gstinDraft.trim() && gstinProblem(gstinDraft.trim()); if (p) { setErr(GSTIN_MESSAGES[p]); return; }
    setBusy(true); setErr(undefined);
    try { await parties.update(tid, d.transporterId, { gstin: gstinDraft.trim() }); const r = await gst.ewayOne(tid, id); setD((x) => x && { ...x, issues: r.issues, partA: r.partA, transporterGstin: r.transporterGstin }); setGstinDraft(null); setNote("Transporter GSTIN saved."); } catch (e) { setErr(errMsg(e)); } finally { setBusy(false); }
  };
  if (!d) return err ? <Err>{err}</Err> : <SkelBlock />;
  const stage = EWAY_STAGES[d.status], ro = !edit, road = d.mode === "road" || d.mode === "ship", blocked = d.issues.length > 0;
  const run = async (f: () => Promise<unknown>, after?: () => void) => { setBusy(true); setErr(undefined); try { await f(); await load(); after?.(); } catch (e) { setErr(errMsg(e)); } finally { setBusy(false); } };
  const docLabel = EWAY_DOC_LABEL[d.mode];
  const setShip = (k: "shipFrom" | "shipTo", bill: EWayParty, p: Partial<EWayAddr> | "same") => {
    const cur = k === "shipFrom" ? d.shipFrom : d.shipTo, flag = k === "shipFrom" ? "shipFromSet" : "shipToSet";
    if (p === "same") { set({ [k]: null }, { [k]: { address: bill.address, place: bill.place, pincode: bill.pincode, state: bill.state }, [flag]: false }, true); return; }
    const next = { ...cur, ...p }; set({ [k]: next }, { [k]: next, [flag]: true });
  };
  return (
    <>
      <PageHead title={d.billNo ? `e-Way bill ${d.billNo}` : "e-Way bill (pending)"} sub={`Invoice ${d.invoice} · ${d.party}`} crumbs={[{ href: "/app/e-way-bill", label: "e-Way bills" }]} />
      <div className="ewb-bar">
        <ol className="ewb-steps" aria-label="Status">{STAGES.map((x) => <li key={x} className={x === stage ? "on" : ""} aria-current={x === stage ? "step" : undefined}>{x}</li>)}</ol>
        <div className="ewb-acts">
          {d.status === "draft" && s.can("sales", "edit") && dirty && <Btn icon="check" busy={busy} onClick={() => void save()}>Save changes</Btn>}
          {d.status === "draft" && s.can("sales", "edit") && <Btn kind={dirty ? "secondary" : "primary"} icon="check" disabled={blocked || busy || dirty} title={dirty ? "Save your changes first" : undefined} onClick={() => setDlg("gen")}>Mark as generated</Btn>}
          {d.status === "draft" && <Btn kind="secondary" icon="download" disabled={blocked || busy || dirty} onClick={() => void run(async () => downloadJson(`EWB-${d.invoice}.json`, await gst.ewayPartA(tid, [id])))}>Download content JSON</Btn>}
          {(d.status === "active" || d.status === "done") && s.can("sales", "edit") && <Btn kind="secondary" onClick={() => setDlg("partb")}>Update vehicle (Part B)</Btn>}
          {(d.status === "active" || d.status === "done") && s.can("sales", "edit") && <Btn kind="secondary" onClick={() => setDlg("extend")}>Extend validity</Btn>}
          {(d.status === "active" || d.status === "done") && s.can("sales", "edit") && <Btn kind="secondary" onClick={() => setDlg("cancel")}>Cancel e-way bill</Btn>}
          {d.status === "cancelled" && s.can("sales", "edit") && <Btn kind="secondary" onClick={() => setDlg("reset")}>Reset to pending</Btn>}
          {(d.status === "active" || d.status === "done") && <LinkBtn kind="secondary" icon="print" href={`/app/e-way-bill/${id}/print?kind=ewb`}>Print</LinkBtn>}
          <LinkBtn kind="ghost" icon="print" href={`/app/e-way-bill/${id}/print`}>Print challan</LinkBtn>
          {d.status === "draft" && s.can("sales", "delete") && <Btn kind="danger" onClick={() => setDlg("delete")}>Delete</Btn>}
        </div>
      </div>
      <Err>{err}</Err>
      {note && <p className="xt-note" role="status">{note}</p>}
      {dirty && <p className="xt-note" role="status">You have changes that are not saved yet. Press Save changes.</p>}
      {d.status === "draft" && <p className="xt-note" role="note">{EWAY_NOTE}</p>}
      {d.status === "draft" && blocked && (
        <div className="ewb-issues" role="alert"><strong>Fix these before you download or generate the e-way bill</strong>
          <ul>{d.issues.map((i) => <li key={i.t}>{i.t}{i.href && (/pincode/.test(i.t) ? <PinFix tid={s.team.id} href={i.href} onSaved={() => void load()} /> : <> <Link href={i.href}>Fix it</Link></>)}</li>)}</ul></div>
      )}
      <Card title="Document details">
        <div className="fgrid">
          <Sel label="Document type" value={d.docType} disabled={ro} onChange={(e) => set({ docType: e.target.value })}>{Object.entries(EWAY_DOC_TYPES).map(([k, v]) => <option key={k} value={k}>{v} ({k})</option>)}</Sel>
          <Sel label="Sub type" value={String(d.subType)} disabled={ro} onChange={(e) => set({ subType: Number(e.target.value) }, { subType: Number(e.target.value) as 1 }, true)}>{Object.entries(EWAY_SUB_TYPES).map(([k, v]) => <option key={k} value={k}>{v} ({k})</option>)}</Sel>
          <Input label="Invoice no" readOnly value={d.invoice} />
          <Input label="Invoice date" readOnly value={day(d.invoiceDate)} />
          <Input label="e-Way bill no" readOnly value={d.billNo || "Not generated yet"} />
          {d.ewayDate && <Input label="e-Way bill date" readOnly value={day(d.ewayDate)} />}
          {d.validTill && <Input label="Valid upto" readOnly value={day(d.validTill)} />}
        </div>
      </Card>
      <Card title="Address details" className="ewb-addr">
        <div className="fgrid">
          <Party title="Bill from" p={d.billFrom} href="/app/settings/company" />
          <Party title="Bill to" p={d.billTo} href={`/app/parties/${d.partyId}/edit`} />
          <Ship title="Ship from (dispatch)" bill="bill from" set={d.shipFromSet} a={d.shipFrom} ro={ro} onSame={() => setShip("shipFrom", d.billFrom, "same")} onChange={(p) => setShip("shipFrom", d.billFrom, p)} />
          <Ship title="Ship to" bill="bill to" set={d.shipToSet} a={d.shipTo} ro={ro} onSame={() => setShip("shipTo", d.billTo, "same")} onChange={(p) => setShip("shipTo", d.billTo, p)} />
        </div>
      </Card>
      <Card title="Transporter details">
        <div className="fgrid">
          <Sel label="Transporter" value={d.transporterId ?? ""} disabled={ro} onChange={(e) => set({ transporterId: e.target.value || null }, {}, true)}>
            <option value="">None</option>{d.transporterId && !trs.some((t) => t.id === d.transporterId) && <option value={d.transporterId}>{d.transporter}</option>}{trs.map((t) => <option key={t.id} value={t.id}>{t.name}</option>)}</Sel>
          <div>
            <Input label="Transporter GSTIN" value={gstinDraft ?? d.transporterGstin} readOnly={!d.transporterId || !s.can("parties", "edit")} maxLength={15} placeholder={d.transporterId ? "Leave blank if unregistered" : "Choose a transporter first"} hint="Saved on the transporter, so it is filled in next time. Not needed when a vehicle number is entered." onChange={(e) => setGstinDraft(e.target.value.toUpperCase())} />
            {gstinDraft !== null && gstinDraft !== d.transporterGstin && d.transporterId && <p style={{ margin: "6px 0 0" }}><Btn kind="secondary" busy={busy} onClick={() => void saveGstin()}>Save GSTIN</Btn></p>}
          </div>
        </div>
      </Card>
      <Card title="Transportation details (Part B)">
        <div className="fgrid">
          <Sel label="Transportation mode" value={d.mode} disabled={ro} onChange={(e) => set({ mode: e.target.value, ...(e.target.value === "ship" ? { vehicleType: "O" } : {}) })}>{EWAY_MODES.map((m) => <option key={m} value={m}>{MODE_LABEL[m]}</option>)}</Sel>
          <Input label="Distance (km)" type="number" min={0} max={4000} value={d.distanceKm || ""} placeholder="0" readOnly={ro} hint="0 lets the portal work it out from the pincodes" onChange={(e) => set({ distanceKm: Math.max(0, Math.min(4000, Math.floor(Number(e.target.value) || 0))) })} />
          {road && <Sel label="Vehicle type" value={d.vehicleType} disabled={ro} onChange={(e) => set({ vehicleType: e.target.value })}><option value="R">Regular</option><option value="O">Over dimensional cargo</option></Sel>}
          {road && <Input label="Vehicle number" value={d.vehicleNo} maxLength={20} readOnly={ro} placeholder="GJ05AB1234" error={vehicleNoProblem(d.vehicleNo) ?? undefined} onChange={(e) => set({ vehicleNo: e.target.value.toUpperCase() })} />}
          <Input label={docLabel[0]!.toUpperCase() + docLabel.slice(1)} value={d.transDocNo} maxLength={30} readOnly={ro} onChange={(e) => set({ transDocNo: e.target.value })} />
          <Input label={`${docLabel[0]!.toUpperCase() + docLabel.slice(1)} date`} type="date" value={d.transDocDate ?? ""} readOnly={ro} onChange={(e) => set({ transDocDate: e.target.value || null })} />
        </div>
      </Card>
      {d.history.length > 0 && (
        <Card title="Changes after generating">
          <ul className="xt-hist" style={{ margin: 0, paddingInlineStart: 18 }}>
            {d.history.map((h) => (
              <li key={h.id}>{day(h.at)} · {h.kind === "part_b"
                ? <>Vehicle changed to <strong>{h.vehicleNo}</strong> ({EWAY_PARTB_REASONS[h.reason as 1] ?? "Others"}{h.remarks ? `, ${h.remarks}` : ""})</>
                : <>Validity extended to <strong>{day(h.validTill)}</strong> from {h.fromPlace || "-"}, {h.distanceKm} km to go ({EWAY_EXTEND_REASONS[h.reason as 1] ?? "Others"}{h.remarks ? `, ${h.remarks}` : ""})</>}</li>
            ))}
          </ul>
        </Card>
      )}
      {d.status === "cancelled" && (
        <Card title="Cancel details"><div className="fgrid"><Input label="Cancel reason" readOnly value={EWAY_CANCEL_REASONS[d.cancelReason as 1] ?? ""} /><Input label="Cancel remarks" readOnly value={d.cancelRemarks} /></div></Card>
      )}
      {dlg === "gen" && <Generate d={d} onClose={() => setDlg(null)} onSave={(b) => run(() => gst.saveEwayNumber(tid, id, b), () => { setDlg(null); setNote("Marked as generated. Keep the e-way bill with the goods: print it or save the PDF."); })} />}
      {dlg === "partb" && <PartB d={d} onClose={() => setDlg(null)} onSave={(b) => run(() => gst.ewayPartB(tid, id, b), () => { setDlg(null); setNote("Vehicle updated here. Make the same Part B update on the e-way bill portal."); })} />}
      {dlg === "extend" && <Extend d={d} onClose={() => setDlg(null)} onSave={(b) => run(() => gst.ewayExtend(tid, id, b), () => { setDlg(null); setNote("Validity extended here. Extend it on the e-way bill portal too, which allows this only from 8 hours before to 8 hours after expiry."); })} />}
      {dlg === "cancel" && <Cancel onClose={() => setDlg(null)} onSave={(b) => run(() => gst.cancelEway(tid, id, b), () => { setDlg(null); setNote("Marked as cancelled here. Also cancel it on the e-way bill portal, within 24 hours of generating it."); })} />}
      {dlg === "reset" && (
        <Modal title="Reset to pending" onClose={() => setDlg(null)} footer={<><Btn kind="secondary" onClick={() => setDlg(null)}>Keep cancelled</Btn><Btn busy={busy} onClick={() => void run(() => gst.resetEway(tid, id), () => { setDlg(null); setNote(undefined); })}>Reset to pending</Btn></>}>
          <p>The e-way bill number, dates and cancel details are cleared, so you can make a new bill on the portal for this invoice.</p>
        </Modal>
      )}
      {dlg === "delete" && <ConfirmDelete title="Delete e-way bill" text="This pending e-way bill is removed. You can make a new one from the invoice." onClose={() => setDlg(null)} onConfirm={async () => { await gst.deleteEway(tid, id); router.push("/app/e-way-bill"); }} />}
    </>
  );
}

/** A missing pincode fixed in place: saved on the party or the company record, then the e-way bill is re-checked. */
function PinFix({ tid, href, onSaved }: { tid: string; href: string; onSaved: () => void }) {
  const [v, setV] = useState(""), [busy, setBusy] = useState(false), [err, setErr] = useState<string>();
  const pid = /^\/app\/parties\/([0-9a-f-]{36})\/edit$/.exec(href)?.[1];
  const save = async () => {
    if (!/^\d{6}$/.test(v)) { setErr("Enter the 6-digit pincode"); return; }
    setBusy(true); setErr(undefined);
    try {
      if (pid) await parties.update(tid, pid, { pincode: v });
      else { const c = await settings.company(tid); await settings.saveCompany(tid, { ...c, pincode: v }); }
      setV(""); onSaved();
    } catch (e) { setErr(errMsg(e)); } finally { setBusy(false); }
  };
  return (
    <span className="ewb-pin" style={{ display: "inline-flex", gap: 6, alignItems: "center", marginLeft: 8 }}>
      <input aria-label="Pincode" inputMode="numeric" maxLength={6} placeholder="Pincode" value={v} onChange={(e) => setV(e.target.value.replace(/\D/g, ""))} style={{ width: 90 }} />
      <Btn kind="secondary" busy={busy} disabled={v.length !== 6} onClick={() => void save()}>Save pincode</Btn>
      {err && <span role="alert">{err}</span>}
    </span>
  );
}

function Party({ title, p, href }: { title: string; p: EWayParty; href: string }) {
  return (
    <div className="ewb-p"><span className="k">{title}</span><strong>{p.name || "-"}</strong><span>GSTIN: {p.gstin || "URP (unregistered)"}</span>
      <span>{line(p.address, p.place, p.pincode) || "No address"}</span><span>{p.state ? `${GST_STATES[p.state] ?? p.state} (${p.state})` : "State not set"}</span><Link href={href} aria-label={`Edit ${title.toLowerCase()}`}>Edit</Link></div>
  );
}
/** Ship from / ship to default to the bill address; untick "Same as" to dispatch from or deliver to another place. */
function Ship({ title, bill, set, a, ro, onSame, onChange }: { title: string; bill: string; set: boolean; a: EWayAddr; ro: boolean; onSame: () => void; onChange: (p: Partial<EWayAddr>) => void }) {
  return (
    <div className="ewb-p"><span className="k">{title}</span>
      <label className="ewb-same"><input type="checkbox" className="xt-cb" checked={!set} disabled={ro} onChange={(e) => (e.target.checked ? onSame() : onChange({}))} /> Same as {bill}</label>
      {set ? (
        <div className="fgrid">
          <Input label={`${title} address`} value={a.address} readOnly={ro} onChange={(e) => onChange({ address: e.target.value })} />
          <Input label={`${title} place`} value={a.place} readOnly={ro} onChange={(e) => onChange({ place: e.target.value })} />
          <Input label={`${title} pincode`} inputMode="numeric" maxLength={6} value={a.pincode} readOnly={ro} onChange={(e) => onChange({ pincode: e.target.value.replace(/\D/g, "") })} />
          <Sel label={`${title} state`} value={a.state} disabled={ro} onChange={(e) => onChange({ state: e.target.value })}><option value="">Choose state</option>{Object.entries(GST_STATES).map(([c, n]) => <option key={c} value={c}>{n} ({c})</option>)}</Sel>
        </div>
      ) : <span>{line(a.address, a.place, a.pincode)}{a.state ? ` · ${GST_STATES[a.state] ?? a.state}` : ""}</span>}
    </div>
  );
}

/** "Generate" without the portal: the user made the bill there and types what it gave. */
function Generate({ d, onClose, onSave }: { d: EWayBillDetail; onClose: () => void; onSave: (b: { billNo: string; ewayDate: string; validTill: string }) => Promise<void> }) {
  const [f, setF] = useState({ billNo: "", ewayDate: todayIso(), validTill: "" }), [e, setE] = useState<string>();
  const go = () => {
    if (!/^\d{12}$/.test(f.billNo.trim())) return setE("The e-way bill number has 12 digits.");
    if (!f.ewayDate) return setE("Enter the e-way bill date from the portal.");
    if (!f.validTill) return setE("Enter the valid-upto date from the portal.");
    if (f.validTill < f.ewayDate) return setE("Valid upto cannot be before the e-way bill date.");
    if (f.ewayDate > todayIso()) return setE("The e-way bill date cannot be in the future.");
    const days = ewayMaxDays(d.distanceKm, d.vehicleType), last = addDays(f.ewayDate, days);
    if (f.validTill > last) return setE(`Valid upto is too far: ${d.distanceKm ? `${d.distanceKm} km` : "this bill"} allows ${days} day${days === 1 ? "" : "s"}, up to ${day(last)}. Check the date on the portal.`);
    setE(undefined); void onSave({ ...f, billNo: f.billNo.trim() });
  };
  return (
    <Modal title="Record the portal number" onClose={onClose} footer={<><Btn kind="secondary" onClick={onClose}>Cancel</Btn><Btn onClick={go}>Save portal number</Btn></>}>
      <p className="xt-note">Invoice {d.invoice} · {d.party}. This app does not connect to the portal. Type in exactly what the e-way bill portal gave you after you uploaded the content JSON; the number is not checked.</p>
      <div className="fgrid">
        <Input label="E-way bill number" inputMode="numeric" maxLength={12} value={f.billNo} placeholder="12 digits" onChange={(x) => setF({ ...f, billNo: x.target.value.replace(/\D/g, "") })} />
        <Input label="E-way bill date" type="date" value={f.ewayDate} onChange={(x) => setF({ ...f, ewayDate: x.target.value })} />
        <Input label="Valid upto" type="date" value={f.validTill} onChange={(x) => setF({ ...f, validTill: x.target.value })} />
      </div>
      <Err>{e}</Err>
    </Modal>
  );
}
function Cancel({ onClose, onSave }: { onClose: () => void; onSave: (b: { reason: number; remarks: string }) => Promise<void> }) {
  const [reason, setReason] = useState("2"), [remarks, setRemarks] = useState("");
  return (
    <Modal title="Cancel e-way bill" onClose={onClose} footer={<><Btn kind="secondary" onClick={onClose}>Keep it</Btn><Btn kind="danger" onClick={() => void onSave({ reason: Number(reason), remarks })}>Cancel e-way bill</Btn></>}>
      <div className="fgrid">
        <Sel label="Cancel reason" value={reason} onChange={(e) => setReason(e.target.value)}>{Object.entries(EWAY_CANCEL_REASONS).map(([k, v]) => <option key={k} value={k}>{v}</option>)}</Sel>
        <Input label="Cancel remarks" value={remarks} maxLength={100} onChange={(e) => setRemarks(e.target.value)} />
      </div>
      <p className="xt-note" role="note">This only records the cancellation here. Cancel the bill on the e-way bill portal too, within 24 hours of generating it.</p>
    </Modal>
  );
}

const addDays = (iso: string, n: number) => new Date(Date.parse(iso) + n * 86_400_000).toISOString().slice(0, 10);

/** Part B after generating: the truck changed. Recorded here with a dated history entry; the user does the same on the portal. */
function PartB({ d, onClose, onSave }: { d: EWayBillDetail; onClose: () => void; onSave: (b: { vehicleNo: string; reason: number; remarks: string }) => Promise<void> }) {
  const [f, setF] = useState({ vehicleNo: "", reason: "1", remarks: "" }), [e, setE] = useState<string>();
  const go = () => { const p = vehicleNoProblem(f.vehicleNo) ?? (f.vehicleNo.trim() ? null : "Enter the new vehicle number like GJ05AB1234."); if (p) return setE(p); setE(undefined); void onSave({ vehicleNo: f.vehicleNo, reason: Number(f.reason), remarks: f.remarks }); };
  return (
    <Modal title="Update vehicle (Part B)" onClose={onClose} footer={<><Btn kind="secondary" onClick={onClose}>Cancel</Btn><Btn onClick={go}>Save vehicle</Btn></>}>
      <p className="xt-note">Now: {d.vehicleNo || "no vehicle number"}. Change it on the e-way bill portal as well, then record it here.</p>
      <div className="fgrid">
        <Input label="New vehicle number" value={f.vehicleNo} maxLength={20} placeholder="GJ05AB1234" onChange={(x) => setF({ ...f, vehicleNo: x.target.value.toUpperCase() })} />
        <Sel label="Reason" value={f.reason} onChange={(x) => setF({ ...f, reason: x.target.value })}>{Object.entries(EWAY_PARTB_REASONS).map(([k, v]) => <option key={k} value={k}>{v}</option>)}</Sel>
        <Input label="Remarks" value={f.remarks} maxLength={100} onChange={(x) => setF({ ...f, remarks: x.target.value })} />
      </div>
      <Err>{e}</Err>
    </Modal>
  );
}
/** Extend validity: the new valid-upto the portal gave, the distance still to go and where the goods are now. */
function Extend({ d, onClose, onSave }: { d: EWayBillDetail; onClose: () => void; onSave: (b: { validTill: string; remainingKm: number; fromPlace: string; reason: number; remarks: string }) => Promise<void> }) {
  const [f, setF] = useState({ validTill: "", remainingKm: "", fromPlace: "", reason: "5", remarks: "" }), [e, setE] = useState<string>();
  const go = () => {
    const km = Number(f.remainingKm), today = todayIso(), cur = d.validTill?.slice(0, 10) ?? "";
    if (!f.fromPlace.trim()) return setE("Say where the goods are now.");
    if (!Number.isInteger(km) || km < 1 || km > 4000) return setE("Enter the distance still to go, in km (1 to 4000).");
    if (!f.validTill) return setE("Enter the new valid-upto date from the portal.");
    if (f.validTill < today) return setE("The new valid-upto date cannot be in the past.");
    if (cur && f.validTill <= cur) return setE(`The new valid-upto date must be later than ${day(cur)}.`);
    const days = ewayMaxDays(km, d.vehicleType), last = addDays(today, days);
    if (f.validTill > last) return setE(`Valid upto is too far: ${km} km allows ${days} day${days === 1 ? "" : "s"}, up to ${day(last)}.`);
    setE(undefined); void onSave({ validTill: f.validTill, remainingKm: km, fromPlace: f.fromPlace.trim(), reason: Number(f.reason), remarks: f.remarks });
  };
  return (
    <Modal title="Extend validity" onClose={onClose} footer={<><Btn kind="secondary" onClick={onClose}>Cancel</Btn><Btn onClick={go}>Save</Btn></>}>
      <p className="xt-note">Valid upto now: {day(d.validTill)}. Extend it on the e-way bill portal, then record the new date here.</p>
      <div className="fgrid">
        <Input label="New valid upto" type="date" value={f.validTill} onChange={(x) => setF({ ...f, validTill: x.target.value })} />
        <Input label="Distance still to go (km)" type="number" min={1} max={4000} value={f.remainingKm} onChange={(x) => setF({ ...f, remainingKm: x.target.value })} />
        <Input label="Goods are now at" value={f.fromPlace} maxLength={50} onChange={(x) => setF({ ...f, fromPlace: x.target.value })} />
        <Sel label="Reason" value={f.reason} onChange={(x) => setF({ ...f, reason: x.target.value })}>{Object.entries(EWAY_EXTEND_REASONS).map(([k, v]) => <option key={k} value={k}>{v}</option>)}</Sel>
        <Input label="Remarks" value={f.remarks} maxLength={100} onChange={(x) => setF({ ...f, remarks: x.target.value })} />
      </div>
      <Err>{e}</Err>
    </Modal>
  );
}
