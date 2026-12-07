import { Linking } from "react-native";
import { useLocalSearchParams } from "expo-router";
import type { PartyDetail, SalesDocPage } from "@dhagabook/shared";
import { api } from "../../lib/client";
import { setParty } from "../../lib/cart";
import { useLoad } from "../../lib/hooks";
import { rupees, shortDate } from "../../lib/format";
import { Async, Badge, Button, Card, Row, Screen, Txt, go, t } from "../../lib/ui";

export default function Party() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const load = useLoad(async () => {
    const [p, recent] = await Promise.all([api.get<PartyDetail>(`/parties/${id}`), api.get<SalesDocPage>("/sales/docs", { partyId: id, limit: 5 })]);
    return { p, recent: recent.items };
  }, [id]);
  return (
    <Screen title="Party" back="/parties">
      <Async load={load}>{({ p, recent }) => {
        const phone = p.phone.replace(/\D/g, "");
        return (
          <>
            <Txt size={22} weight="700">{p.name}</Txt>
            <Card>
              <Txt size={13} tone={t.muted}>{p.owe > p.owes ? "You owe" : "Customer owes you"}</Txt>
              <Txt size={26} weight="700">{rupees(Math.max(p.owes, p.owe))}</Txt>
              {p.lastPayment ? <Txt size={13} tone={t.muted}>Last payment {rupees(p.lastPayment.amount)} on {shortDate(p.lastPayment.date)}</Txt> : null}
            </Card>
            <Card>
              <Txt weight="600">{p.kinds.join(", ")}{p.creditDays ? ` · ${p.creditDays} days terms` : ""}</Txt>
              {p.agentName ? <Txt tone={t.muted}>Agent: {p.agentName}</Txt> : null}
              {p.gstin ? <Txt tone={t.muted}>GSTIN {p.gstin}</Txt> : null}
              <Txt tone={t.muted}>{[p.address, p.city, p.pincode].filter(Boolean).join(", ")}</Txt>
            </Card>
            <Card title="Recent">
              {recent.length === 0 ? <Txt size={13} tone={t.muted}>No invoices yet.</Txt> : recent.map((d, i) => (
                <Row key={d.id} first={i === 0} href={`/invoice/${d.id}`} title={d.number || "Draft"} sub={shortDate(d.date)} right={rupees(d.total)} rightSub={d.status === "draft" ? "Draft" : undefined} />
              ))}
            </Card>
            <Button kind="ghost" label="Call" disabled={!phone} onPress={() => void Linking.openURL(`tel:${phone}`)} />
            <Button kind="ghost" label="Remind" disabled={!phone} onPress={() => void Linking.openURL(`https://wa.me/${phone.length === 10 ? `91${phone}` : phone}?text=${encodeURIComponent(`Hello ${p.name}, a gentle reminder: ${rupees(p.owes)} is pending.`)}`)} />
            <Button label="Bill" onPress={() => { setParty({ id: p.id, name: p.name }); go("/quick-sale"); }} />
            {p.owes > 0 ? <Badge tone="warn" label={`${rupees(p.owes)} to receive`} /> : null}
          </>
        );
      }}</Async>
    </Screen>
  );
}
