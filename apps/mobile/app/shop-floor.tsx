import { useCallback, useState } from "react";
import { Pressable, Share, View } from "react-native";
import { useFocusEffect, useLocalSearchParams } from "expo-router";
import type { FloorLinkInfo, ShopFloor, ShopPerson, WorkOrderRow } from "@dhagabook/shared";
import { useAccess } from "../lib/access";
import { api } from "../lib/client";
import { friendlyError } from "../lib/errors";
import { shortDate, whenText } from "../lib/format";
import { useLoad } from "../lib/hooks";
import { OutsideButtons, OutsideJobs } from "../lib/outside";
import { STEP_TONE, stepLabel } from "../lib/recipe-logic";
import { Stats } from "../lib/report-ui";
import { ConfirmSheet } from "../lib/sheets";
import { StepButtons, StepClock, StepNote } from "../lib/steps";
import { WEB } from "../lib/web-page";
import { Actions, Async, Badge, Button, Card, Chips, Empty, Label, Note, Row, Screen, Txt, go, t } from "../lib/ui";

const AWAY: Partial<Record<ShopPerson["today"], string>> = { absent: "is marked absent today", leave: "is on leave today", left: "has punched out", not_in: "has not punched in today" };
const RANK = { in_progress: 0, ready: 1, waiting: 2, done: 3 };

/** Who is doing what now, and what comes next: one section at a time, so it fits a phone. */
export default function Floor() {
  const a = useAccess(), load = useLoad(() => api.get<ShopFloor>("/shop-floor")), reload = load.reload, [sec, setSec] = useState("all"), [st, setSt] = useState(useLocalSearchParams<{ f?: string }>().f === "in_progress" ? "in_progress" : "all");
  useFocusEffect(useCallback(() => { reload(); const i = setInterval(reload, 10_000); return () => clearInterval(i); }, [reload]));
  return (
    <Screen title="Shop floor" refresh={load}>
      {a.can("team", "create") ? <WorkerLink /> : null}
      <Async load={load}>{(d) => {
        const known = new Set(d.centers.map((c) => c.id)), of = (o: WorkOrderRow) => (o.outside ? "outside" : o.workCenterId && known.has(o.workCenterId) ? o.workCenterId : "none"), count = (st: string) => d.orders.filter((o) => o.status === st).length;
        const live = d.orders.filter((o) => o.status !== "done"), secs = [...d.centers.map((c) => ({ id: c.id, name: c.name })), ...(live.some((o) => of(o) === "none") ? [{ id: "none", name: "No section" }] : []), ...(live.some((o) => o.outside) ? [{ id: "outside", name: "Outside (job work)" }] : [])];
        const shown = live.filter((o) => (sec === "all" || of(o) === sec) && (st === "all" || o.status === st)).sort((x, y) => RANK[x.status] - RANK[y.status] || (x.dueDate ?? "9").localeCompare(y.dueDate ?? "9"));
        const done = d.orders.filter((o) => o.status === "done").sort((x, y) => (y.doneAt ?? "").localeCompare(x.doneAt ?? ""));
        if (secs.length === 0 && d.orders.length === 0) return <><Empty title="Set up your shop floor" hint="Add your sections and their people first. Then make a production order with steps." action={{ label: "Work centers", href: "/work-centers" }} /><NoSteps d={d} /></>;
        const group = (st: WorkOrderRow["status"], title: string) => { const rows = shown.filter((o) => o.status === st); return rows.length ? <View key={st} style={{ gap: 10 }}><Label>{title} ({rows.length})</Label>{rows.map((w) => <Step key={w.id} w={w} watch={!d.mine} away={d.away} onChange={reload} />)}</View> : null; };
        return (
          <>
            <Stats items={[{ label: "Doing now", value: count("in_progress"), tone: "warn" }, { label: "Ready to start", value: count("ready") }, { label: "Coming later", value: count("waiting") }, { label: "Done", value: count("done"), note: "in the last 2 days", tone: "good" }]} />
            <Chips value={st} onChange={setSt} items={[{ value: "all", label: "All steps" }, { value: "in_progress", label: "Working now" }, { value: "ready", label: "Ready to start" }, { value: "waiting", label: "Coming later" }]} />
            {!d.mine && secs.length > 1 ? <Chips value={sec} onChange={setSec} items={[{ value: "all", label: "All" }, ...secs.map((c) => { const n = live.filter((o) => of(o) === c.id).length; return { value: c.id, label: n ? `${c.name} (${n})` : c.name }; })]} /> : null}
            {shown.length === 0 ? <Note>No work here now.</Note> : <>{group("in_progress", "Working now")}{group("ready", "Not started yet")}{group("waiting", "Coming later")}</>}
            {!d.mine ? <NoSteps d={d} /> : null}
            {done.length ? <Card title="Finished" sub="In the last 2 days, newest first">{done.slice(0, 10).map((w, i) => <Row key={w.id} first={i === 0} href={`/production/${w.planId}`} title={`${w.name}, ${w.item}`} sub={`${[w.doneBy, w.doneAt ? whenText(w.doneAt) : ""].filter(Boolean).join(" · ")}`} right={`${w.doneQty ?? 0} good`} rightSub={w.rejectQty ? `${w.rejectQty} rejected` : undefined} />)}</Card> : null}
          </>
        );
      }}</Async>
    </Screen>
  );
}

