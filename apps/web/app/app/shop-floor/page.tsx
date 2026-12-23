"use client";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useState } from "react";
import type { ShopPass, StepPerson, WorkOrderRow } from "@dhagabook/shared";
import { Avatar, Btn, Card, Chip, Empty, Input, Kpi, PageHead } from "../../components/ds";
import { production } from "../../lib/ext-api";
import { todayIso } from "../../lib/dates";
import { useSession } from "../session";
import { Err, Modal, dm, errMsg, useLoad } from "../_ext/ui";
import { STEP_TONE, StepButtons, StepNote, StepTime, stepLabel } from "../production-plan/step-work";
import { PeopleDialog } from "../work-centers/people";

const RANK = { in_progress: 0, ready: 1, waiting: 2, done: 3 } as const;
const hm = (iso: string | null) => (iso ? new Date(iso).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" }) : "");
/** The page locks itself when nobody has touched it for this long, so the next person cannot work under this name. */
const IDLE_MIN = 15;
/** Kept while the app is open, not after it is closed or reloaded. */
let opened: ShopPass | undefined;
type Column = { id: string; name: string; staff: StepPerson[]; orders: WorkOrderRow[] };

/** The board of the work: one column per section, what is being done now at the top. The login of a worker shows only their own section. */
export default function ShopFloor() {
  const s = useSession(), router = useRouter();
  const { data, error, reload } = useLoad(() => production.shopFloor(s.team.id), [s.team.id]);
  const [err, setErr] = useState<string>(), [people, setPeople] = useState<{ id: string; name: string }>();
  useEffect(() => { const t = setInterval(() => void reload(), 30000); return () => clearInterval(t); }, [reload]);
  const [me, setMeState] = useState<ShopPass | undefined>(() => opened), [asking, setAsking] = useState(false);
  const setMe = (x?: ShopPass) => { opened = x; setMeState(x); setErr(undefined); };
  useEffect(() => {
    if (!me) return;
    let last = Date.now();
    const seen = () => { last = Date.now(); }, t = setInterval(() => { if (Date.now() - last > IDLE_MIN * 60_000) { opened = undefined; setMeState(undefined); } }, 10000);
    window.addEventListener("pointerdown", seen); window.addEventListener("keydown", seen);
    return () => { clearInterval(t); window.removeEventListener("pointerdown", seen); window.removeEventListener("keydown", seen); };
  }, [me]);
  const over = () => { setMe(undefined); setAsking(true); };
  const orders = data?.orders ?? [], mine = data?.mine ?? null, n = (f: (o: WorkOrderRow) => boolean) => orders.filter(f).length;
  const known = new Set(data?.centers.map((c) => c.id)), loose = orders.filter((o) => !o.workCenterId || !known.has(o.workCenterId));
  const cols: Column[] = [...(data?.centers ?? []).map((c) => ({ id: c.id, name: c.name, staff: c.staff, orders: orders.filter((o) => o.workCenterId === c.id) })), ...(loose.length ? [{ id: "", name: "No section", staff: [], orders: loose }] : [])];
  const manage = s.can("hr", "edit");
  // The work of whoever entered their PIN: given to them, or for their section and not given to anyone.
  const isMine = (o: WorkOrderRow) => { if (!me) return false; if (o.status === "done") return o.workerId === me.id; if (o.assignedId) return o.assignedId === me.id; const staff = data?.centers.find((c) => c.id === o.workCenterId)?.staff ?? []; return staff.length ? staff.some((p) => p.id === me.id) : true; };
  return (
    <>
      <PageHead title={mine ? cols[0]?.name ?? "Shop floor" : "Shop floor"} sub={mine ? "What your section has to do now" : "What each section is doing now, and what comes next"}
        primary={{ label: "New production", onClick: () => router.push("/app/production-plan/new"), hidden: !!mine || !s.can("production", "create") }} />
      <Err>{error ?? err}</Err>
      {data && cols.length > 0 && (me
        ? <div className="sf-me"><Avatar name={me.name} /><span><b>{me.name}</b><span className="sub">No PIN needed now. Lock it when you leave; it also locks after {IDLE_MIN} minutes without use.</span></span><Btn kind="secondary" onClick={() => setMe(undefined)}>Lock</Btn></div>
        : <div className="sf-me"><span><b>Here to work?</b><span className="sub">Enter your PIN once, then start and finish your steps without it.</span></span><Btn onClick={() => setAsking(true)}>Open my work</Btn></div>)}
      {data && cols.length > 0 && !me && <div className="kpis">
        <Kpi tone="yellow" label="Doing now" value={n((o) => o.status === "in_progress")} note="steps" />
        <Kpi tone="blue" label="Ready to start" value={n((o) => o.status === "ready")} note="steps" />
        <Kpi tone="purple" label="Waiting" value={n((o) => o.status === "waiting")} note="for an earlier step" />
        <Kpi tone="green" label="Done" value={n((o) => o.status === "done")} note="in the last 2 days" />
      </div>}
      {!data && !error ? <Card><Empty>Loading…</Empty></Card> : data && cols.length === 0 ? (
        <Card title="Set up your shop floor">
          <ol className="sf-setup"><li>Add your sections, like Cutting and Dyeing, and the people who work in each, in <Link href="/app/work-centers" className="lnk">Work centers</Link>.</li><li>Make a <Link href="/app/production-plan/new" className="lnk">production order</Link> and add its steps.</li><li>The steps show here. Each person starts and finishes their own with a PIN.</li></ol>
        </Card>
      ) : me ? (
        <div className="sf-board"><Section c={{ id: "", name: "My work", staff: [], orders: orders.filter(isMine) }} wide me={me} onOver={over} onChange={reload} onError={setErr} /></div>
      ) : (
        <div className="sf-board">{cols.map((c) => <Section key={c.id || "none"} c={c} wide={cols.length === 1} onPeople={manage && c.id ? () => setPeople({ id: c.id, name: c.name }) : undefined} onChange={reload} onError={setErr} />)}</div>
      )}
      {asking && <OpenDialog mine={mine} onClose={() => setAsking(false)} onOpen={(x) => { setMe(x); setAsking(false); void reload(); }} />}
      {people && <PeopleDialog center={people} onClose={() => { setPeople(undefined); void reload(); }} />}
    </>
  );
}

/** Who has come to work, and their PIN: once, for all their steps. */
function OpenDialog({ mine, onClose, onOpen }: { mine: string | null; onClose: () => void; onOpen: (x: ShopPass) => void }) {
  const s = useSession(), { data, error } = useLoad(() => production.shopPeople(s.team.id), [s.team.id]);
  const [who, setWho] = useState<string>(), [pin, setPin] = useState(""), [err, setErr] = useState<string>(), [busy, setBusy] = useState(false);
  const list = [...(data ?? [])].sort((a, b) => Number(b.workCenterId === mine) - Number(a.workCenterId === mine)), person = list.find((p) => p.id === who);
  const open = async () => {
    if (!person) return setErr("Choose your name.");
    if (!/^\d{4,6}$/.test(pin)) return setErr("Enter your PIN.");
    setBusy(true); setErr(undefined);
    try { onOpen(await production.openShop(s.team.id, person.id, pin)); } catch (e) { setErr(errMsg(e)); setPin(""); setBusy(false); }
  };
  return (
    <Modal title="Open my work" onClose={onClose} footer={<><Btn kind="secondary" onClick={onClose}>Not now</Btn><Btn busy={busy} disabled={!person?.hasPin} onClick={() => void open()}>Open</Btn></>}>
      {data && list.length === 0 && <p className="warnbox" role="note" style={{ margin: 0 }}>There are no employees yet. Add them in <Link href="/app/work-centers" className="lnk">Work centers</Link>.</p>}
      <div role="radiogroup" aria-label="Your name" className="sf-who">
        {list.map((p) => <button key={p.id} type="button" role="radio" aria-checked={p.id === who} className={p.id === who ? "on" : undefined} onClick={() => { setWho(p.id); setPin(""); setErr(undefined); }}><Avatar name={p.name} /><span><b>{p.name}</b>{!p.hasPin && <span className="sub">No PIN yet</span>}</span></button>)}
      </div>
      {person && !person.hasPin && <p className="warnbox" role="note" style={{ margin: 0 }}>{person.name} has no PIN. A manager can set it in <Link href="/app/work-centers" className="lnk">Work centers</Link>.</p>}
      {person?.hasPin && <Input key={who} label={`PIN of ${person.name}`} type="password" inputMode="numeric" autoComplete="off" maxLength={6} autoFocus value={pin} onChange={(e) => setPin(e.target.value.replace(/\D/g, ""))} onKeyDown={(e) => { if (e.key === "Enter" && !busy) void open(); }} />}
      <Err>{err ?? error}</Err>
    </Modal>
  );
}

function Section({ c, wide, me, onOver, onPeople, onChange, onError }: { c: Column; wide: boolean; me?: ShopPass; onOver?: () => void; onPeople?: () => void; onChange: () => Promise<unknown>; onError: (m?: string) => void }) {
  const [all, setAll] = useState(false);
  const open = c.orders.filter((o) => o.status !== "done").sort((a, b) => RANK[a.status] - RANK[b.status]), done = c.orders.filter((o) => o.status === "done").sort((a, b) => (b.doneAt ?? "").localeCompare(a.doneAt ?? ""));
  return (
    <section className={`sf-col${wide ? " wide" : ""}`} aria-label={c.name}>
      <header>
        <h2>{c.name}</h2><span className="sf-n">{open.length}</span>
        {c.staff.length > 0 && <span className="sf-staff" title={c.staff.map((p) => p.name).join(", ")}>{c.staff.slice(0, 3).map((p) => <Avatar key={p.id} name={p.name} />)}{c.staff.length > 3 && <span className="sub">+{c.staff.length - 3}</span>}</span>}
        {onPeople && <button type="button" className="lnk" onClick={onPeople}>{c.staff.length ? "People" : "Add people"}</button>}
      </header>
      {open.length === 0 && <p className="sf-none">Nothing to do right now</p>}
      <div className="sf-cards">{open.map((o) => <StepCard key={o.id} o={o} section={c.name} me={me} onOver={onOver} onChange={onChange} onError={onError} />)}</div>
      {done.length > 0 && (
        <div className="sf-done">
          <span className="sub">Finished</span>
          {(all ? done : done.slice(0, 3)).map((o) => <div key={o.id}><span><Link href={`/app/production-plan/${o.planId}`}>{o.item}</Link><span className="sub">{o.planNumber} · {hm(o.doneAt)}{o.doneBy ? ` · ${o.doneBy}` : ""}{o.rejectQty > 0 ? ` · ${o.rejectQty} rejected` : ""}</span></span><b>{o.doneQty ?? o.inQty} {o.unit}</b></div>)}
          {done.length > 3 && <Btn kind="secondary" onClick={() => setAll(!all)}>{all ? "Show less" : `Show all ${done.length}`}</Btn>}
        </div>
      )}
    </section>
  );
}

function StepCard({ o, section, me, onOver, onChange, onError }: { o: WorkOrderRow; section: string; me?: ShopPass; onOver?: () => void; onChange: () => Promise<unknown>; onError: (m?: string) => void }) {
  const late = !!o.dueDate && o.dueDate < todayIso();
  return (
    <article className={`sf-card ${o.status}`}>
      <div className="sf-top"><b>{o.item}</b><span className="sf-qty">{o.inQty} <small>{o.unit}</small></span></div>
      <div className="sf-meta"><Chip tone={STEP_TONE[o.status]}>{stepLabel(o)}</Chip><span>{o.name.toLowerCase() === section.toLowerCase() ? "Step" : `${o.name}, step`} {o.seq} of {o.steps}</span><Link href={`/app/production-plan/${o.planId}`}>{o.planNumber}</Link></div>
      {(o.orderNumber || o.dueDate) && <span className={late ? "sub late" : "sub"}>{[o.orderNumber && `For ${o.orderNumber}${o.customer ? `, ${o.customer}` : ""}`, o.dueDate && `${late ? "Late, was due" : "Needed by"} ${dm(o.dueDate)}`].filter(Boolean).join(" · ")}</span>}
      {o.uses.length > 0 && <ul className="sf-uses" aria-label="Material">{o.uses.map((u, i) => <li key={i}><span>{u.name}</span><b>{u.qty} {u.unit}</b></li>)}</ul>}
      <StepNote w={o} />
      {o.assigned && !me && o.status !== "in_progress" && <div className="sf-now"><Avatar name={o.assigned} /><span><b>{o.assigned}</b><span className="sub">will do it</span></span></div>}
      {o.short.length > 0 && <span className="sub late">Not enough in stock: {o.short.join(", ")}</span>}
      {o.status === "in_progress" && <div className="sf-now">{o.worker && <Avatar name={o.worker} />}<span>{o.worker && <b>{o.worker}</b>}<span className="sub"><StepTime w={o} /></span></span></div>}
      {o.status === "ready" && o.minutes > 0 && <span className="sub"><StepTime w={o} /></span>}
      {o.status === "waiting" ? <span className="sub">Opens when step {o.seq - 1} is finished</span> : <StepButtons w={o} me={me} onOver={onOver} onChange={onChange} onError={onError} />}
    </article>
  );
}
