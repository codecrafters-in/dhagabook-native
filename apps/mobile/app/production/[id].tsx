import { useCallback, useState } from "react";
import { View } from "react-native";
import { router, useFocusEffect, useLocalSearchParams } from "expo-router";
import type { PlanDetail, WorkOrderRow } from "@dhagabook/shared";
import { useAccess } from "../../lib/access";
import { toArchive } from "../../lib/archive-words";
import { api } from "../../lib/client";
import { friendlyError } from "../../lib/errors";
import { useLoad } from "../../lib/hooks";
import { shortDate } from "../../lib/format";
import { OutsideButtons, OutsideJobs } from "../../lib/outside";
import { PLAN_LABEL, PLAN_TONE } from "../../lib/prod-logic";
import { STEP_TONE, stepLabel } from "../../lib/recipe-logic";
import { Stats } from "../../lib/report-ui";
import { ActionSheet, ConfirmSheet } from "../../lib/sheets";
import { FinishSheet, StepButtons, StepClock, StepEditSheet, StepNote } from "../../lib/steps";
import { Async, Badge, Button, Card, IconButton, Note, Row, Screen, Txt, go, t } from "../../lib/ui";

const cut = (n: number) => Math.round(n * 1000) / 1000;
/** One production order: what is being made, its steps, what it needs, and the next thing to do. */
export default function PlanDetailScreen() {
  const { id } = useLocalSearchParams<{ id: string }>(), a = useAccess(), edit = a.can("production", "edit");
  const load = useLoad(() => api.get<PlanDetail>(`/production-plans/${id}`), [id]), reload = load.reload;
  useFocusEffect(useCallback(() => { reload(); const i = setInterval(reload, 15_000); return () => clearInterval(i); }, [reload]));
  const [menu, setMenu] = useState(false), [drop, setDrop] = useState<"cancel" | "delete" | null>(null), [ask, setAsk] = useState(false), [finish, setFinish] = useState(false), [change, setChange] = useState<WorkOrderRow | null>(null), [msg, setMsg] = useState(""), [busy, setBusy] = useState(false);
  const run = async (fn: () => Promise<unknown>) => { setBusy(true); setMsg(""); try { await fn(); reload(); } catch (x) { setMsg(friendlyError(x)); } finally { setBusy(false); } };
  const move = (status: string) => run(() => api.patch(`/production-plans/${id}`, { status }));
  const r = load.data?.plan;
  return (
    <Screen title={r?.number ?? "Production"} back="/production" refresh={load} right={r && edit ? <IconButton glyph="more" label="More" onPress={() => setMenu(true)} /> : undefined}>
      <Async load={load}>{(d) => {
        const p = d.plan, open = p.status === "planned" || p.status === "in_progress", short = d.components.filter((c) => c.short), pos = d.purchaseOrders.filter((o) => o.status !== "cancelled"), later = (w: WorkOrderRow) => d.steps.some((x) => x.seq > w.seq && (x.status === "in_progress" || x.status === "done"));
        return (
          <>
            <Card title={p.item} sub={[p.bom ? `From ${p.bom}` : "No bill of materials", p.dueDate ? `needed by ${shortDate(p.dueDate, true)}` : "", d.godown].filter(Boolean).join(" · ")}>
              <View style={{ alignSelf: "flex-start" }}><Badge label={PLAN_LABEL[p.status]} tone={PLAN_TONE[p.status]} /></View>
              {p.salesOrderId ? <Row title={`For ${p.orderNumber}`} sub={p.customer} href={`/invoice/${p.salesOrderId}`} /> : null}
              {p.status === "cancelled" && p.cancelReason ? <Note>Cancelled: {p.cancelReason}</Note> : null}
              {p.note ? <Note>{p.note}</Note> : null}
            </Card>
            <Stats items={[{ label: p.status === "done" ? "Made" : "To make", value: `${p.status === "done" ? p.madeQty ?? p.qty : p.qty} ${d.unit}`, note: p.status === "done" && p.madeQty !== null && p.madeQty < p.qty ? `${cut(p.qty - p.madeQty)} rejected` : undefined, tone: p.status === "done" ? "good" : "plain" },
              ...(d.canMake !== null && open ? [{ label: "Can make now", value: d.canMake, note: d.canMake >= p.qty ? "Enough material" : `Short for ${cut(p.qty - d.canMake)}`, tone: d.canMake >= p.qty ? "good" as const : "bad" as const }] : [])]} />
            {msg ? <Note bad>{msg}</Note> : null}
            {!p.outputVariantId && open ? <Note bad>Not linked to a product, so stock will not go up when it is done. {p.status === "planned" ? "Change the order to link one." : ""}</Note> : null}
            {edit && d.steps.length === 0 && p.status === "planned" ? <Button label="Start making" busy={busy} onPress={() => (short.length ? setAsk(true) : void move("in_progress"))} /> : null}
            {edit && d.steps.length === 0 && p.status === "in_progress" ? <Button label="Mark done" busy={busy} onPress={() => setFinish(true)} /> : null}
            {short.length && p.status === "planned" ? (
              <Card title="Not enough material">
                <Note bad>{short.map((c) => `${c.name}: need ${c.need}, have ${c.have ?? 0} ${c.unit}`).join("\n")}</Note>
                {pos.length === 0 && a.can("production", "create") ? <Button label="Buy what is short" busy={busy} onPress={() => void run(() => api.post(`/production-plans/${id}/buy`, {}))} /> : null}
                {d.noVendor.length ? <Note>No purchase order for {d.noVendor.join(", ")}: the product has no supplier.</Note> : null}
              </Card>
            ) : null}
            {pos.length ? <Card title="Purchase order for the material">{pos.map((o, i) => <Row key={o.id} first={i === 0} title={o.number} sub={o.party} href={`/purchase/order/${o.id}`} right={<Badge label={o.status === "draft" ? "Draft" : o.status === "received" ? "Received" : o.status === "part_received" ? "Part received" : "Sent"} tone={o.status === "received" ? "good" : "warn"} />} />)}</Card> : null}
            {d.steps.length ? <Card title="Steps" sub="Your people start and finish with their own PIN. An outside step is sent to the party and received back. The last step finishes the order.">{d.steps.map((w, i) => (
              <View key={w.id} style={{ gap: 8, borderTopWidth: i ? 1 : 0, borderTopColor: t.line, paddingTop: i ? 12 : 0, paddingBottom: 4 }}>
                <View style={{ flexDirection: "row", gap: 10, alignItems: "flex-start" }}>
                  <View style={{ flex: 1, gap: 2 }}>
                    <Txt size={16} weight="700">{w.seq}. {w.name}</Txt>
                    <Txt size={13} tone={t.muted}>{[w.outside ? `Outside (job work)${w.jobParty && !w.jobs.length ? `, ${w.jobParty}` : ""}` : w.workCenter || "No section", w.outside ? "" : w.doneBy ? `by ${w.doneBy}` : w.worker || (w.assigned ? `for ${w.assigned}` : ""), w.doneQty !== null ? `${w.doneQty} good${w.rejectQty ? `, ${w.rejectQty} rejected` : ""}` : ""].filter(Boolean).join(" · ")}</Txt>
                    {w.uses.length ? <Txt size={13} tone={t.muted}>Uses {w.uses.map((u) => `${u.name} ${u.qty} ${u.unit}`).join(", ")}</Txt> : null}
                    {w.note ? <Txt size={13} tone={t.muted}>{w.note}</Txt> : null}
                  </View>
                  <Badge label={stepLabel(w)} tone={STEP_TONE[w.status]} />
                </View>
                {w.outside ? <OutsideJobs w={w} /> : <StepClock w={w} />}<StepNote w={w} />
                {later(w) ? null : w.outside ? <OutsideButtons w={w} onChange={reload} /> : <StepButtons w={w} onChange={reload} />}
                {edit && open && w.status !== "done" ? <Button kind="ghost" label={w.assigned || w.instructions || w.files.length || w.outside ? "Change person or instructions" : "Add instructions"} onPress={() => setChange(w)} /> : null}
              </View>))}</Card> : null}
            <Card title="Materials" sub={d.started ? "Taken out of stock when you started." : "What this order needs, and what you have."}>
              {d.components.length === 0 ? <Note>No materials, so nothing is taken out of stock.</Note> : d.components.map((c, i) => <Row key={i} first={i === 0} title={c.name} sub={`Needs ${c.need} ${c.unit}${!d.started && c.have !== null ? ` · in stock ${c.have} ${c.unit}` : ""}`} right={<Badge label={d.started ? "Used" : c.have === null ? "Not counted" : c.short ? `Short ${cut(c.need - c.have)}` : "Ready"} tone={d.started || c.have === null ? "muted" : c.short ? "bad" : "good"} />} />)}
            </Card>
            {p.status === "done" && p.madeQty !== 0 && p.salesOrderId ? <Button label={`Open ${p.orderNumber} to bill`} onPress={() => go(`/invoice/${p.salesOrderId}`)} /> : null}
            <ActionSheet visible={menu} title={p.number} onClose={() => setMenu(false)} actions={[
              ...(p.status === "planned" ? [{ label: "Change", onPress: () => go(`/production/new?id=${p.id}`) }] : [{ label: p.status === "in_progress" ? "Back to planned (put material back)" : p.status === "done" ? "Reopen (put stock back)" : "Reopen", onPress: () => void move("planned") }]),
              ...(open ? [{ label: "Cancel order", danger: true, onPress: () => setDrop("cancel") }] : []), ...(a.can("production", "delete") ? [{ label: "Delete", danger: true, onPress: () => setDrop("delete") }] : [])]} />
            <ConfirmSheet visible={ask} danger={false} title="Start with less material?" message={`Not enough ${short.map((c) => c.name).join(", ")} in stock.`} confirmLabel="Start anyway" onConfirm={async () => { await api.patch(`/production-plans/${id}`, { status: "in_progress" }); reload(); }} onClose={() => setAsk(false)} />
            {finish ? <FinishSheet title={`Finish ${p.number}`} came={p.qty} unit={d.unit} onClose={() => setFinish(false)} onSave={async (madeQty) => { await api.patch(`/production-plans/${id}`, { status: "done", ...(madeQty < p.qty ? { madeQty } : {}) }); setFinish(false); reload(); }} /> : null}
            {change ? <StepEditSheet w={change} onClose={() => setChange(null)} onDone={() => { setChange(null); reload(); }} /> : null}
            <ConfirmSheet visible={drop !== null} title={drop === "cancel" ? `Cancel ${p.number}?` : `Delete ${p.number}?`} confirmLabel={drop === "cancel" ? "Cancel order" : "Delete"} reason={{ required: true }} onClose={() => setDrop(null)}
              message={`${drop === "cancel" ? "It stays in the list as Cancelled." : toArchive()} Any stock it moved is put back.`}
              onConfirm={async (reason) => { if (drop === "cancel") { await api.post(`/production-plans/${p.id}/cancel`, { reason }); reload(); } else { await api.del(`/production-plans/${p.id}?reason=${encodeURIComponent(reason)}`); router.replace("/production"); } }} />
          </>
        );
      }}</Async>
    </Screen>
  );
}
