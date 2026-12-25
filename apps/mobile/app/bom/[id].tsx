import { useState } from "react";
import { router, useLocalSearchParams } from "expo-router";
import type { BomRow } from "@dhagabook/shared";
import { api } from "../../lib/client";
import { friendlyError } from "../../lib/errors";
import { useLoad } from "../../lib/hooks";
import { inr, rupees } from "../../lib/format";
import { Fact } from "../../lib/prod-ui";
import { ActionSheet, ConfirmSheet } from "../../lib/sheets";
import { Actions, Async, Badge, Button, Card, IconButton, Note, Row, Screen, go } from "../../lib/ui";

export default function BomDetail() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const load = useLoad(async () => (await api.get<BomRow[]>("/boms")).find((r) => r.id === id) ?? null, [id]);
  const [menu, setMenu] = useState(false);
  const [drop, setDrop] = useState(false);
  const [msg, setMsg] = useState("");
  async function toggle(b: BomRow) {
    setMsg("");
    try { await api.patch(`/boms/${b.id}`, { active: !b.active }); load.reload(); } catch (x) { setMsg(friendlyError(x)); }
  }
  return (
    <Screen title={load.data?.name ?? "Bill of materials"} back="/bom" refresh={load} right={load.data ? <IconButton glyph="more" label="More" onPress={() => setMenu(true)} /> : undefined}>
      <Async load={load}>{(b) => b === null ? <Note bad>That bill of materials was not found.</Note> : (
        <>
          <Card title="Batch">
            <Badge label={b.active ? "Active" : "Inactive"} tone={b.active ? "good" : "muted"} />
            <Fact label="Makes" value={`${inr(b.outputQty)} ${b.unit}`} />
            <Fact label="Cost per batch" value={rupees(b.cost)} />
            <Fact label="Made" value={b.makeBy === "jobwork" ? `Outside${b.jobParty ? `, by ${b.jobParty}` : ""}${b.workType ? ` (${b.workType})` : ""}` : "In my own place"} />
            <Fact label="Linked to a product" value={b.outputVariantId ? "Yes" : "No (stock cannot be checked)"} />
            {b.note ? <Note>{b.note}</Note> : null}
          </Card>
          {b.operations.length ? <Card title={`Steps (${b.operations.length})`}>{b.operations.map((o, i) => <Row key={i} first={i === 0} title={`${i + 1}. ${o.name}`} sub={[o.minutes ? `${o.minutes} min` : "", o.instructions ?? ""].filter(Boolean).join("\n") || undefined} />)}</Card> : null}
          <Card title={`Materials (${b.lines.length})`}>
            {b.lines.length === 0 ? <Note>No materials listed.</Note> : b.lines.map((l, i) => <Row key={i} first={i === 0} title={l.component} sub={`${inr(l.qty)} ${l.unit}${l.rate ? ` at ${rupees(l.rate)}` : ""} · ${l.variantId ? "Linked to stock" : "Not linked to stock"}${l.step && b.operations[l.step - 1] ? ` · used in ${b.operations[l.step - 1]!.name}` : ""}`} right={rupees(l.qty * l.rate)} />)}
          </Card>
          {msg ? <Note bad>{msg}</Note> : null}
          <Actions><Button label="Edit" onPress={() => go(`/bom/new?id=${b.id}`)} /><Button kind="ghost" label={b.active ? "Make inactive" : "Make active"} onPress={() => void toggle(b)} /></Actions>
          {b.active && b.outputVariantId ? <Button kind="ghost" label={b.makeBy === "jobwork" ? "Send for job work" : "Make this"} onPress={() => go(b.makeBy === "jobwork" ? `/jobwork/new?bom=${b.id}&variant=${b.outputVariantId}&label=${encodeURIComponent(b.name)}` : `/production/new?bomId=${b.id}&variantId=${b.outputVariantId}&item=${encodeURIComponent(b.name)}&qty=${b.outputQty}`)} /> : null}
          <ActionSheet visible={menu} title={b.name} onClose={() => setMenu(false)} actions={[{ label: "Edit", onPress: () => go(`/bom/new?id=${b.id}`) }, { label: b.active ? "Make inactive" : "Make active", onPress: () => void toggle(b) }, { label: "Delete", danger: true, onPress: () => setDrop(true) }]} />
          <ConfirmSheet visible={drop} title={`Delete ${b.name}?`} message="The bill of materials is removed. If a production plan uses it, make it inactive instead." confirmLabel="Delete" reason={{ required: true }}
            onConfirm={async (reason) => { await api.del(`/boms/${b.id}?reason=${encodeURIComponent(reason)}`); router.replace("/bom"); }} onClose={() => setDrop(false)} />
        </>
      )}</Async>
    </Screen>
  );
}
