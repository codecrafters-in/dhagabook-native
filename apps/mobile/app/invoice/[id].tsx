import { Linking, Share } from "react-native";
import { useLocalSearchParams } from "expo-router";
import { whatsappLink, type SalesDoc } from "@dhagabook/shared";
import { api } from "../../lib/client";
import { useLoad } from "../../lib/hooks";
import { docStatus, printUrl } from "../../lib/forms";
import { inr, rupees, shortDate } from "../../lib/format";
import { Actions, Async, Badge, Button, Card, Row, Screen, Txt, go, t } from "../../lib/ui";

const WEB = process.env.EXPO_PUBLIC_WEB_URL ?? "https://dhagabook-web.vercel.app";

/** One invoice or purchase bill: what it holds, what is due, and ways to share or settle it. */
export default function InvoiceDetail() {
  const { id, kind } = useLocalSearchParams<{ id: string; kind?: string }>();
  const bill = kind === "bill";
  const load = useLoad(() => api.get<SalesDoc>(bill ? `/purchase/docs/${id}` : `/sales/docs/${id}`), [id, bill]);
  return (
    <Screen title={bill ? "Purchase bill" : "Invoice"} back={bill ? "/purchase" : "/invoices"}>
      <Async load={load}>{(d) => {
        const st = docStatus(d);
        const isBill = bill || d.kind === "bill";
        const msg = `${isBill ? "Bill" : "Invoice"} ${d.number} from us: ${rupees(d.total)}${d.outstanding > 0 ? `, ${rupees(d.outstanding)} due` : ""}. Thank you.`;
        return (
          <>
            <Card>
              <Txt size={13} tone={t.muted}>{d.partyName} · {shortDate(d.date, true)}</Txt>
              <Txt size={28} weight="700">{rupees(d.total)}</Txt>
              <Txt size={13} tone={t.muted}>{d.number || "Draft"}</Txt>
              <Badge label={st === "Unpaid" && isBill ? "To pay" : st} tone={st === "Paid" ? "good" : st === "Unpaid" ? "warn" : "muted"} />
              {st === "Unpaid" ? <Txt size={13} tone={t.pay.text}>{rupees(d.outstanding)} {isBill ? "to pay" : "due"}{d.dueDate ? ` by ${shortDate(d.dueDate)}` : ""}</Txt> : null}
            </Card>
            {st === "Unpaid" ? <Button label={isBill ? "Pay vendor" : "Record payment"} onPress={() => go(`/payment?${isBill ? "kind=payment&" : ""}partyId=${d.partyId}&againstId=${d.id}&amount=${d.outstanding}`)} /> : null}
            <Card title="Items">
              {d.lines.map((l, i) => <Row key={`${l.variantId}-${i}`} first={i === 0} title={l.label} sub={`${inr(l.qty)} × ${rupees(l.rate)}${l.taxPct ? ` · GST ${l.taxPct}%` : ""}`} right={rupees(l.taxable)} />)}
              <Row title="GST" right={rupees(d.tax)} />
            </Card>
            {d.payments.length > 0 ? <Card title="Payments">{d.payments.map((p, i) => <Row key={p.id} first={i === 0} title={p.number || "Payment"} sub={`${shortDate(p.date)} · ${p.mode}`} right={rupees(p.amount)} />)}</Card> : null}
            {d.status !== "draft" ? (
              <Actions>
                <Button kind="ghost" label="WhatsApp" disabled={!d.partyPhone} onPress={() => void Linking.openURL(whatsappLink(d.partyPhone, msg))} />
                <Button kind="ghost" label="Share" onPress={() => void Share.share({ message: msg })} />
                {!isBill ? <Button kind="ghost" label="Print" onPress={() => void Linking.openURL(printUrl(WEB, d.id))} /> : null}
              </Actions>
            ) : null}
          </>
        );
      }}</Async>
    </Screen>
  );
}
