"use client";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useState } from "react";
import type { ShopFloor as Floor, StepPerson, WorkOrderRow } from "@dhagabook/shared";
import { Avatar, Card, Chip, Empty, Kpi, PageHead, Tbl } from "../../components/ds";
import { MiniPager, usePages } from "../../components/mini-pager";
import { production } from "../../lib/ext-api";
import { useLive } from "../../lib/live";
import { todayIso } from "../../lib/dates";
import { useSession } from "../session";
import { Err, dm, useLoad } from "../_ext/ui";
import { FloorBar } from "./floor-link";
import { OutsideButtons, OutsideJobs } from "../production-plan/outside";
import { STEP_TONE, StepButtons, StepEdit, StepNote, StepTime, stepLabel } from "../production-plan/step-work";
import { PeopleDialog } from "../work-centers/people";

const RANK = { in_progress: 0, ready: 1, waiting: 2, done: 3 } as const;
const when = (iso: string | null) => {
  if (!iso) return "—";
  const d = new Date(iso), days = Math.round((new Date().setHours(0, 0, 0, 0) - new Date(iso).setHours(0, 0, 0, 0)) / 86_400_000);
  return `${days === 0 ? "Today" : days === 1 ? "Yesterday" : d.toLocaleDateString("en-IN", { day: "2-digit", month: "short" })}, ${d.toLocaleTimeString("en-IN", { hour: "numeric", minute: "2-digit" })}`;
};
const OUT = "outside";
type Column = { id: string; name: string; staff: StepPerson[]; orders: WorkOrderRow[] };

/** The board of the work: one column per section, what is being done now at the top. The login of a worker shows only their own section. */
export default function ShopFloor() {
  const s = useSession(), router = useRouter();
  const { data, error, reload } = useLoad(() => production.shopFloor(s.team.id), [s.team.id]);
  const [err, setErr] = useState<string>(), [people, setPeople] = useState<{ id: string; name: string }>();
  useLive(reload, 5);
  const orders = data?.orders ?? [], mine = data?.mine ?? null, n = (f: (o: WorkOrderRow) => boolean) => orders.filter(f).length;
  const known = new Set(data?.centers.map((c) => c.id)), away = orders.filter((o) => o.outside), loose = orders.filter((o) => !o.outside && (!o.workCenterId || !known.has(o.workCenterId)));
  const cols: Column[] = [...(data?.centers ?? []).map((c) => ({ id: c.id, name: c.name, staff: c.staff, orders: orders.filter((o) => o.workCenterId === c.id) })), ...(loose.length ? [{ id: "", name: "No section", staff: [], orders: loose }] : []), ...(away.length ? [{ id: OUT, name: "Outside (job work)", staff: [], orders: away }] : [])];
  const manage = s.can("hr", "edit");
  return (
    <>
      <PageHead title={mine ? cols[0]?.name ?? "Shop floor" : "Shop floor"} sub={mine ? "What your section has to do now" : "Who is doing what now, and what comes next. It updates by itself."}
        primary={{ label: "New production", onClick: () => router.push("/app/production-plan/new"), hidden: !!mine || !s.can("production", "create") }} />
      <Err>{error ?? err}</Err>
      {s.can("team", "create") && <FloorBar />}
      {data && cols.length > 0 && <div className="kpis">
        <Kpi tone="yellow" label="Doing now" value={n((o) => o.status === "in_progress")} note="steps" />
        <Kpi tone="blue" label="Ready to start" value={n((o) => o.status === "ready")} note="steps" />
        <Kpi tone="purple" label="Waiting" value={n((o) => o.status === "waiting")} note="for an earlier step" />
        <Kpi tone="green" label="Done" value={n((o) => o.status === "done")} note="in the last 2 days" />
      </div>}
      {!data && !error ? <Card><Empty>Loading…</Empty></Card> : data && cols.length === 0 ? (
        <Card title="Set up your shop floor">
          <ol className="sf-setup"><li>Add your sections, like Cutting and Dyeing, and the people who work in each, in <Link href="/app/work-centers" className="lnk">Work centers</Link>.</li><li>Make a <Link href="/app/production-plan/new" className="lnk">production order</Link> and add its steps.</li><li>The steps show here. Your workers start and finish them from their own page: make its link above and send it to them.</li></ol>
        </Card>
      ) : (
        <>{!mine && <NoSteps rows={data?.noSteps ?? []} />}<div className="sf-board">{cols.map((c) => <Section key={c.id || "none"} c={c} wide={cols.length === 1} work={!!mine} away={data?.away ?? []} onPeople={manage && c.id && c.id !== OUT ? () => setPeople({ id: c.id, name: c.name }) : undefined} onChange={reload} onError={setErr} />)}</div></>
      )}
      <Finished rows={orders} />
      {people && <PeopleDialog center={people} onClose={() => { setPeople(undefined); void reload(); }} />}
    </>
  );
}

