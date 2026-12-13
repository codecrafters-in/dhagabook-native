import { useState } from "react";
import { router, useLocalSearchParams } from "expo-router";
import type { PlanRow } from "@dhagabook/shared";
import { api } from "../../lib/client";
import { friendlyError } from "../../lib/errors";
import { useLoad } from "../../lib/hooks";
import { shortDate } from "../../lib/format";
import { PLAN_LABEL, PLAN_TONE, planMoves } from "../../lib/prod-logic";
import { Fact } from "../../lib/prod-ui";
import { ActionSheet, ConfirmSheet } from "../../lib/sheets";
import { Actions, Async, Badge, Button, Card, IconButton, Note, Screen, go } from "../../lib/ui";

export default function PlanDetail() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const load = useLoad(async () => (await api.get<PlanRow[]>("/production-plans")).find((r) => r.id === id) ?? null, [id]);
  const [menu, setMenu] = useState(false);
  const [drop, setDrop] = useState<"cancel" | "delete" | null>(null);
  const [msg, setMsg] = useState("");
  const [busy, setBusy] = useState("");
  async function move(to: string) {
    setBusy(to); setMsg("");
    try { await api.patch(`/production-plans/${id}`, { status: to }); load.reload(); } catch (x) { setMsg(friendlyError(x)); } finally { setBusy(""); }
  }
  const r = load.data;
  return (
    <Screen title={r?.number ?? "Production plan"} back="/production" refresh={load} right={r ? <IconButton glyph="more" label="More" onPress={() => setMenu(true)} /> : undefined}>
      <Async load={load}>{(p) => p === null ? <Note bad>That plan was not found.</Note> : (
        <>
          <Card title={p.item} action={undefined}>
            <Badge label={PLAN_LABEL[p.status]} tone={PLAN_TONE[p.status]} />
            <Fact label="Quantity" value={String(p.qty)} />
            <Fact label="Bill of materials" value={p.bom} />
            <Fact label="Start" value={p.startDate ? shortDate(p.startDate, true) : ""} />
            <Fact label="Due" value={p.dueDate ? shortDate(p.dueDate, true) : ""} />
            <Fact label="Stock" value={p.status === "done" ? (p.stockPosted ? "Updated" : "Not updated") : p.outputVariantId ? "Updates when Done" : "Not linked to a product"} />
            {p.note ? <Note>{p.note}</Note> : null}
            {p.status === "cancelled" && p.cancelReason ? <Note>Cancelled: {p.cancelReason}</Note> : null}
          </Card>
          {msg ? <Note bad>{msg}</Note> : null}
          <Actions>{planMoves(p.status).map((m) => <Button key={m.to} label={m.label} busy={busy === m.to} onPress={() => void move(m.to)} />)}</Actions>
          <ActionSheet visible={menu} title={p.number} onClose={() => setMenu(false)} actions={[
            ...(p.status !== "cancelled" ? [{ label: "Edit", onPress: () => go(`/production/new?id=${p.id}`) }, { label: "Cancel plan", danger: true, onPress: () => setDrop("cancel") }] : []),
            { label: "Delete", danger: true, onPress: () => setDrop("delete") }]} />
          <ConfirmSheet visible={drop !== null} title={drop === "cancel" ? `Cancel ${p.number}?` : `Delete ${p.number}?`} confirmLabel={drop === "cancel" ? "Cancel plan" : "Delete"} reason={{ required: true }}
            message={`${drop === "cancel" ? "The plan stays in the list as Cancelled." : "The plan is removed from the list."}${p.stockPosted ? " Raw material used goes back to the godown and the finished goods come out again." : ""}`}
            onConfirm={async (reason) => { if (drop === "cancel") { await api.post(`/production-plans/${p.id}/cancel`, { reason }); load.reload(); } else { await api.del(`/production-plans/${p.id}?reason=${encodeURIComponent(reason)}`); router.replace("/production"); } }} onClose={() => setDrop(null)} />
        </>
      )}</Async>
    </Screen>
  );
}
