import { useState } from "react";
import { Linking, Share } from "react-native";
import { router, useLocalSearchParams } from "expo-router";
import { whatsappLink, type SalesDoc, type StockSummaryRow } from "@dhagabook/shared";
import { api } from "../../lib/client";
import { useLoad } from "../../lib/hooks";
import { docChip, printUrl } from "../../lib/forms";
import { friendlyError } from "../../lib/errors";
import { inr, rupees, shortDate, todayIso } from "../../lib/format";
import { ActionSheet, ConfirmSheet, InfoSheet } from "../../lib/sheets";
import { Actions, Async, Badge, Button, Card, IconButton, Row, Screen, Txt, go, t } from "../../lib/ui";

const WEB = process.env.EXPO_PUBLIC_WEB_URL ?? "https://dhagabook-web.vercel.app";
const TITLE: Record<string, string> = { invoice: "Invoice", bill: "Purchase bill", quotation: "Quote", order: "Order" };

/** One invoice, purchase bill, quote or order: what it holds, what is due, and ways to share, settle or cancel it. */
export default function InvoiceDetail() {
  const { id, kind } = useLocalSearchParams<{ id: string; kind?: string }>();
  const bill = kind === "bill";
  const load = useLoad(() => api.get<SalesDoc>(bill ? `/purchase/docs/${id}` : `/sales/docs/${id}`), [id, bill]);
  const [menu, setMenu] = useState(false);
  const [cancel, setCancel] = useState(false);
  const [blocked, setBlocked] = useState("");
  const [convertError, setConvertError] = useState("");
  const d0 = load.data;
  const title = TITLE[d0?.kind ?? (bill ? "bill" : "invoice")] ?? "Invoice";

  /** The API says what must be cancelled first (payments, credit notes); read it before offering the cancel. */
  async function startCancel() {
    try {
      const { blockers } = await api.get<{ blockers: { text: string }[] }>(`/sales/docs/${id}/delete-check`);
      if (blockers.length > 0) return setBlocked(blockers.slice(0, 3).map((b) => b.text).join("\n\n"));
      setCancel(true);
    } catch (x) { setBlocked(friendlyError(x)); }
  }
  async function convert(d: SalesDoc) {
    setConvertError("");
    try {
      let body: Record<string, string> = {};
      if (d.kind === "order") {
        const [g] = await api.get<StockSummaryRow[]>("/stock/summary");
        if (!g) throw new Error("Add a godown on the web app first.");
        body = { godownId: g.godownId };
      }
      const made = await api.post<SalesDoc>(`/sales/docs/${d.id}/convert`, body);
      router.replace(`/invoice/${made.id}`);
    } catch (x) { setConvertError(friendlyError(x)); }
  }

  return (
    <Screen title={title} back={bill ? "/purchase" : "/invoices"} refresh={load}
      right={d0 && d0.status !== "cancelled" ? <IconButton glyph="⋯" label="More" onPress={() => setMenu(true)} /> : undefined}>
      <ActionSheet visible={menu} onClose={() => setMenu(false)} title={d0?.number || title} actions={[{ label: `Cancel ${title.toLowerCase()}`, danger: true, onPress: () => void startCancel() }]} />
      <ConfirmSheet visible={cancel} onClose={() => setCancel(false)} title={`Cancel ${title.toLowerCase()} ${d0?.number ?? ""}?`}
        message={d0?.kind === "invoice" || d0?.kind === "bill" ? "Stock goes back and the amounts leave your books. This cannot be undone." : "It stays in the list as Cancelled."}
        confirmLabel={`Cancel ${title.toLowerCase()}`} reason={{ label: "Why are you cancelling?", required: d0?.kind === "invoice" || d0?.kind === "bill" }}
        onConfirm={async (reason) => { await api.post(`/sales/docs/${id}/cancel`, { reason: reason || "Cancelled" }); load.reload(); }} />
      <InfoSheet visible={!!blocked} title="Cannot cancel yet" message={blocked} onClose={() => setBlocked("")} />
      <Async load={load}>{(d) => {
        const chip = docChip(d, todayIso());
        const isBill = bill || d.kind === "bill";
        const unpaid = chip.label === "Unpaid";
        const msg = `${isBill ? "Bill" : title} ${d.number} from us: ${rupees(d.total)}${d.outstanding > 0 ? `, ${rupees(d.outstanding)} due` : ""}. Thank you.`;
        return (
          <>
            <Card>
              <Txt size={13} tone={t.muted}>{d.partyName} · {shortDate(d.date, true)}</Txt>
              <Txt size={28} weight="700">{rupees(d.total)}</Txt>
              <Txt size={13} tone={t.muted}>{d.number || "Draft"}</Txt>
              <Badge label={unpaid && isBill ? "To pay" : chip.label} tone={chip.tone} />
              {unpaid ? <Txt size={13} tone={t.pay.text}>{rupees(d.outstanding)} {isBill ? "to pay" : "due"}{d.dueDate ? ` by ${shortDate(d.dueDate)}` : ""}</Txt> : null}
              {d.kind === "quotation" && d.validTill ? <Txt size={13} tone={t.muted}>Valid till {shortDate(d.validTill, true)}</Txt> : null}
              {d.status === "cancelled" && d.cancelReason && d.cancelReason !== "Cancelled" ? <Txt size={13} tone={t.alert}>Cancelled: {d.cancelReason}</Txt> : null}
            </Card>
            {unpaid ? <Button label={isBill ? "Pay vendor" : "Record payment"} onPress={() => go(`/payment?${isBill ? "kind=payment&" : ""}partyId=${d.partyId}&againstId=${d.id}&amount=${d.outstanding}`)} /> : null}
            {d.status !== "cancelled" && (d.kind === "quotation" || d.kind === "order") ? <Button label={d.kind === "quotation" ? "Make order" : "Make invoice"} onPress={() => void convert(d)} /> : null}
            {convertError ? <Txt size={13} tone={t.alert}>{convertError}</Txt> : null}
            <Card title="Items">
              {d.lines.map((l, i) => <Row key={`${l.variantId}-${i}`} first={i === 0} title={l.label} sub={`${inr(l.qty)} × ${rupees(l.rate)}${l.taxPct ? ` · GST ${l.taxPct}%` : ""}`} right={rupees(l.taxable)} />)}
              <Row title="GST" right={rupees(d.tax)} />
            </Card>
            {d.payments.length > 0 ? <Card title="Payments">{d.payments.map((p, i) => <Row key={p.id} first={i === 0} href={`/payment/${p.id}`} title={p.number || "Payment"} sub={`${shortDate(p.date)} · ${p.mode}`} right={rupees(p.amount)} />)}</Card> : null}
            {d.status !== "draft" && d.status !== "cancelled" ? (
              <Actions>
                <Button kind="ghost" label="WhatsApp" disabled={!d.partyPhone} onPress={() => void Linking.openURL(whatsappLink(d.partyPhone, msg))} />
                <Button kind="ghost" label="Share" onPress={() => void Share.share({ message: msg })} />
                {d.kind === "invoice" ? <Button kind="ghost" label="Print" onPress={() => void Linking.openURL(printUrl(WEB, d.id))} /> : null}
              </Actions>
            ) : null}
          </>
        );
      }}</Async>
    </Screen>
  );
}