/** Attendance that does not fit with work running under someone's name. */
const AWAY: Partial<Record<Floor["away"][number]["today"], string>> = { absent: "is marked absent today", leave: "is on leave today", left: "has punched out", not_in: "has not punched in today" };

/** Orders no worker can see yet, because they have no steps. */
function NoSteps({ rows }: { rows: Floor["noSteps"] }) {
  const s = useSession(), pages = usePages(rows, 3);
  if (!pages.total) return null;
  return (
    <Card title="Steps not added yet" sub="Workers cannot see these orders until you add their steps">
      <div className="sf-done">{pages.rows.map((o) => <div key={o.id}><span><Link href={`/app/production-plan/${o.id}`}>{o.item}</Link><span className="sub">{o.number} · {o.qty} {o.unit}{o.dueDate ? ` · needed by ${dm(o.dueDate)}` : ""}</span></span>{o.started ? <span className="sub">Started without steps</span> : s.can("production", "edit") && <Link href={`/app/production-plan/${o.id}/edit`} className="btn secondary">Add steps</Link>}</div>)}</div>
      <MiniPager p={pages} label="More orders without steps" />
    </Card>
  );
}

/** What was finished in the last two days, in one list under the board, newest first. */
function Finished({ rows }: { rows: WorkOrderRow[] }) {
  const pages = usePages(rows.filter((o) => o.status === "done").sort((a, b) => (b.doneAt ?? "").localeCompare(a.doneAt ?? "")), 5);
  if (!pages.total) return null;
  return (
    <Card title="Finished" sub="In the last 2 days, newest first">
      <div className="sf-wide"><Tbl min={620} head={[{ label: "Product" }, { label: "Order" }, { label: "Step" }, { label: "Done by" }, { label: "When" }, { label: "Good", right: true }, { label: "Rejected", right: true }]}>
        {pages.rows.map((o) => <tr key={o.id}><td className="b">{o.item}</td><td><Link href={`/app/production-plan/${o.planId}`}>{o.planNumber}</Link></td><td>{o.name}</td><td>{o.doneBy || "—"}</td><td>{when(o.doneAt)}</td><td className="r">{o.doneQty ?? o.inQty} {o.unit}</td><td className={o.rejectQty > 0 ? "r late" : "r"}>{o.rejectQty > 0 ? `${o.rejectQty} ${o.unit}` : "—"}</td></tr>)}
      </Tbl></div>
      <div className="sf-done sf-narrow">{pages.rows.map((o) => <div key={o.id}><span><Link href={`/app/production-plan/${o.planId}`}>{o.item}</Link><span className="sub">{o.name} · {o.planNumber}{o.doneBy ? ` · ${o.doneBy}` : ""}</span><span className="sub">{when(o.doneAt)}{o.rejectQty > 0 && <> · <span className="late">{o.rejectQty} rejected</span></>}</span></span><b>{o.doneQty ?? o.inQty} {o.unit}</b></div>)}</div>
      <MiniPager p={pages} label="More finished work" />
    </Card>
  );
}

