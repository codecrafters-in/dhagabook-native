"use client";
import { useState } from "react";
import { fmtQty, roundQty, type JobWorkRow } from "@dhagabook/shared";
import { Btn, Input, Sel } from "../../components/ds";
import { PartyPicker } from "../../components/party-picker";
import { production } from "../../lib/ext-api";
import { useSession } from "../session";
import { Err, Modal, VariantPick, Suggest, rs, errMsg, useGodowns } from "../_ext/ui";

export const WORK = ["Dyeing", "Block print", "Screen print", "Embroidery", "Washing", "Stitching"];

export function JobForm({ row, history, onClose, onSaved }: { row?: JobWorkRow; history: JobWorkRow[]; onClose: () => void; onSaved: () => void }) {
  const s = useSession();
  const [partyName, setPartyName] = useState(row?.party ?? "");
  const godowns = useGodowns(s.team.id);
  const step = !!row?.planId, linked = step || (row?.issuedQty ?? 0) > 0;
  const [mat, setMat] = useState({ id: row?.materialVariantId ?? "", label: row?.materialLabel ?? "", unit: row?.materialUnit || "m" }), [out, setOut] = useState({ id: row?.outputVariantId ?? "", label: row?.outputLabel ?? "" }), [godown, setGodown] = useState(row?.godownId ?? "");
  const [f, setF] = useState({ partyId: row?.partyId ?? "", workType: row?.workType ?? "Dyeing", sentM: String(row?.sentM ?? ""), receivedM: String(row?.receivedM ?? 0), dueDate: row?.dueDate ?? "", note: row?.note ?? "", vehicleNo: row?.vehicleNo ?? "" });
  const [err, setErr] = useState<string>(), [busy, setBusy] = useState(false);
  /** Other items on the same challan (each has its own HSN, quantity and rate). */
  const [extra, setExtra] = useState<{ item: string; hsn: string; qty: string; unit: string; rate: string }[]>((row?.extraItems ?? []).map((x) => ({ item: x.item, hsn: x.hsn, qty: String(x.qty), unit: x.unit, rate: String(x.rate) })));
  const setX = (i: number, k: keyof (typeof extra)[number], v: string) => setExtra((xs) => xs.map((x, j) => (j === i ? { ...x, [k]: v } : x)));
  /** Jobs sent before with the same material: what it became and who did it. */
  const sameMat = history.filter((h) => !!mat.id && h.materialVariantId === mat.id && h.status !== "cancelled");
  const pickMat = (id: string, label: string, unit?: string) => {
    setMat({ id, label, unit: unit || "m" });
    const last = history.find((h) => !!id && h.materialVariantId === id && h.status !== "cancelled");
    if (last && !out.id && last.outputVariantId) setOut({ id: last.outputVariantId, label: last.outputLabel ?? "" });
  };
  const save = async () => {
    if (!f.partyId) { setErr("Choose a party."); return; }
    setBusy(true); setErr(undefined);
    const extraItems = extra.filter((x) => x.item.trim() && Number(x.qty) > 0).map((x) => ({ item: x.item.trim(), hsn: x.hsn.trim(), qty: Number(x.qty), unit: x.unit.trim() || "pcs", rate: Number(x.rate) || 0 }));
    const b = { partyId: f.partyId, workType: f.workType, sentM: Number(f.sentM), receivedM: Number(f.receivedM) || 0, dueDate: f.dueDate || null, note: f.note, vehicleNo: f.vehicleNo.trim().toUpperCase(), extraItems, ...(!row ? { materialVariantId: mat.id || null, outputVariantId: out.id || null, godownId: mat.id ? godown || null : null } : {}) };
    try { if (row) await production.setJobWork(s.team.id, row.id, b); else await production.addJobWork(s.team.id, b); onSaved(); } catch (e) { setErr(errMsg(e)); } finally { setBusy(false); }
  };
  return (
    <Modal title={row ? `Edit ${row.number}` : "Send for job work"} onClose={onClose} footer={<><Btn kind="secondary" onClick={onClose}>Cancel</Btn><Btn busy={busy} onClick={() => void save()}>{row ? "Save" : "Send for job work"}</Btn></>}>
      {!row && (
        <>
          <p className="sub" style={{ margin: 0 }}>Start with what you send. Pick the material to take it out of stock now (it comes back if you cancel). Leave it as None to only keep a record.</p>
          <div className="fgrid">
            <VariantPick tid={s.team.id} label="Material sent" value={mat.id} current={mat.label} onChange={pickMat} />
            <VariantPick tid={s.team.id} label="Finished item" value={out.id} current={out.label} onChange={(id, label) => setOut({ id, label })} />
            {mat.id && <Sel label="Take stock from" value={godown} onChange={(e) => setGodown(e.target.value)}><option value="">Default godown</option>{godowns.map((g) => <option key={g.id} value={g.id}>{g.name}</option>)}</Sel>}
          </div>
          <Suggest label="Last time this material came back as:" options={sameMat.filter((h) => h.outputVariantId && h.outputVariantId !== out.id).map((h) => ({ text: h.outputLabel || "that item", onUse: () => setOut({ id: h.outputVariantId!, label: h.outputLabel ?? "" }) })).filter((o, i, all) => all.findIndex((x) => x.text === o.text) === i)} />
          <Suggest label="Sent before to:" options={sameMat.filter((h) => h.partyId !== f.partyId).map((h) => ({ text: `${h.party} (${h.workType})`, onUse: () => setF((x) => ({ ...x, partyId: h.partyId, workType: h.workType })) })).filter((o, i, all) => all.findIndex((x) => x.text === o.text) === i).slice(0, 3)} />
        </>
      )}
      {row && step && <p className="sub" style={{ margin: 0 }}>This is a step of production {row.planNumber}, so its party and quantity stay as sent. To change them, undo the step on that order and send it again.</p>}
      {row && linked && !step && <p className="sub" style={{ margin: 0 }}>Stock has moved for this job ({row.materialLabel}), so the quantity sent cannot be changed here. Use Receive goods for what comes back, or cancel the job and start again.</p>}
      <div className="fgrid">
        <PartyPicker label="Party" kind="vendor" value={partyName} disabled={step} onPick={(p) => { setPartyName(p.name); setF((x) => ({ ...x, partyId: p.id })); }} />
        <Input label="Work" list="jw-work" value={f.workType} maxLength={60} onChange={(e) => setF({ ...f, workType: e.target.value })} />
        <datalist id="jw-work">{WORK.map((w) => <option key={w} value={w} />)}</datalist>
        <Input label={`Sent (${mat.unit})`} type="number" min={0} step="any" inputMode="decimal" disabled={!!row && linked} value={f.sentM} onChange={(e) => setF({ ...f, sentM: e.target.value })} />
        {(!row || !linked) && <Input label={`Received (${mat.unit})`} type="number" min={0} step="any" inputMode="decimal" value={f.receivedM} disabled={!!mat.id} onChange={(e) => setF({ ...f, receivedM: e.target.value })} />}
        <Input label="Due" type="date" value={f.dueDate} onChange={(e) => setF({ ...f, dueDate: e.target.value })} />
        <Input label="Vehicle number (for the challan)" value={f.vehicleNo} maxLength={20} placeholder="GJ05AB1234" onChange={(e) => setF({ ...f, vehicleNo: e.target.value })} />
        <Input label="Note" value={f.note} maxLength={300} onChange={(e) => setF({ ...f, note: e.target.value })} />
      </div>
      <div style={{ marginTop: 12 }}>
        <p className="sub" style={{ margin: "0 0 6px" }}>More items on this challan (optional). Each one is printed with its own HSN, quantity and rate.</p>
        {extra.map((x, i) => (
          <div key={i} className="fgrid" style={{ marginBottom: 8 }}>
            <Input label={`Item ${i + 1}`} value={x.item} maxLength={80} onChange={(e) => setX(i, "item", e.target.value)} />
            <Input label="HSN" value={x.hsn} maxLength={8} inputMode="numeric" onChange={(e) => setX(i, "hsn", e.target.value.replace(/\D/g, ""))} />
            <Input label="Qty" type="number" min={0} step="any" inputMode="decimal" value={x.qty} onChange={(e) => setX(i, "qty", e.target.value)} />
            <Input label="Unit" value={x.unit} maxLength={12} onChange={(e) => setX(i, "unit", e.target.value)} />
            <Input label="Rate (₹)" type="number" min={0} step="any" inputMode="decimal" value={x.rate} onChange={(e) => setX(i, "rate", e.target.value)} />
            <p style={{ margin: 0 }}><Btn kind="secondary" onClick={() => setExtra((xs) => xs.filter((_, j) => j !== i))}>Remove item {i + 1}</Btn></p>
          </div>
        ))}
        {extra.length < 30 && <Btn kind="secondary" onClick={() => setExtra((xs) => [...xs, { item: "", hsn: "", qty: "", unit: "pcs", rate: "" }])}>Add an item</Btn>}
      </div>
      <Err>{err}</Err>
    </Modal>
  );
}

