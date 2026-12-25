"use client";
import { useParams } from "next/navigation";
import { useCallback, useEffect, useRef, useState } from "react";
import { SHOP_PASS_OVER, wholeUnit, type FloorPage, type FloorStep, type ShopPass } from "@dhagabook/shared";
import { api, ApiError } from "../../lib/api";
import { useLive } from "../../lib/live";
import { todayIso } from "../../lib/dates";
import { Avatar, Btn, Chip, Input } from "../../components/ds";
import { MiniPager, usePages } from "../../components/mini-pager";
import { FileLinks } from "../../app/_ext/step-files";
import { Err, Modal, dm, errMsg } from "../../app/_ext/ui";
import { ALL_BAD, STEP_TONE, StepTime, goodErr, goodHint, stepLabel } from "../../app/production-plan/step-work";

/** The page locks itself when nobody has touched it for this long, so the next person cannot work under this name. */
const IDLE_MIN = 15;
const RANK = { in_progress: 0, ready: 1, waiting: 2, done: 3 } as const;

/** The workers' own page: choose your name, enter the PIN once, and do your steps. No account, and nothing here leads to the rest of the app. */
export default function WorkerPage() {
  const { key } = useParams<{ key: string }>(), base = `/public/floor/${key}`;
  const [page, setPage] = useState<FloorPage>(), [bad, setBad] = useState<string>(), [me, setMe] = useState<ShopPass>(), [note, setNote] = useState<string>();
  const load = useCallback(() => api<FloorPage>(base).then((p) => { setPage(p); setBad(undefined); }, (e) => setBad(e instanceof ApiError && e.status === 404 ? "This link is not active. Ask your manager for the new one." : errMsg(e))), [base]);
  useEffect(() => { void load(); }, [load]);
  useLive(load, 20); // a new worker, or one who just got a PIN
  const lock = useCallback((why?: string) => { setMe(undefined); setNote(why); void load(); }, [load]);
  if (bad && !page) return <main className="floor-pub"><h1>Shop floor</h1><p role="alert">{bad}</p><Btn kind="secondary" onClick={() => void load()}>Try again</Btn></main>;
  if (!page) return <main className="floor-pub" aria-busy="true"><h1>Shop floor</h1></main>;
  return <main className="floor-pub">{me ? <Work base={base} me={me} team={page.team} onLock={lock} /> : <Enter base={base} page={page} note={note} onOpen={(x) => { setNote(undefined); setMe(x); }} />}</main>;
}

function Enter({ base, page, note, onOpen }: { base: string; page: FloorPage; note?: string; onOpen: (x: ShopPass) => void }) {
  const [who, setWho] = useState<string>(), [pin, setPin] = useState(""), [err, setErr] = useState<string>(), [busy, setBusy] = useState(false);
  const person = page.people.find((p) => p.id === who);
  const open = async (e: React.FormEvent) => {
    e.preventDefault(); if (!person) return;
    if (!/^\d{4,6}$/.test(pin)) return setErr("Enter your PIN.");
    setBusy(true); setErr(undefined);
    try { onOpen(await api<ShopPass>(`${base}/open`, { body: { employeeId: person.id, pin } })); } catch (x) { setErr(errMsg(x)); setPin(""); setBusy(false); }
  };
  return (
    <form className="floor-in" onSubmit={(e) => void open(e)}>
      <header><h1>{page.team}</h1><p className="sub">{page.people.length ? "Who are you?" : "Nobody has a PIN yet. Ask your manager to set yours."}</p></header>
      {note && <p className="warnbox" role="status" style={{ margin: 0 }}>{note}</p>}
      <div role="radiogroup" aria-label="Your name" className="sf-who">
        {page.people.map((p) => <button key={p.id} type="button" role="radio" aria-checked={p.id === who} className={p.id === who ? "on" : undefined} onClick={() => { setWho(p.id); setPin(""); setErr(undefined); }}><Avatar name={p.name} /><b>{p.name}</b></button>)}
      </div>
      {person && <Input key={who} label={`PIN of ${person.name}`} type="password" inputMode="numeric" autoComplete="off" maxLength={6} autoFocus value={pin} onChange={(e) => setPin(e.target.value.replace(/\D/g, ""))} />}
      <Err>{err}</Err>
      {person && <Btn type="submit" busy={busy}>Open my work</Btn>}
      {page.people.length > 0 && <p className="sub" style={{ margin: 0 }}>Your name is not here? Ask your manager to set your PIN.</p>}
    </form>
  );
}