/** `work`: the login of a worker, who starts and finishes here. Everyone else only looks on. */
function Section({ c, wide, work, away, onPeople, onChange, onError }: { c: Column; wide: boolean; work: boolean; away: Floor["away"]; onPeople?: () => void; onChange: () => Promise<unknown>; onError: (m?: string) => void }) {
  const open = c.orders.filter((o) => o.status !== "done").sort((a, b) => RANK[a.status] - RANK[b.status]), pages = usePages(open, wide ? 6 : 3), count = (st: string) => open.filter((o) => o.status === st).length;
  return (
    <section className={`sf-col${wide ? " wide" : ""}`} aria-label={c.name}>
      <header>
        <h2>{c.name}</h2><span className="sf-n">{open.length}</span>
        {c.staff.length > 0 && <span className="sf-staff" title={c.staff.map((p) => p.name).join(", ")}>{c.staff.slice(0, 3).map((p) => <Avatar key={p.id} name={p.name} />)}{c.staff.length > 3 && <span className="sub">+{c.staff.length - 3}</span>}</span>}
        {onPeople && <button type="button" className="lnk" onClick={onPeople}>{c.staff.length ? "People" : "Add people"}</button>}
      </header>
      {open.length === 0 && <p className="sf-none">Nothing to do right now</p>}
      {work ? <div className="sf-cards">{pages.rows.map((o) => <StepCard key={o.id} o={o} section={c.name} onChange={onChange} onError={onError} />)}</div> : GROUPS.map((g) => {
        const list = pages.rows.filter((o) => o.status === g.status);
        return list.length > 0 && <div key={g.status} className="sf-group"><h3>{g.label}<span>{count(g.status)}</span></h3><div>{list.map((o) => <WatchRow key={o.id} o={o} section={c.name} staff={c.staff} away={away.find((a) => a.id === o.workerId)?.today} onChange={onChange} onError={onError} />)}</div></div>;
      })}
      <MiniPager p={pages} label={`More in ${c.name}`} />
    </section>
  );
}

const GROUPS = [{ status: "in_progress", label: "Working now" }, { status: "ready", label: "Not started yet" }, { status: "waiting", label: "Coming later" }] as const;

/** How far a step is: the time worked against the time it should take. */
function Progress({ o }: { o: WorkOrderRow }) {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => { if (!o.runningSince) return; const t = setInterval(() => setNow(Date.now()), 15000); return () => clearInterval(t); }, [o.runningSince]);
  if (!(o.minutes > 0)) return null;
  const part = (o.workedSec + (o.runningSince ? Math.max(0, (now - new Date(o.runningSince).getTime()) / 1000) : 0)) / (o.minutes * 60), pct = Math.min(100, Math.round(part * 100));
  return <div className={`sf-bar${part > 1 ? " over" : ""}`} role="progressbar" aria-label="Time used" aria-valuenow={pct} aria-valuemin={0} aria-valuemax={100}><i style={{ width: `${pct}%` }} /></div>;
}

