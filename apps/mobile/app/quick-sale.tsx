import { useEffect, useState } from "react";
import { View } from "react-native";
import { router, useLocalSearchParams } from "expo-router";
import type { PartyContext, SalesDoc, StockSummaryRow } from "@dhagabook/shared";
import { api, idemKey } from "../lib/client";
import { cartTotals, clearCart, isSalesDoc, removeLine, setKind, setNote, setParty, setValidTill, setVendorBillNo, startCart, useCart } from "../lib/cart";
import { useLoad } from "../lib/hooks";
import { addDays } from "../lib/forms";
import { friendlyError } from "../lib/errors";
import { meters, rupees, todayIso } from "../lib/format";
import { PartyPicker } from "../lib/party-picker";
import { Button, Card, Chips, Field, Note, Row, Screen, Txt, go, t } from "../lib/ui";

/** New sale (default) or new purchase bill (`?kind=bill`). */
export default function QuickSale() {
  const params = useLocalSearchParams<{ kind?: string }>();
  const want = params.kind === "bill" ? "bill" : params.kind === "quotation" ? "quotation" : params.kind === "order" ? "order" : "invoice";
  useEffect(() => { startCart(want); }, [want]);
  const cart = useCart();
  const buying = cart.kind === "bill";
  const doc = isSalesDoc(cart.kind);
  const noun = { invoice: "bill", bill: "purchase", quotation: "quote", order: "order" }[cart.kind];
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const ctx = useLoad(() => (cart.party ? api.get<PartyContext>(buying ? "/purchase/party-context" : "/sales/party-context", { partyId: cart.party.id }) : Promise.resolve(null)), [cart.party?.id, buying]);
  const totals = cartTotals(cart.lines);

  async function confirm() {
    if (!cart.party) return;
    setBusy(true); setError("");
    try {
      const lines = cart.lines.map((l) => ({ variantId: l.variantId, qty: l.qty, rate: l.rate, taxPct: l.taxPct }));
      if (doc) {
        const made = await api.post<SalesDoc>("/sales/docs", { kind: cart.kind, partyId: cart.party.id, note: cart.note.trim(), lines, ...(cart.kind === "quotation" ? { validTill: cart.validTill || addDays(todayIso(), 7) } : {}) });
        clearCart();
        router.replace(`/invoice/${made.id}`);
        return;
      }
      const [godown] = await api.get<StockSummaryRow[]>("/stock/summary");
      if (!godown) throw new Error("Add a godown on the web app first.");
      const body = { partyId: cart.party.id, godownId: godown.godownId, book: "gst", lines, ...(buying ? { vendorBillNo: cart.vendorBillNo.trim() } : {}) };
      const made = await api.post<SalesDoc>(buying ? "/purchase/bills" : "/sales/invoices", body, idemKey());
      clearCart();
      router.replace(`/invoice/${made.id}${buying ? "?kind=bill" : ""}`);
    } catch (x) { setError(friendlyError(x)); } finally { setBusy(false); }
  }

  return (
    <Screen title={`New ${noun}`} back={buying ? "/purchase" : "/invoices"}>
      {!buying ? <Chips value={cart.kind} onChange={setKind} items={[{ value: "invoice", label: "Invoice" }, { value: "quotation", label: "Quote" }, { value: "order", label: "Order" }]} /> : null}
      <PartyPicker kind={buying ? "vendor" : "customer"} value={cart.party} onChange={setParty} />
      <Card title="Items" action={{ label: "+ Add item", href: "/item-picker" }}>
        {cart.lines.length === 0 ? <Note>No items yet. Tap Add item.</Note> : cart.lines.map((l, i) => (
          <Row key={l.variantId} first={i === 0} title={l.label} sub={`${meters(l.qty)} × ${rupees(l.rate)}`} right={rupees(l.qty * l.rate)} rightSub="Remove" onPress={() => removeLine(l.variantId)} />
        ))}
      </Card>
      {buying ? <Field label="Vendor bill no. (optional)" value={cart.vendorBillNo} onChangeText={setVendorBillNo} /> : null}
      {cart.kind === "quotation" ? <Field label="Valid till (yyyy-mm-dd)" value={cart.validTill || addDays(todayIso(), 7)} onChangeText={setValidTill} keyboardType="numbers-and-punctuation" maxLength={10} /> : null}
      {doc ? <Field label="Notes (optional)" value={cart.note} onChangeText={setNote} autoCapitalize="sentences" /> : null}
      <Card>
        <Line label="Subtotal" value={rupees(totals.subtotal)} />
        <Line label="GST" value={rupees(totals.tax)} />
        <Line label="Round off" value={rupees(totals.roundOff)} />
        {cart.kind === "invoice" && ctx.data ? <Line label="Payment terms" value={`${ctx.data.creditDays} days`} /> : null}
        <Line label="Total" value={rupees(totals.total)} big />
      </Card>
      {error ? <Note bad>{error}</Note> : null}
      <Button label={buying ? "Save purchase" : cart.kind === "quotation" ? "Save quote" : cart.kind === "order" ? "Save order" : "Confirm bill"} onPress={() => void confirm()} busy={busy} disabled={!cart.party || cart.lines.length === 0} />
      <Button kind="ghost" label="Add item" onPress={() => go("/item-picker")} />
    </Screen>
  );
}

const Line = ({ label, value, big }: { label: string; value: string; big?: boolean }) => (
  <View style={{ flexDirection: "row", justifyContent: "space-between", alignItems: "center", minHeight: 28 }}>
    <Txt size={big ? 16 : 14} weight={big ? "700" : "400"} tone={big ? t.ink : t.muted}>{label}</Txt>
    <Txt size={big ? 20 : 14} weight="700">{value}</Txt>
  </View>
);
