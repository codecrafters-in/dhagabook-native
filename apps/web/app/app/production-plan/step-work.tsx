"use client";
import Link from "next/link";
import { useEffect, useState } from "react";
import { SHOP_PASS_OVER, type ShopPass, type WorkOrderRow } from "@dhagabook/shared";
import { Area, Avatar, Btn, Input } from "../../components/ds";
import { production, type StepBy } from "../../lib/ext-api";
import { useSession } from "../session";
import { WhoSel } from "../_ext/recipe";
import { StepFiles } from "../_ext/step-files";
import { Err, Modal, errMsg, useLoad } from "../_ext/ui";

export const STEP_TONE = { done: "green", in_progress: "yellow", ready: "blue", waiting: "grey" } as const;
export const stepLabel = (w: WorkOrderRow) => (w.status === "done" ? "Done" : w.status === "ready" ? "Ready" : w.status === "waiting" ? "Waiting" : w.runningSince ? "Doing" : "Paused");
const span = (sec: number) => { const m = Math.floor(sec / 60); return m < 1 ? "under 1 min" : m < 60 ? `${m} min` : `${Math.floor(m / 60)} h${m % 60 ? ` ${m % 60} min` : ""}`; };

/** Time worked on a step (it runs while the work runs), next to the time it should take. */
export function StepTime({ w }: { w: WorkOrderRow }) {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => { if (!w.runningSince) return; const t = setInterval(() => setNow(Date.now()), 15000); return () => clearInterval(t); }, [w.runningSince]);
  const sec = w.workedSec + (w.runningSince ? Math.max(0, (now - new Date(w.runningSince).getTime()) / 1000) : 0);
  if (w.status === "ready" || w.status === "waiting") return w.minutes > 0 ? <>Should take {span(w.minutes * 60)}</> : null;
  return <>{span(sec)}{w.minutes > 0 ? ` of ${span(w.minutes * 60)}` : ""}</>;
}

/** What to take care of in a step, and its photos and PDFs. */
export function StepNote({ w }: { w: WorkOrderRow }) {
  if (!w.instructions && !w.files.length) return null;
  return <div className="sf-note">{w.instructions && <p>{w.instructions}</p>}<StepFiles files={w.files} /></div>;
}

/** Give a step to someone and write what to take care of, also while the order is being made. */
export function StepEdit({ w, onClose, onDone }: { w: WorkOrderRow; onClose: () => void; onDone: () => Promise<unknown> | void }) {
  const s = useSession(), { data, error } = useLoad(() => production.shopPeople(s.team.id), [s.team.id]);
  const [who, setWho] = useState(w.assignedId ?? ""), [text, setText] = useState(w.instructions), [files, setFiles] = useState(w.files), [err, setErr] = useState<string>(), [busy, setBusy] = useState(false);
  const save = async () => {
    setBusy(true); setErr(undefined);
    try { await production.setStep(s.team.id, w.id, { employeeId: who || null, instructions: text.trim(), files }); } catch (e) { setErr(errMsg(e)); setBusy(false); return; }
    await onDone();
  };
  return (
    <Modal title={`${w.seq}. ${w.name}`} onClose={onClose} footer={<><Btn kind="secondary" onClick={onClose}>Cancel</Btn><Btn busy={busy} onClick={() => void save()}>Save</Btn></>}>
      <WhoSel people={data} section={w.workCenterId} value={who} onChange={setWho} />
      <Area label="Instructions (optional)" rows={3} maxLength={1000} value={text} placeholder="What to take care of in this step" onChange={(e) => setText(e.target.value)} />
      <StepFiles files={files} onFiles={setFiles} />
      <Err>{err ?? error}</Err>
    </Modal>
  );
}