/** One step for the owner to look at: who, how long, what is in the way. The work itself is started on the worker page. */
function WatchRow({ o, section, staff, away, onChange, onError }: { o: WorkOrderRow; section: string; staff: StepPerson[]; away?: Floor["away"][number]["today"]; onChange: () => Promise<unknown>; onError: (m?: string) => void }) {
  const s = useSession(), [edit, setEdit] = useState(false), late = !!o.dueDate && o.dueDate < todayIso(), doing = o.status === "in_progress", told = !!o.instructions || o.files.length > 0;
  return (
    <article className={`sf-row ${o.status}`}>
      <div className="sf-top"><b>{o.item}</b><span className="sf-qty">{o.inQty} <small>{o.unit}</small></span></div>
      <span className="sub"><Link href={`/app/production-plan/${o.planId}`}>{o.planNumber}</Link> · {o.name.toLowerCase() === section.toLowerCase() ? "step" : `${o.name}, step`} {o.seq} of {o.steps}{o.customer ? ` · ${o.customer}` : ""}{o.dueDate && <> · <span className={late ? "late" : undefined}>{late ? "late, was due" : "needed by"} {dm(o.dueDate)}</span></>}</span>
      {o.outside && <OutsideJobs w={o} />}
      {doing && !o.outside && <><div className="sf-now">{o.worker && <Avatar name={o.worker} />}<span><b>{o.worker || "Someone"}</b><span className="sub"><StepTime w={o} /></span></span>{!o.runningSince && <Chip tone="grey">Paused</Chip>}</div><Progress o={o} />{o.runningSince && away && AWAY[away] && <span className="sub late">{o.worker} {AWAY[away]}, but this work is running</span>}</>}
      {o.status === "ready" && <span className="sub">{o.outside ? <>To be sent{o.jobParty && <> to <b>{o.jobParty}</b></>}</> : o.assigned ? <>Waiting for <b>{o.assigned}</b> to start</> : staff.length ? <>Waiting for {staff.slice(0, 3).map((p) => p.name).join(" or ")}{staff.length > 3 ? " or others" : ""} to start</> : <span className="late">Nobody is in this section yet</span>}</span>}
      {o.status === "waiting" && <span className="sub">After step {o.seq - 1}{o.assigned ? `, by ${o.assigned}` : ""}</span>}
      {o.short.length > 0 && <span className="sub late">Not enough in stock: {o.short.join(", ")}</span>}
      <StepNote w={o} />
      {s.can("production", "edit") && <div className="sf-links"><button type="button" className="lnk" onClick={() => setEdit(true)}>{told || o.outside ? "Change instruction or person" : "Add instruction"}</button>{o.outside ? <OutsideButtons w={o} onChange={onChange} onError={onError} /> : doing && <StepButtons w={o} watch onChange={onChange} onError={onError} />}</div>}
      {edit && <StepEdit w={o} onClose={() => setEdit(false)} onDone={async () => { setEdit(false); await onChange(); }} />}
    </article>
  );
}

/** One step for the login of a worker, who starts and finishes it here. */
function StepCard({ o, section, onChange, onError }: { o: WorkOrderRow; section: string; onChange: () => Promise<unknown>; onError: (m?: string) => void }) {
  const late = !!o.dueDate && o.dueDate < todayIso();
  return (
    <article className={`sf-card ${o.status}`}>
      <div className="sf-top"><b>{o.item}</b><span className="sf-qty">{o.inQty} <small>{o.unit}</small></span></div>
      <div className="sf-meta"><Chip tone={STEP_TONE[o.status]}>{stepLabel(o)}</Chip><span>{o.name.toLowerCase() === section.toLowerCase() ? "Step" : `${o.name}, step`} {o.seq} of {o.steps}</span><Link href={`/app/production-plan/${o.planId}`}>{o.planNumber}</Link></div>
      {(o.orderNumber || o.dueDate) && <span className={late ? "sub late" : "sub"}>{[o.orderNumber && `For ${o.orderNumber}${o.customer ? `, ${o.customer}` : ""}`, o.dueDate && `${late ? "Late, was due" : "Needed by"} ${dm(o.dueDate)}`].filter(Boolean).join(" · ")}</span>}
      {o.uses.length > 0 && <ul className="sf-uses" aria-label="Material">{o.uses.map((u, i) => <li key={i}><span>{u.name}</span><b>{u.qty} {u.unit}</b></li>)}</ul>}
      <StepNote w={o} />
      {o.assigned && o.status !== "in_progress" && <div className="sf-now"><Avatar name={o.assigned} /><span><b>{o.assigned}</b><span className="sub">will do it</span></span></div>}
      {o.short.length > 0 && <span className="sub late">Not enough in stock: {o.short.join(", ")}</span>}
      {o.status === "in_progress" && <div className="sf-now">{o.worker && <Avatar name={o.worker} />}<span>{o.worker && <b>{o.worker}</b>}<span className="sub"><StepTime w={o} /></span></span></div>}
      {o.status === "ready" && o.minutes > 0 && <span className="sub"><StepTime w={o} /></span>}
      {o.status === "waiting" ? <span className="sub">Opens when step {o.seq - 1} is finished</span> : <StepButtons w={o} onChange={onChange} onError={onError} />}
    </article>
  );
}
