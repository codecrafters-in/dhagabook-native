import { Linking, View } from "react-native";
import { useLocalSearchParams } from "expo-router";
import { whatsappLink, type LedgerRow, type PartyDetail, type SalesDocPage } from "@dhagabook/shared";
import { api } from "../../lib/client";
import { setParty, startCart } from "../../lib/cart";
import { useLoad } from "../../lib/hooks";
import { digits } from "../../lib/forms";
import { rupees, shortDate } from "../../lib/format";
import { Actions, Async, Button, Card, Label, Row, Screen, Txt, go, t } from "../../lib/ui";

const KIND: Record<string, string> = { invoice: "Invoice", bill: "Bill", receipt: "Received", payment: "Paid", opening: "Opening", credit_note: "Credit note", debit_note: "Debit note" };

export default function Party() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const load = useLoad(async () => {
    const [p, led, recent] = await Promise.all([
      api.get<PartyDetail>(`/parties/${id}`),
      api.get<{ rows: LedgerRow[]; closing: number }>(`/parties/${id}/ledger`).catch(() => ({ rows: [] as LedgerRow[], closing: 0 })),
      api.get<SalesDocPage>("/sales/docs", { partyId: id, limit: 5 }).catch(() => ({ items: [], nextCursor: null }) as SalesDocPage),
    ]);
    return { p, led, recent: recent.items };
  }, [id]);
  return (
    <Screen title="Party" back="/parties">
      <Async load={load}>{({ p, led, recent }) => {
        const phone = digits(p.phone);
        const vendor = p.kinds.includes("vendor") && !p.kinds.includes("customer");
        const owesUs = p.owes > 0 || (p.owe === 0 && !vendor);
        const amount = owesUs ? p.owes : p.owe;
        const bill = () => { startCart(vendor ? "bill" : "invoice"); setParty({ id: p.id, name: p.name, phone: p.phone }); go("/quick-sale"); };
        return (
          <>
            <View style={{ gap: 2 }}>
              <Txt size={22} weight="700">{p.name}</Txt>
              <Txt size={13} tone={t.muted}>{[p.kinds.join(", "), p.city, p.phone].filter(Boolean).join(" · ")}</Txt>
            </View>
            <Card>
              <Txt size={13} tone={t.muted}>{amount <= 0 ? "All settled" : owesUs ? "To receive" : "To pay"}</Txt>
              <Txt size={28} weight="700" tone={amount <= 0 ? t.ink : owesUs ? t.receive.text : t.pay.text}>{rupees(Math.max(0, amount))}</Txt>
              {p.lastPayment ? <Txt size={13} tone={t.muted}>Last payment {rupees(p.lastPayment.amount)} on {shortDate(p.lastPayment.date)}</Txt> : null}
            </Card>
            <Actions>
              <Button kind="ghost" label="Call" disabled={!phone} onPress={() => void Linking.openURL(`tel:${phone}`)} />
              <Button kind="ghost" label="WhatsApp" disabled={!phone} onPress={() => void Linking.openURL(whatsappLink(p.phone, amount > 0 && owesUs ? `Hello ${p.name}, a gentle reminder: ${rupees(amount)} is pending.` : `Hello ${p.name},`))} />
            </Actions>
            <Actions>
              <Button label={vendor ? "Pay vendor" : "Receive payment"} onPress={() => go(`/payment?${vendor ? "kind=payment&" : ""}partyId=${p.id}`)} />
              <Button kind="ghost" label={vendor ? "New purchase" : "New bill"} onPress={bill} />
            </Actions>
            <Card title="Ledger">
              {led.rows.length === 0 ? <Txt size={13} tone={t.muted}>No entries yet.</Txt> : led.rows.slice(-6).reverse().map((r, i) => (
                <Row key={`${r.ref}-${i}`} first={i === 0} title={`${KIND[r.kind] ?? r.kind} ${r.ref}`.trim()} sub={shortDate(r.date)} right={rupees(r.debit || r.credit)} rightSub={r.debit ? "debit" : "credit"} href={r.id && (r.kind === "invoice" || r.kind === "bill") ? `/invoice/${r.id}` : undefined} />
              ))}
              {led.rows.length > 0 ? <Label>Balance {rupees(led.closing)}</Label> : null}
            </Card>
            <Card title="Recent bills">
              {recent.length === 0 ? <Txt size={13} tone={t.muted}>No bills yet.</Txt> : recent.map((d, i) => (
                <Row key={d.id} first={i === 0} href={`/invoice/${d.id}`} title={d.number || "Draft"} sub={shortDate(d.date)} right={rupees(d.total)} rightSub={d.status === "draft" ? "Draft" : d.outstanding > 0 ? "Unpaid" : "Paid"} />
              ))}
            </Card>
            {p.gstin || p.address ? <Card><Txt tone={t.muted}>{[p.gstin && `GSTIN ${p.gstin}`, [p.address, p.city, p.pincode].filter(Boolean).join(", ")].filter(Boolean).join("\n")}</Txt></Card> : null}
          </>
        );
      }}</Async>
    </Screen>
  );
}
