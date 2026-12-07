import { Linking, Share } from "react-native";
import { useLocalSearchParams } from "expo-router";
import type { SalesDoc } from "@dhagabook/shared";
import { api } from "../../lib/client";
import { useLoad } from "../../lib/hooks";
import { rupees } from "../../lib/format";
import { Async, Card, Note, Row, Screen, Txt, t } from "../../lib/ui";

export default function InvoiceShare() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const load = useLoad(() => api.get<SalesDoc>(`/sales/docs/${id}`), [id]);
  return (
    <Screen title="Invoice" back="/invoices">
      <Async load={load}>{(d) => {
        const msg = `Invoice ${d.number} from us: ${rupees(d.total)}${d.outstanding > 0 ? `, ${rupees(d.outstanding)} due` : ""}. Thank you.`;
        const phone = d.partyPhone.replace(/\D/g, "");
        return (
          <>
            <Card>
              <Txt size={16} weight="700" tone={t.primary}>{d.status === "draft" ? "Draft saved" : "Invoice confirmed"}</Txt>
              <Txt tone={t.muted}>{d.partyName} · {rupees(d.total)}</Txt>
              <Txt size={26} weight="700">{rupees(d.total)}</Txt>
              <Txt size={13} tone={t.muted}>{d.number}</Txt>
            </Card>
            <Card title="Share invoice">
              <Row first title="WhatsApp" sub={phone ? `Send to ${d.partyPhone}` : "No phone on this party"} onPress={() => void Linking.openURL(`https://wa.me/${phone.length === 10 ? `91${phone}` : phone}?text=${encodeURIComponent(msg)}`)} />
              <Row title="Other apps" sub="Email, messages, more" onPress={() => void Share.share({ message: msg })} />
              <Row title="Print" sub="Not available on mobile yet" />
              <Row title="Save as PDF" sub="Not available on mobile yet" />
            </Card>
            <Note>Messages open in your phone's own apps. Automatic WhatsApp sending is not set up.</Note>
          </>
        );
      }}</Async>
    </Screen>
  );
}
