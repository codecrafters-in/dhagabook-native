"use client";
import Link from "next/link";
import { useState } from "react";
import { badCount, fmtQty, wholeUnit, type JobWorkRow, type WorkOrderRow } from "@dhagabook/shared";
import { Btn, Input } from "../../components/ds";
import { PartyPicker } from "../../components/party-picker";
import { production } from "../../lib/ext-api";
import { todayIso } from "../../lib/dates";
import { useSession } from "../session";
import { ReceiveForm } from "../job-work/forms";
import { Err, Modal, dm, errMsg, rs } from "../_ext/ui";

/** How much of a step is not sent yet. */
const leftToSend = (w: WorkOrderRow) => Math.max(0, Math.round((w.inQty - (w.jobs ?? []).reduce((n, j) => n + j.sent, 0)) * 1000) / 1000);

/** What went out for a step and what came back, one line for each party. */
export function OutsideJobs({ w }: { w: WorkOrderRow }) {
  if (!w.jobs?.length) return null;
  return <>{w.jobs.map((j) => (
    <span key={j.id} className="sub"><Link href={`/app/job-work/${j.id}`} className="lnk">{j.number}</Link> {j.party}: sent {fmtQty(j.sent)}, back {fmtQty(j.good)}{j.rejected > 0 && `, rejected ${fmtQty(j.rejected)}`}{j.left > 0 && <b>, {fmtQty(j.left)} {w.unit} with them</b>}{j.charge > 0 && `, charge ${rs(j.charge)}`}{j.left > 0 && j.dueDate && <span style={j.dueDate < todayIso() ? { color: "var(--red)" } : undefined}> · {j.dueDate < todayIso() ? "late, was due" : "due"} {dm(j.dueDate)}</span>} · <a href={`/app/job-work/${j.id}/print`} target="_blank" rel="noreferrer" className="lnk">Challan</a></span>
  ))}</>;
}

/** Send a step out, receive it back, or undo the last of these. No PIN: nobody here does this work. */
export function OutsideButtons({ w, onChange, onError }: { w: WorkOrderRow; onChange: () => Promise<unknown> | void; onError: (m?: string) => void }) {
  const s = useSession(), [send, setSend] = useState(false), [recv, setRecv] = useState<JobWorkRow>(), [busy, setBusy] = useState(false);
  if (!s.can("production", "edit") || w.status === "waiting" || w.planStatus === "cancelled") return null;
  const jobs = w.jobs ?? [], left = leftToSend(w), out = jobs.filter((j) => j.left > 0), entered = jobs.some((j) => j.entries > 0);
  const run = async (f: () => Promise<unknown>) => { setBusy(true); onError(undefined); try { await f(); } catch (e) { onError(errMsg(e)); } finally { setBusy(false); } };
  const undo = () => { if (window.confirm(entered ? `Take back the last thing entered as received for ${w.name}? Its job charge is taken off too.` : `Undo sending ${w.name}? The job work is cancelled.`)) void run(async () => { await production.undoWork(s.team.id, w.id); await onChange(); }); };
  return (
    <div className="sf-btns">
      {w.status !== "done" && out.map((j) => <Btn key={j.id} busy={busy} onClick={() => void run(async () => setRecv((await production.jobWorks(s.team.id)).find((x) => x.id === j.id)))}>{out.length > 1 ? `Receive from ${j.party}` : "Receive back"}</Btn>)}
      {w.status !== "done" && left > 0 && <Btn kind={jobs.length ? "secondary" : "primary"} onClick={() => setSend(true)}>{jobs.length ? "Send the rest" : "Send to party"}</Btn>}
      {jobs.length > 0 && <Btn kind="secondary" busy={busy} onClick={undo}>Undo</Btn>}
      {send && <SendDialog w={w} onClose={() => setSend(false)} onDone={async () => { setSend(false); onError(undefined); await onChange(); }} />}
      {recv && <ReceiveForm row={recv} onClose={() => setRecv(undefined)} onSaved={() => { setRecv(undefined); void onChange(); }} />}
    </div>
  );
}

function SendDialog({ w, onClose, onDone }: { w: WorkOrderRow; onClose: () => void; onDone: () => Promise<void> }) {
  const s = useSession(), left = leftToSend(w);
  const [party, setParty] = useState(w.jobs?.length ? { id: "", name: "" } : { id: w.jobPartyId ?? "", name: w.jobParty ?? "" }), [f, setF] = useState({ qty: String(left), rate: w.jobRate ? String(w.jobRate) : "", dueDate: "", vehicleNo: "", note: "" });
  const [err, setErr] = useState<string>(), [busy, setBusy] = useState(false), n = Number(f.qty);
  const save = async () => {
    if (!party.id) return setErr("Choose who does this work.");
    const bad = !(n > 0) ? "Enter how many you send." : n > left ? `Only ${left} ${w.unit} can be sent.` : badCount(n, left, w.unit);
    if (bad) return setErr(bad);
    setBusy(true); setErr(undefined);
    try { await production.sendStep(s.team.id, w.id, { partyId: party.id, qty: n, rate: Number(f.rate) || 0, dueDate: f.dueDate || null, vehicleNo: f.vehicleNo.trim(), note: f.note.trim() }); } catch (e) { setErr(errMsg(e)); setBusy(false); return; }
    await onDone();
  };
  return (
    <Modal title={`Send for ${w.name}`} onClose={onClose} footer={<><Btn kind="secondary" onClick={onClose}>Not now</Btn><Btn busy={busy} onClick={() => void save()}>Send</Btn></>}>
      <p className="sub" style={{ margin: 0 }}>{w.item} · {w.planNumber}{w.uses.length > 0 && ` · with ${w.uses.map((u) => `${u.name} ${u.qty} ${u.unit}`).join(", ")}`}</p>
      {w.short.length > 0 && <p className="warnbox" role="note" style={{ margin: 0 }}>Not enough in stock: {w.short.join(", ")}.</p>}
      <PartyPicker label="Party (job worker)" kind="vendor" value={party.name} onPick={(p) => setParty({ id: p.id, name: p.name })} />
      <div className="fgrid">
        <Input label={`How many to send (${w.unit})`} type="number" min={0} max={left} step={wholeUnit(w.unit) ? 1 : "any"} inputMode="decimal" value={f.qty} onChange={(e) => setF({ ...f, qty: e.target.value })} hint={n > 0 && n < left ? `${fmtQty(left - n)} ${w.unit} stay, to send later or to another party` : undefined} />
        <Input label={`Job rate per ${w.unit} (optional)`} type="number" min={0} step="0.01" inputMode="decimal" value={f.rate} onChange={(e) => setF({ ...f, rate: e.target.value })} hint={n > 0 && Number(f.rate) > 0 ? `About ${rs(n * Number(f.rate))} for this lot` : undefined} />
        <Input label="Expected back (optional)" type="date" value={f.dueDate} onChange={(e) => setF({ ...f, dueDate: e.target.value })} />
        <Input label="Vehicle number (optional)" value={f.vehicleNo} maxLength={20} placeholder="GJ05AB1234" onChange={(e) => setF({ ...f, vehicleNo: e.target.value })} />
        <Input label="Note on the challan (optional)" value={f.note} maxLength={300} onChange={(e) => setF({ ...f, note: e.target.value })} />
      </div>
      <p className="sub" style={{ margin: 0 }}>A job work with its challan is made by itself.{w.planStatus === "planned" ? " This starts the order, so its materials go out of stock now." : ""}</p>
      <Err>{err}</Err>
    </Modal>
  );
}