function Work({ base, me, team, onLock }: { base: string; me: ShopPass; team: string; onLock: (why?: string) => void }) {
  const [rows, setRows] = useState<FloorStep[]>(), [err, setErr] = useState<string>(), [lost, setLost] = useState(false);
  const by = { employeeId: me.id, pass: me.pass };
  const fail = useCallback((e: unknown) => { const m = errMsg(e); if (m === SHOP_PASS_OVER) onLock("Enter your PIN again to go on."); else if (e instanceof ApiError && e.status === 404) onLock(); else setErr(m); }, [onLock]);
  const asked = useRef(0);
  // Only the newest answer counts: a slow one must not bring back how it was before Start was pressed.
  const load = useCallback(async () => { const n = ++asked.current; try { const r = await api<FloorStep[]>(`${base}/work`, { body: { employeeId: me.id, pass: me.pass } }); if (n === asked.current) { setRows(r); setLost(false); } } catch (e) { if (n !== asked.current) return; if (e instanceof ApiError) fail(e); else setLost(true); } }, [base, me, fail]);
  useEffect(() => { void load(); }, [load]);
  useLive(load, 5);
  useEffect(() => {
    let last = Date.now();
    const seen = () => { if (Date.now() - last > IDLE_MIN * 60_000) onLock(); last = Date.now(); }, t = setInterval(() => { if (Date.now() - last > IDLE_MIN * 60_000) onLock(); }, 10000);
    window.addEventListener("pointerdown", seen); window.addEventListener("keydown", seen);
    return () => { clearInterval(t); window.removeEventListener("pointerdown", seen); window.removeEventListener("keydown", seen); };
  }, [onLock]);
  const act = async (o: FloorStep, what: "start" | "pause" | "done" | "read", more: object = {}) => { setErr(undefined); await api(`${base}/steps/${o.id}/${what}`, { body: { ...by, ...more } }); await load(); };
  const open = (rows ?? []).filter((o) => o.status !== "done").sort((a, b) => RANK[a.status] - RANK[b.status]), done = usePages((rows ?? []).filter((o) => o.status === "done").sort((a, b) => (b.doneAt ?? "").localeCompare(a.doneAt ?? "")), 3);
  return (
    <>
      <header className="sf-me"><Avatar name={me.name} /><span><h1>{me.name}</h1><span className="sub">{team}</span></span><Btn kind="secondary" onClick={() => onLock()}>Lock</Btn></header>
      <Err>{err}</Err>
      {lost && <p className="warnbox" role="status" style={{ margin: 0 }}>No internet. New work shows here when it is back.</p>}
      {rows && open.length === 0 && <p className="sf-none">You have no work right now</p>}
      <div className="sf-cards">{open.map((o) => <Step key={o.id} o={o} me={me} act={act} fail={fail} onError={setErr} file={(id) => api(`${base}/files/${id}`, { body: by })} />)}</div>
      {done.total > 0 && <div className="sf-done"><span className="sub">Finished by you</span>{done.rows.map((o) => <div key={o.id}><span><b>{o.item}</b><span className="sub">{o.name} · {o.planNumber}{o.rejectQty > 0 ? ` · ${o.rejectQty} rejected` : ""}</span></span><b>{o.doneQty ?? o.inQty} {o.unit}</b></div>)}<MiniPager p={done} label="More finished work" /></div>}
      <p className="sub" style={{ margin: 0 }}>One step runs at a time: starting another pauses the one before. Press Lock when you leave. The page also locks after {IDLE_MIN} minutes without use.</p>
    </>
  );
}