type What = "start" | "pause" | "done";
/** Start, pause and finish a step, on the shop floor and on the order. Each one asks who is doing it and their PIN; a manager can put a step back. */
export function StepButtons({ w, me, onOver, onChange, onError }: { w: WorkOrderRow; /** Whoever entered their PIN on the shop floor: they are not asked again. */ me?: ShopPass; onOver?: () => void; onChange: () => Promise<unknown> | void; onError: (m?: string) => void }) {
  const s = useSession(), [busy, setBusy] = useState(false), [ask, setAsk] = useState<What | null>(null);
  const undo = async () => {
    if (!window.confirm(`Put ${w.name} back to not started? Its time and count are cleared.`)) return;
    setBusy(true); onError(undefined);
    try { await production.undoWork(s.team.id, w.id); await onChange(); } catch (e) { onError(errMsg(e)); } finally { setBusy(false); }
  };
  const go = async (what: "start" | "pause") => {
    if (!me) return setAsk(what);
    setBusy(true); onError(undefined);
    try { await production[what === "start" ? "startWork" : "pauseWork"](s.team.id, w.id, { employeeId: me.id, pass: me.pass }); await onChange(); }
    catch (e) { const m = errMsg(e); if (m === SHOP_PASS_OVER) onOver?.(); else { onError(m); await onChange(); } } finally { setBusy(false); }
  };
  if (w.planStatus === "done" || w.planStatus === "cancelled" || w.status === "waiting") return null;
  // Someone else doing it: only they finish it. It can be paused and then carried on.
  const doing = w.status === "in_progress", others = !!me && !!w.workerId && w.workerId !== me.id;
  return (
    <div className="sf-btns">
      {w.status === "ready" && <Btn busy={busy} onClick={() => void go("start")}>Start</Btn>}
      {doing && w.runningSince && <>{!others && <Btn onClick={() => setAsk("done")}>Finish</Btn>}<Btn kind="secondary" busy={busy} onClick={() => void go("pause")}>Pause</Btn></>}
      {doing && !w.runningSince && <><Btn busy={busy} onClick={() => void go("start")}>Carry on</Btn>{!others && <Btn kind="secondary" onClick={() => setAsk("done")}>Finish</Btn>}</>}
      {w.status !== "ready" && !me && s.can("production", "edit") && <Btn kind="secondary" busy={busy} onClick={() => void undo()}>Undo</Btn>}
      {ask && <WorkDialog w={w} what={ask} me={me} onOver={() => { setAsk(null); onOver?.(); }} onClose={() => setAsk(null)} onDone={async () => { setAsk(null); onError(undefined); await onChange(); }} />}
    </div>
  );
}

