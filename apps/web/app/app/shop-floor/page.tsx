"use client";
import Link from "next/link";
import { useEffect, useMemo, useState } from "react";
import type { WorkOrderRow } from "@dhagabook/shared";
import { Btn, Card, Chip, Empty, PageHead, TabsBar } from "../../components/ds";
import { production } from "../../lib/ext-api";
import { todayIso } from "../../lib/dates";
import { useSession } from "../session";
import { Err, dm, errMsg, useLoad } from "../_ext/ui";

type View = "todo" | "waiting" | "done";
const hm = (iso: string | null) => (iso ? new Date(iso).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" }) : "");

/** What each section has to do now. A worker of one section sees only its orders; the owner sees them all, one tab per section. */
export default function ShopFloor() {
  const s = useSession();
  const { data, error, reload } = useLoad(() => production.shopFloor(s.team.id), [s.team.id]);
  const [center, setCenter] = useState("all"), [view, setView] = useState<View>("todo"), [busy, setBusy] = useState<string | null>(null), [err, setErr] = useState<string>();
  useEffect(() => { const t = setInterval(() => void reload(), 30000); return () => clearInterval(t); }, [reload]);
  const orders = useMemo(() => data?.orders ?? [], [data]);
  const mine = data?.mine ?? null, centers = data?.centers ?? [];
  const inView = (o: WorkOrderRow, v: View) => (v === "todo" ? o.status === "ready" || o.status === "in_progress" : v === "waiting" ? o.status === "waiting" : o.status === "done");
  const here = orders.filter((o) => center === "all" || o.workCenterId === center || (center === "none" && !o.workCenterId));
  const shown = here.filter((o) => inView(o, view));
  const count = (v: View) => here.filter((o) => inView(o, v)).length;
  const act = async (o: WorkOrderRow, what: "start" | "done") => {
    setBusy(o.id); setErr(undefined);
    try { await (what === "start" ? production.startWork(s.team.id, o.id) : production.doneWork(s.team.id, o.id)); await reload(); } catch (e) { setErr(errMsg(e)); } finally { setBusy(null); }
  };
  const can = s.can("production", "view");
  return (
    <>
      <PageHead title={mine ? `${centers[0]?.name ?? "Shop floor"}: orders` : "Shop floor"} sub={mine ? "What your section has to do now" : "What each section has to do now"} />
      <Err>{error ?? err}</Err>
      {!mine && centers.length > 0 && (
        <TabsBar items={[{ id: "all", label: `All (${orders.filter((o) => inView(o, "todo")).length})` }, ...centers.map((c) => ({ id: c.id, label: `${c.name} (${orders.filter((o) => o.workCenterId === c.id && inView(o, "todo")).length})` }))]} value={center} onChange={setCenter} />
      )}
      <TabsBar items={[{ id: "todo", label: `To do (${count("todo")})` }, { id: "waiting", label: `Waiting (${count("waiting")})` }, { id: "done", label: `Done (${count("done")})` }]} value={view} onChange={(v) => setView(v as View)} />
      {!data && !error ? <Card><Empty>Loading…</Empty></Card> : shown.length === 0 ? (
        <Card><Empty>{view === "todo" ? (centers.length === 0 ? "No work centers yet. Add them under Work centers, then give each step of a bill of materials its section." : "Nothing to do here right now.") : view === "waiting" ? "Nothing is waiting for an earlier step." : "Nothing finished in the last 2 days."}</Empty></Card>
      ) : (
        <div style={{ display: "grid", gap: 12, gridTemplateColumns: "repeat(auto-fill, minmax(290px, 1fr))" }}>
          {shown.map((o) => {
            const late = !!o.dueDate && o.dueDate < todayIso() && o.status !== "done";
            return (
              <Card key={o.id}>
                <div style={{ display: "grid", gap: 8 }}>
                  <div style={{ display: "flex", justifyContent: "space-between", gap: 8, alignItems: "flex-start" }}>
                    <b style={{ fontSize: 16 }}>{o.item}</b>
                    <Chip tone="blue">{o.qty} {o.unit}</Chip>
                  </div>
                  <div style={{ display: "flex", gap: 6, flexWrap: "wrap", alignItems: "center" }}>
                    <Chip tone={o.status === "in_progress" ? "yellow" : o.status === "done" ? "green" : o.status === "ready" ? "blue" : "grey"}>{o.name}{!mine && o.workCenter && o.workCenter.toLowerCase() !== o.name.toLowerCase() ? ` · ${o.workCenter}` : ""}</Chip>
                    <span className="sub">step {o.seq} of {o.steps}</span>
                  </div>
                  <span className="sub"><Link href={`/app/production-plan/${o.planId}`} className="lnk">{o.planNumber}</Link>{o.orderNumber ? ` · for ${o.orderNumber}${o.customer ? `, ${o.customer}` : ""}` : ""}</span>
                  {o.dueDate && <span className={late ? "err" : "sub"} style={{ margin: 0 }}>{late ? "Late: " : "Needed by "}{dm(o.dueDate)}</span>}
                  {o.status === "in_progress" && <span className="sub">Started at {hm(o.startedAt)}</span>}
                  {o.status === "done" && <span className="sub">Done at {hm(o.doneAt)}{o.doneBy ? ` by ${o.doneBy}` : ""}</span>}
                  {o.status === "waiting" && <span className="sub">Waits for step {o.seq - 1} to be done.</span>}
                  {can && o.status === "ready" && <Btn busy={busy === o.id} onClick={() => void act(o, "start")}>Start</Btn>}
                  {can && o.status === "in_progress" && <Btn busy={busy === o.id} onClick={() => void act(o, "done")}>Mark done</Btn>}
                  {can && o.status === "ready" && <Btn kind="secondary" busy={busy === o.id} onClick={() => void act(o, "done")}>Already done</Btn>}
                </div>
              </Card>
            );
          })}
        </div>
      )}
    </>
  );
}
