import { usePaper } from "../../lib/archive-list";
import { useState } from "react";
import { Share } from "react-native";
import { useLocalSearchParams } from "expo-router";
import type { ChallanDoc } from "@dhagabook/shared";
import { PartyLink } from "../../lib/doc-links";
import { api } from "../../lib/client";
import { useLoad } from "../../lib/hooks";
import { shortDate } from "../../lib/format";
import { challanText } from "../../lib/prod-logic";
import { Fact } from "../../lib/prod-ui";
import { ActionSheet, ConfirmSheet } from "../../lib/sheets";
import { Actions, Async, Badge, Button, Card, IconButton, Note, Row, Screen, go } from "../../lib/ui";

export default function ChallanDetail() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const load = useLoad(() => api.get<ChallanDoc>(`/challans/${id}`), [id]);
  const [menu, setMenu] = useState(false);
  const [drop, setDrop] = useState(false);
  const c = load.data;
  const paper = usePaper("challan", "sales", c, load.reload);
  return (
    <Screen title={c?.number ?? "Delivery challan"} back="/challans" refresh={load} right={c ? <IconButton glyph="more" label="More" onPress={() => setMenu(true)} /> : undefined}>
      {paper.note}
      <Async load={load}>{(d) => (
        <>
          <Card>
            <PartyLink id={d.partyId} name={d.partyName} />
            <Badge label={d.status === "cancelled" ? "Cancelled" : "Sent"} tone={d.status === "cancelled" ? "warn" : "good"} />
            <Fact label="Date" value={shortDate(d.date, true)} />
            <Fact label="Deliver to" value={d.partyDelivery || d.partyAddress} />
            <Fact label="GSTIN" value={d.partyGstin} />
            <Fact label="Reason" value={d.reason} />
            <Fact label="Against" value={d.docNumber ?? "Nothing"} />
          </Card>
          <Card title="Items">
            {d.lines.map((l, i) => <Row key={l.id} first={i === 0} title={l.label} sub={l.pieces ? `Thaan ${l.pieces}` : undefined} right={`${l.qty} ${l.unit}`} />)}
          </Card>
          <Card title="Dispatch">
            <Fact label="Transporter" value={d.transporterName ?? ""} />
            <Fact label="LR number" value={d.lrNo} />
            <Fact label="Vehicle" value={d.vehicleNo} />
            {d.note ? <Note>{d.note}</Note> : null}
            <Note>Goods are not sold by this challan. It does not change stock or accounts.</Note>
          </Card>
          <Actions>
            <Button label="Share" onPress={() => void Share.share({ message: challanText(d) })} />
            {d.docId ? <Button kind="ghost" label={`Open ${d.docNumber ?? "the document"}`} onPress={() => go(`/invoice/${d.docId}`)} /> : null}
          </Actions>
          <ActionSheet visible={menu} title={d.number} onClose={() => setMenu(false)} actions={[{ label: "Share", onPress: () => void Share.share({ message: challanText(d) }) }, ...paper.actions, ...(d.status === "open" ? [{ label: "Cancel challan", danger: true, onPress: () => setDrop(true) }] : [])]} />
          <ConfirmSheet visible={drop} title={`Cancel challan ${d.number}?`} message="The challan stays in the list as Cancelled." confirmLabel="Cancel challan" onConfirm={async () => { await api.post(`/challans/${d.id}/cancel`, {}); load.reload(); }} onClose={() => setDrop(false)} />
        </>
      )}</Async>
    </Screen>
  );
}