export function ReceiveForm({ row, onClose, onSaved }: { row: JobWorkRow; onClose: () => void; onSaved: () => void }) {
  const s = useSession();
  const [f, setF] = useState({ receivedM: row.planId && row.balanceM > 0 ? String(row.balanceM) : "", wastageM: "", pieces: "", returnedQty: "", jobCharge: "", sac: "9988", gstPct: "5", tdsPct: "0" });
  const [err, setErr] = useState<string>(), [busy, setBusy] = useState(false);
  const step = !!row.planId, over = step && row.balanceM <= 0, linked = row.issuedQty > 0, u = row.materialUnit || "m", ou = row.outputUnit || "pcs";
  /** Dyeing and printing: the same cloth comes back in the same unit, so one number is both what arrived and what goes into stock. */
  const sameUnit = linked && !!row.outputVariantId && ou === u;
  // With an agreed rate the charge is filled in, until another one is typed.
  const [typed, setTyped] = useState(false), charge = typed || !(row.rate > 0) || over ? f.jobCharge : String(Math.round((Number(f.receivedM) || 0) * row.rate * 100) / 100 || "");
  const save = async () => {
    if (step && !over && (Number(f.receivedM) || 0) + (Number(f.wastageM) || 0) <= 0 && !(Number(charge) > 0)) return setErr("Enter how many came back.");
    setBusy(true); setErr(undefined);
    try { await production.receiveJobWork(s.team.id, row.id, { receivedM: Number(f.receivedM) || 0, wastageM: Number(f.wastageM) || 0, pieces: sameUnit ? roundQty(Number(f.receivedM)) || 0 : roundQty(Number(f.pieces)) || 0, returnedQty: roundQty(Number(f.returnedQty)) || 0, jobCharge: Number(charge) || 0, sac: f.sac.trim() || "9988", gstPct: Number(f.gstPct) || 0, tdsPct: Number(f.tdsPct) || 0 }); onSaved(); } catch (e) { setErr(errMsg(e)); } finally { setBusy(false); }
  };
  return (
    <Modal title={over ? `Add a job charge, ${row.number}` : `Receive ${step ? row.workType : "goods"}, ${row.number}`} onClose={onClose} footer={<><Btn kind="secondary" onClick={onClose}>Cancel</Btn><Btn busy={busy} onClick={() => void save()}>Save</Btn></>}>
      <p className="sub" style={{ margin: 0 }}>{row.party}: sent {fmtQty(row.sentM)} {u}, received {fmtQty(row.receivedM)} {u} so far{row.wastageM > 0 ? `, wastage ${fmtQty(row.wastageM)} ${u}` : ""}{row.jobCharge > 0 ? `, job charge so far ${row.jobCharge}` : ""}.</p>
      <div className="fgrid">
        {!over && <><Input label={`${step ? "Good, received now" : "Received now"} (${u})`} type="number" min={0} step="any" inputMode="decimal" value={f.receivedM} onChange={(e) => setF({ ...f, receivedM: e.target.value })} />
        <Input label={`${step ? "Rejected or lost" : "Wastage"} (${u})`} type="number" min={0} step="any" inputMode="decimal" value={f.wastageM} onChange={(e) => setF({ ...f, wastageM: e.target.value })} /></>}
        {linked && !sameUnit && <Input label={`Finished quantity (${ou})${row.outputLabel ? `, ${row.outputLabel}` : ""}`} type="number" min={0} step="any" inputMode="decimal" value={f.pieces} disabled={!row.outputVariantId} onChange={(e) => setF({ ...f, pieces: e.target.value })} />}
        {linked && <Input label={`Leftover material returned (${u})`} type="number" min={0} step="any" inputMode="decimal" value={f.returnedQty} onChange={(e) => setF({ ...f, returnedQty: e.target.value })} />}
        <Input label="Job charge for this lot (before GST)" type="number" min={0} step="0.01" value={charge} hint={row.rate > 0 ? `Agreed rate ₹${row.rate} for one` : undefined} onChange={(e) => { setTyped(true); setF({ ...f, jobCharge: e.target.value }); }} />
        <Input label="SAC" inputMode="numeric" maxLength={8} value={f.sac} onChange={(e) => setF({ ...f, sac: e.target.value.replace(/\D/g, "") })} hint="9988 for job work on others' goods" />
        <Sel label="GST on the charge" value={f.gstPct} onChange={(e) => setF({ ...f, gstPct: e.target.value })}><option value="0">No GST</option><option value="5">5% (textile job work)</option><option value="12">12%</option><option value="18">18%</option></Sel>
        <Sel label="TDS (194C)" value={f.tdsPct} onChange={(e) => setF({ ...f, tdsPct: e.target.value })}><option value="0">None</option><option value="1">1% (individual)</option><option value="2">2% (company)</option></Sel>
      </div>
      {Number(charge) > 0 && <p className="sub" style={{ margin: 0 }}>You will owe the supplier {rs((Number(charge) || 0) * (1 + (Number(f.gstPct) || 0) / 100 - (Number(f.tdsPct) || 0) / 100))}: charge + GST - TDS.</p>}
      {step && !over && <p className="sub" style={{ margin: 0 }}>{Math.max(0, roundQty(row.balanceM - (Number(f.receivedM) || 0) - (Number(f.wastageM) || 0))) > 0 ? `${fmtQty(Math.max(0, roundQty(row.balanceM - (Number(f.receivedM) || 0) - (Number(f.wastageM) || 0))))} ${u} stay with the party. The next step opens when all is back.` : "All is back then: the good ones go on to the next step, or into stock if this is the last."}</p>}
      {linked && <p className="sub" style={{ margin: 0 }}>{sameUnit ? `What you receive goes into stock as ${row.outputLabel}. ` : ""}Finished goods and leftover go into the godown the material came from.</p>}
      <Err>{err}</Err>
    </Modal>
  );
}