type Act = (o: FloorStep, what: "start" | "pause" | "done" | "read", more?: object) => Promise<void>;
function Step({ o, me, act, fail, onError, file }: { o: FloorStep; me: ShopPass; act: Act; fail: (e: unknown) => void; onError: (m?: string) => void; file: (id: string) => Promise<{ name: string; mime: string; data: string }> }) {
  const [busy, setBusy] = useState(false), [finish, setFinish] = useState(false), [read, setRead] = useState(false);
  const told = !!o.instructions || o.files.length > 0 || o.unread;
  const late = !!o.dueDate && o.dueDate < todayIso(), doing = o.status === "in_progress", other = doing && !!o.workerId && o.workerId !== me.id;
  const go = async (what: "start" | "pause" | "read") => { setBusy(true); try { await act(o, what); } catch (e) { fail(e); } finally { setBusy(false); } };
  return (
    <article className={`sf-card ${o.status}`}>
      <div className="sf-top"><b>{o.item}</b><span className="sf-qty">{o.inQty} <small>{o.unit}</small></span></div>
      <div className="sf-meta"><Chip tone={STEP_TONE[o.status]}>{stepLabel(o)}</Chip><span>{o.name}, step {o.seq} of {o.steps}</span><span>{o.planNumber}</span></div>
      {o.dueDate && <span className={late ? "sub late" : "sub"}>{late ? "Late, was due" : "Needed by"} {dm(o.dueDate)}</span>}
      {told && <div className="sf-note"><b>{o.unread ? "Your manager changed this" : "Read this first"}</b>{o.instructions && <p>{o.instructions}</p>}{o.files.length > 0 && <FileLinks files={o.files} load={file} onError={onError} />}</div>}
      {o.uses.length > 0 && <ul className="sf-uses" aria-label="Material">{o.uses.map((u, i) => <li key={i}><span>{u.name}</span><b>{u.qty} {u.unit}</b></li>)}</ul>}
      {o.short.length > 0 && <span className="sub late">Not enough in stock: {o.short.join(", ")}</span>}
      {(doing || (o.status === "ready" && o.minutes > 0)) && <span className="sub">{other && `${o.worker} · `}<StepTime w={o} /></span>}
      {o.status === "waiting" ? <span className="sub">Opens when step {o.seq - 1} is finished</span> : (
        <div className="sf-btns">
          {o.status === "ready" && <Btn busy={busy} onClick={() => (told ? setRead(true) : void go("start"))}>Start</Btn>}
          {doing && !other && o.unread && <Btn onClick={() => setRead(true)}>Read the change</Btn>}
          {doing && !o.runningSince && (other || !o.unread) && <Btn busy={busy} onClick={() => (told && other ? setRead(true) : void go("start"))}>Carry on</Btn>}
          {doing && !other && !o.unread && <Btn kind={o.runningSince ? "primary" : "secondary"} onClick={() => setFinish(true)}>Finish</Btn>}
          {doing && o.runningSince && <Btn kind="secondary" busy={busy} onClick={() => void go("pause")}>Pause</Btn>}
        </div>
      )}
      {read && (
        <Modal title={o.unread && !other ? `Changed for ${o.name}` : `Before you start ${o.name}`} onClose={() => setRead(false)} footer={<><Btn kind="secondary" onClick={() => setRead(false)}>Not now</Btn><Btn busy={busy} onClick={() => void go(o.unread && !other ? "read" : "start").then(() => setRead(false))}>{o.unread && !other ? "I have read it" : "I have read it, start"}</Btn></>}>
          <p className="sub" style={{ margin: 0 }}>{o.item} · {o.inQty} {o.unit} · {o.planNumber}</p>
          {o.instructions ? <p className="sf-read">{o.instructions}</p> : o.unread && <p className="sf-read">The earlier instruction was taken away.</p>}
          {o.files.length > 0 && <FileLinks files={o.files} load={file} onError={onError} />}
        </Modal>
      )}
      {finish && <Finish o={o} act={act} onClose={() => setFinish(false)} fail={fail} />}
    </article>
  );
}

function Finish({ o, act, onClose, fail }: { o: FloorStep; act: Act; onClose: () => void; fail: (e: unknown) => void }) {
  const [good, setGood] = useState(String(o.inQty)), [note, setNote] = useState(""), [err, setErr] = useState<string>(), [busy, setBusy] = useState(false);
  const save = async () => {
    const bad = goodErr(good, o.inQty, o.unit);
    if (bad) return setErr(bad);
    setBusy(true); setErr(undefined);
    try { await act(o, "done", { goodQty: Number(good), note: note.trim() }); onClose(); } catch (e) { if (errMsg(e) === SHOP_PASS_OVER) return fail(e); setErr(errMsg(e)); setBusy(false); }
  };
  return (
    <Modal title={`Finish ${o.name}`} onClose={onClose} footer={<><Btn kind="secondary" onClick={onClose}>Not yet</Btn><Btn busy={busy} onClick={() => void save()}>Finish</Btn></>}>
      <Input label={`How many are good? (${o.unit})`} type="number" min={0} max={o.inQty} step={wholeUnit(o.unit) ? 1 : "any"} inputMode="decimal" autoFocus value={good} onChange={(e) => setGood(e.target.value)} hint={goodHint(good, o.inQty, o.unit)} />
      {good.trim() && Number(good) === 0 && <p className="warnbox" role="note" style={{ margin: 0 }}>{ALL_BAD}</p>}
      <Input label="Note (optional)" value={note} maxLength={300} placeholder="Why some were rejected" onChange={(e) => setNote(e.target.value)} />
      <Err>{err}</Err>
    </Modal>
  );
}
