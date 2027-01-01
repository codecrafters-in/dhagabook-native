import { useState } from "react";
import { Linking } from "react-native";
import { router, useLocalSearchParams, type Href } from "expo-router";
import { fmtQty, type JobWorkRow } from "@dhagabook/shared";
import { PartyLink, PoRows } from "../../lib/doc-links";
import { toArchive } from "../../lib/archive-words";
import { api } from "../../lib/client";
import { useLoad } from "../../lib/hooks";
import { rupees, shortDate, todayIso } from "../../lib/format";
import { isLate, JOB_LABEL, JOB_TONE } from "../../lib/prod-logic";
import { Fact } from "../../lib/prod-ui";
import { ActionSheet, ConfirmSheet } from "../../lib/sheets";
import { Actions, Async, Badge, Button, Card, IconButton, Note, Row, Screen, go } from "../../lib/ui";

const WEB = process.env.EXPO_PUBLIC_WEB_URL ?? "https://dhagabook-web.vercel.app";

export default function JobDetail() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const load = useLoad(async () => (await api.get<JobWorkRow[]>("/job-works")).find((r) => r.id === id) ?? null, [id]);
  const [menu, setMenu] = useState(false);
  const [drop, setDrop] = useState<"cancel" | "delete" | null>(null);
  return (
    <Screen title={load.data?.number ?? "Job work"} back="/jobwork" refresh={load} right={load.data ? <IconButton glyph="more" label="More" onPress={() => setMenu(true)} /> : undefined}>
      <Async load={load}>{(r) => {
        if (r === null) return <Note bad>That job was not found.</Note>;
        const u = r.materialUnit || "m";
        const open = r.status !== "cancelled";
        return (
          <>
            <Card title={r.workType}>
              <PartyLink id={r.partyId} name={r.party} />
              <Badge label={JOB_LABEL[r.status]} tone={JOB_TONE[r.status]} />
              <Fact label="Date" value={shortDate(r.date, true)} />
              <Fact label="Due" value={r.dueDate ? `${shortDate(r.dueDate, true)}${isLate(r, todayIso()) ? " (overdue)" : ""}` : ""} />
              <Fact label="Challan no" value={r.challanNo} />
              <Fact label="Vehicle" value={r.vehicleNo} />
              {r.note ? <Note>{r.note}</Note> : null}
              {!open && r.cancelReason ? <Note>Cancelled: {r.cancelReason}</Note> : null}
            </Card>
            {r.planId && r.planNumber ? <Card><Row first title={`A step of production ${r.planNumber}`} sub="Stock is counted on that order" href={`/production/${r.planId}`} /></Card> : null}
            {r.purchaseOrders?.length ? <Card title="Purchase order for the material"><PoRows list={r.purchaseOrders} first /></Card> : null}
            <Card title="Material">
              <Fact label="Material sent" value={r.materialLabel || "Not linked to stock"} />
              <Fact label="Sent" value={`${fmtQty(r.sentM)} ${u}`} />
              <Fact label="Received" value={`${fmtQty(r.receivedM)} ${u}`} />
              <Fact label="Wastage" value={r.wastageM > 0 ? `${fmtQty(r.wastageM)} ${u} (${Math.round((r.wastageM / (r.sentM || 1)) * 100)}%)` : ""} />
              <Fact label="Leftover returned" value={r.returnedQty > 0 ? `${fmtQty(r.returnedQty)} ${u}` : ""} />
              <Fact label="With party now" value={`${fmtQty(r.balanceM)} ${u}`} />
              {r.planId ? null : <Fact label="Finished item" value={r.outputLabel || "Not linked"} />}
              <Fact label="Finished received" value={r.piecesIn > 0 ? `${fmtQty(r.piecesIn)} ${r.outputUnit || "pcs"}` : ""} />
              <Fact label="Job charge so far" value={r.jobCharge > 0 ? rupees(r.jobCharge) : ""} />
              <Fact label="Value of material" value={r.value > 0 ? rupees(r.value) : ""} />
            </Card>
            {r.extraItems.length > 0 ? <Card title="More items on the challan">{r.extraItems.map((x, i) => <Row key={i} first={i === 0} title={x.item} sub={`HSN ${x.hsn || "-"} · ${fmtQty(x.qty)} ${x.unit}`} right={x.rate ? rupees(x.rate) : ""} />)}</Card> : null}
            <Actions>
              {open && !(r.planId && r.balanceM <= 0 && r.jobCharge > 0) ? <Button label={r.planId && r.balanceM <= 0 ? "Add the job charge" : "Receive goods"} onPress={() => go(`/jobwork/receive?id=${r.id}`)} /> : null}
              <Button kind="ghost" label="Print challan" onPress={() => void Linking.openURL(`${WEB}/app/job-work/${r.id}/print`)} />
            </Actions>
            <ActionSheet visible={menu} title={r.number} onClose={() => setMenu(false)} actions={[
              ...(open ? [{ label: r.planId && r.balanceM <= 0 ? "Add a job charge" : "Receive goods", onPress: () => go(`/jobwork/receive?id=${r.id}`) }, { label: r.issuedQty > 0 || r.planId ? "Edit details" : "Edit or receive", onPress: () => go(`/jobwork/new?id=${r.id}`) }, { label: "Cancel job work", danger: true, onPress: () => setDrop("cancel") }] : []),
              { label: "Delete", danger: true, onPress: () => setDrop("delete") }]} />
            <ConfirmSheet visible={drop !== null} title={drop === "cancel" ? `Cancel ${r.number}?` : `Delete ${r.number}?`} confirmLabel={drop === "cancel" ? "Cancel job work" : "Delete"} reason={{ required: true }}
              message={`${drop === "cancel" ? "The job work stays in the list as Cancelled." : toArchive()}${r.issuedQty > 0 ? " The material sent and anything received go back to the godown ledger." : ""}`}
              onConfirm={async (reason) => { if (drop === "cancel") { await api.post(`/job-works/${r.id}/cancel`, { reason }); load.reload(); } else { await api.del(`/job-works/${r.id}?reason=${encodeURIComponent(reason)}`); router.replace("/jobwork" as Href); } }} onClose={() => setDrop(null)} />
          </>
        );
      }}</Async>
    </Screen>
  );
}