const DO: Record<What, string> = { start: "Start", pause: "Pause", done: "Finish" };
/** Who is doing it, their PIN, and when finishing how many came out good. */
function WorkDialog({ w, what, me, onOver, onClose, onDone }: { w: WorkOrderRow; what: What; me?: ShopPass; onOver: () => void; onClose: () => void; onDone: () => Promise<void> }) {
  const s = useSession(), { data, error } = useLoad(() => production.stepPeople(s.team.id, w.id), [s.team.id, w.id]);
  const [picked, setPicked] = useState<string>(), [pin, setPin] = useState(""), [good, setGood] = useState(String(w.inQty)), [note, setNote] = useState(""), [err, setErr] = useState<string>(), [busy, setBusy] = useState(false);
  // Only the one doing a step finishes it, so nobody else is offered then.
  const people = me ? [{ id: me.id, name: me.name, hasPin: true }] : (data?.people ?? []).filter((p) => what !== "done" || !w.workerId || p.id === w.workerId);
  const who = picked ?? (people.length === 1 ? people[0]!.id : people.find((p) => p.id === (what === "pause" ? w.workerId : data?.me))?.id), person = people.find((p) => p.id === who);
  const verb = what === "start" && w.status === "in_progress" ? "Carry on" : DO[what], g = Number(good), rejected = Math.round((w.inQty - g) * 1000) / 1000;
  const manage = s.can("hr", "edit");
  const save = async () => {
    if (!who) return setErr("Choose your name.");
    if (!me && !/^\d{4,6}$/.test(pin)) return setErr("Enter your PIN.");
    if (what === "done" && !(g > 0)) return setErr("Enter how many came out good. If none did, ask your manager to cancel the order.");
    if (what === "done" && g > w.inQty) return setErr(`Only ${w.inQty} ${w.unit} came in.`);
    setBusy(true); setErr(undefined);
    const by: StepBy = me ? { employeeId: me.id, pass: me.pass } : { employeeId: who, pin };
    try { await (what === "start" ? production.startWork(s.team.id, w.id, by) : what === "pause" ? production.pauseWork(s.team.id, w.id, by) : production.doneWork(s.team.id, w.id, { ...by, goodQty: g, note: note.trim() })); } catch (e) { if (me && errMsg(e) === SHOP_PASS_OVER) return onOver(); setErr(errMsg(e)); setPin(""); setBusy(false); return; }
    await onDone();
  };
  return (
    <Modal title={`${verb} ${w.name}`} onClose={onClose} footer={<><Btn kind="secondary" onClick={onClose}>Not now</Btn><Btn busy={busy} disabled={!person?.hasPin} onClick={() => void save()}>{verb}</Btn></>}>
      <p className="sub" style={{ margin: 0 }}>{w.item} · {w.inQty} {w.unit} · {w.planNumber}</p>
      {what === "start" && w.short.length > 0 && <p className="warnbox" role="note" style={{ margin: 0 }}>Not enough in stock: {w.short.join(", ")}.</p>}
      {data && people.length === 0 && <p className="warnbox" role="note" style={{ margin: 0 }}>{what === "done" && w.worker ? `${w.worker} is doing this step but is no longer in this section. Pause it, and let someone else carry on.` : <>Nobody can do this step yet. {manage ? <>Add the people who work here in <Link href="/app/work-centers" className="lnk">Work centers</Link>.</> : "Ask your manager to add you."}</>}</p>}
      {!me && people.length > 0 && (
        <div role="radiogroup" aria-label="Who is doing it?" className="sf-who">
          {people.map((p) => <button key={p.id} type="button" role="radio" aria-checked={p.id === who} className={p.id === who ? "on" : undefined} onClick={() => { setPicked(p.id); setPin(""); setErr(undefined); }}><Avatar name={p.name} /><span><b>{p.name}</b>{!p.hasPin && <span className="sub">No PIN yet</span>}</span></button>)}
        </div>
      )}
      {person && !person.hasPin && <p className="warnbox" role="note" style={{ margin: 0 }}>{person.name} has no PIN, so they cannot work on a step. {s.can("team", "create") ? <>Set it in <Link href="/app/work-centers" className="lnk">Work centers</Link>.</> : "Ask your manager to set one."}</p>}
      {!me && person?.hasPin && <Input key={who} label={`PIN of ${person.name}`} type="password" inputMode="numeric" autoComplete="off" maxLength={6} autoFocus value={pin} onChange={(e) => setPin(e.target.value.replace(/\D/g, ""))} onKeyDown={(e) => { if (e.key === "Enter" && what !== "done" && !busy) void save(); }} />}
      {what === "done" && person?.hasPin && <>
        <Input label={`How many are good? (${w.unit})`} type="number" min={0} max={w.inQty} step="any" inputMode="decimal" value={good} onChange={(e) => setGood(e.target.value)} hint={g > 0 && rejected > 0 ? `${rejected} ${w.unit} rejected` : `${w.inQty} ${w.unit} came in`} />
        <Input label="Note (optional)" value={note} maxLength={300} placeholder="Why some were rejected" onChange={(e) => setNote(e.target.value)} />
        <p className="sub" style={{ margin: 0 }}>{w.seq === w.steps ? "This finishes the order: the good pieces go into stock." : "The good pieces go on to the next step."}</p>
      </>}
      <Err>{err ?? error}</Err>
    </Modal>
  );
}

/** Finish an order that has no steps: how many came out good. The rest are rejected: their material is used up, but they do not go further or into stock. */
export function DoneDialog({ title, max, unit, onClose, onSave }: { title: string; max: number; unit: string; onClose: () => void; onSave: (good: number) => Promise<void> }) {
  const [good, setGood] = useState(String(max)), [err, setErr] = useState<string>(), [busy, setBusy] = useState(false);
  const g = Number(good), rejected = Math.round((max - g) * 1000) / 1000;
  const save = async () => {
    if (!(g > 0)) return setErr("Enter how many came out good. If none did, cancel the order instead.");
    if (g > max) return setErr(`Only ${max} ${unit} came in.`);
    setBusy(true); setErr(undefined);
    try { await onSave(g); } catch (e) { setErr(errMsg(e)); setBusy(false); }
  };
  return (
    <Modal title={title} onClose={onClose} footer={<><Btn kind="secondary" onClick={onClose}>Not yet</Btn><Btn busy={busy} onClick={() => void save()}>Finish</Btn></>}>
      <Input label={`How many are good? (${unit})`} type="number" min={0} max={max} step="any" inputMode="decimal" autoFocus value={good} onChange={(e) => setGood(e.target.value)} hint={g > 0 && rejected > 0 ? `${rejected} ${unit} rejected` : `${max} ${unit} came in`} />
      <p className="sub" style={{ margin: 0 }}>The good pieces go into stock.</p>
      <Err>{err}</Err>
    </Modal>
  );
}
