"use client";
import { useEffect, useState } from "react";
import type { WorkOrderRow } from "@dhagabook/shared";
import { Btn, Input } from "../../components/ds";
import { production } from "../../lib/ext-api";
import { useSession } from "../session";
import { Err, Modal, errMsg } from "../_ext/ui";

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

/** Start, pause, finish or undo a step: the same buttons on the shop floor and on the order. Finishing asks how many came out good. */
export function StepButtons({ w, onChange, onError }: { w: WorkOrderRow; onChange: () => Promise<unknown> | void; onError: (m?: string) => void }) {
  const s = useSession(), [busy, setBusy] = useState(false), [done, setDone] = useState(false);
  const run = async (f: () => Promise<unknown>) => { setBusy(true); onError(undefined); try { await f(); await onChange(); } catch (e) { onError(errMsg(e)); } finally { setBusy(false); } };
  const start = () => { if (w.short.length && !window.confirm(`Not enough ${w.short.join(", ")} in stock. Start anyway?`)) return; void run(() => production.startWork(s.team.id, w.id)); };
  const over = w.planStatus === "done" || w.planStatus === "cancelled";
  if (over || w.status === "waiting") return null;
  return (
    <div style={{ display: "flex", gap: 8, flexWrap: "wrap" }}>
      {w.status === "ready" && <Btn busy={busy} onClick={start}>Start</Btn>}
      {w.status === "in_progress" && <Btn busy={busy} onClick={() => setDone(true)}>Finish</Btn>}
      {w.status === "in_progress" && (w.runningSince ? <Btn kind="secondary" busy={busy} onClick={() => void run(() => production.pauseWork(s.team.id, w.id))}>Pause</Btn> : <Btn kind="secondary" busy={busy} onClick={start}>Carry on</Btn>)}
      {(w.status === "in_progress" || w.status === "done") && <Btn kind="secondary" busy={busy} onClick={() => { if (window.confirm(`Put ${w.name} back to not started? Its time and count are cleared.`)) void run(() => production.undoWork(s.team.id, w.id)); }}>Undo</Btn>}
      {done && <DoneDialog title={`Finish ${w.name}`} max={w.inQty} unit={w.unit} last={w.seq === w.steps} withNote onClose={() => setDone(false)} onSave={async (goodQty, note) => { await production.doneWork(s.team.id, w.id, { goodQty, note }); setDone(false); await onChange(); }} />}
    </div>
  );
}

/** How many came out good. The rest are rejected: their material is used up, but they do not go further or into stock. */
export function DoneDialog({ title, max, unit, last, withNote, onClose, onSave }: { title: string; max: number; unit: string; last: boolean; withNote?: boolean; onClose: () => void; onSave: (good: number, note: string) => Promise<void> }) {
  const [good, setGood] = useState(String(max)), [note, setNote] = useState(""), [err, setErr] = useState<string>(), [busy, setBusy] = useState(false);
  const g = Number(good), rejected = Math.round((max - g) * 1000) / 1000;
  const save = async () => {
    if (!(g > 0)) return setErr("Enter how many came out good. If none did, cancel the order instead.");
    if (g > max) return setErr(`Only ${max} ${unit} came in.`);
    setBusy(true); setErr(undefined);
    try { await onSave(g, note.trim()); } catch (e) { setErr(errMsg(e)); setBusy(false); }
  };
  return (
    <Modal title={title} onClose={onClose} footer={<><Btn kind="secondary" onClick={onClose}>Not yet</Btn><Btn busy={busy} onClick={() => void save()}>Finish</Btn></>}>
      <Input label={`How many are good? (${unit})`} type="number" min={0} max={max} step="any" inputMode="decimal" autoFocus value={good} onChange={(e) => setGood(e.target.value)} hint={g > 0 && rejected > 0 ? `${rejected} ${unit} rejected` : `${max} ${unit} came in`} />
      {withNote && <Input label="Note (optional)" value={note} maxLength={300} placeholder="Why some were rejected" onChange={(e) => setNote(e.target.value)} />}
      <p className="sub" style={{ margin: 0 }}>{last ? "This finishes the order: the good pieces go into stock." : "The good pieces go on to the next step."}</p>
      <Err>{err}</Err>
    </Modal>
  );
}