function Step({ w, watch, away, onChange }: { w: WorkOrderRow; watch: boolean; away: ShopFloor["away"]; onChange: () => void }) {
  const gone = w.runningSince ? away.find((x) => x.id === w.workerId) : undefined;
  return (
    <Card>
      <View style={{ flexDirection: "row", gap: 10, alignItems: "flex-start" }}>
        <Pressable accessibilityRole="button" onPress={() => go(`/production/${w.planId}`)} style={{ flex: 1, gap: 2 }}>
          <Txt size={16} weight="700">{w.name}</Txt><Txt size={14}>{w.item}</Txt>
          <Txt size={13} tone={t.muted}>{[`${w.inQty} ${w.unit}`, w.planNumber, `step ${w.seq} of ${w.steps}`, w.dueDate ? `by ${shortDate(w.dueDate)}` : ""].filter(Boolean).join(" · ")}</Txt>
          <Txt size={13} tone={t.muted}>{w.outside ? `Outside (job work)${w.jobParty && !w.jobs.length ? `, ${w.jobParty}` : ""}` : w.worker ? `${w.worker} is doing it` : w.assigned ? `For ${w.assigned}` : w.workCenter || "No section"}</Txt>
        </Pressable>
        <Badge label={stepLabel(w)} tone={STEP_TONE[w.status]} />
      </View>
      {gone && AWAY[gone.today] ? <Note bad>{w.worker} {AWAY[gone.today]}, but this step is still running.</Note> : null}
      {w.outside ? <OutsideJobs w={w} /> : <StepClock w={w} />}<StepNote w={w} />
      {w.status === "ready" && w.short.length ? <Note bad>Not enough in stock: {w.short.join(", ")}</Note> : null}
      {w.outside ? <OutsideButtons w={w} onChange={onChange} /> : <StepButtons w={w} watch={watch} onChange={onChange} />}
    </Card>
  );
}

const NoSteps = ({ d }: { d: ShopFloor }) => d.noSteps.length === 0 ? null : <Card title="Steps not added yet" sub="Workers cannot see these orders until you add their steps.">{d.noSteps.map((o, i) => <Row key={o.id} first={i === 0} title={o.item} sub={`${o.number} · ${o.qty} ${o.unit}${o.dueDate ? ` · by ${shortDate(o.dueDate)}` : ""}`} href={o.started ? `/production/${o.id}` : `/production/new?id=${o.id}`} right={o.started ? "Started" : <Txt size={13} weight="700" tone={t.primary}>Add steps</Txt>} />)}</Card>;

/** The workers' own page: they start and finish there with a PIN and see no customers or prices. */
function WorkerLink() {
  const load = useLoad(() => api.get<FloorLinkInfo>("/floor-link").catch(() => null)), [err, setErr] = useState(""), [ask, setAsk] = useState<"new" | "stop" | null>(null), url = load.data?.key ? `${WEB}/floor/${load.data.key}` : "";
  const run = async (fn: () => Promise<unknown>) => { setErr(""); try { await fn(); load.reload(); } catch (x) { setErr(friendlyError(x)); } };
  if (!load.data) return null;
  return (
    <Card title="Page for your workers" sub={url ? "Send this link to your workers. They enter their PIN, and see and finish only their own work." : "Workers start and finish their work on their own page. They see no customers or prices."}>
      {url ? <><Button label="Send the link" onPress={() => void Share.share({ message: url })} /><Actions><Button kind="ghost" label="New link" onPress={() => setAsk("new")} /><Button kind="ghost" label="Stop" onPress={() => setAsk("stop")} /></Actions></> : <Button label="Make the link" onPress={() => void run(() => api.post("/floor-link", {}))} />}
      {err ? <Note bad>{err}</Note> : null}
      <ConfirmSheet visible={!!ask} title={ask === "new" ? "Make a new link?" : "Stop the link?"} message={ask === "new" ? "The old one stops at once, and your workers need the new one." : "Your workers cannot open their page until you make a new one."} confirmLabel={ask === "new" ? "Make new link" : "Stop"} onConfirm={async () => { if (ask === "new") await api.post("/floor-link", {}); else await api.del("/floor-link"); load.reload(); }} onClose={() => setAsk(null)} />
    </Card>
  );
}
