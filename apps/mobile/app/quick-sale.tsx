import { useEffect, useState } from "react";
import { View } from "react-native";
import { router, useLocalSearchParams } from "expo-router";
import type { PartyContext, SalesDoc, StockSummaryRow } from "@dhagabook/shared";
import { api, idemKey } from "../lib/client";
import { cartTotals, clearCart, removeLine, setParty, setVendorBillNo, startCart, useCart } from "../lib/cart";
import { useLoad } from "../lib/hooks";
import { meters, rupees } from "../lib/format";
import { PartyPicker } from "../lib/party-picker";
import { Button, Card, Field, Note, Row, Screen, Txt, go, t } from "../lib/ui";

/** New sale (default) or new purchase bill (`?kind=bill`). */
export default function QuickSale() {
  const params = useLocalSearchParams<{ kind?: string }>();
  const want = params.kind === "bill" ? "bill" : "invoice";
  useEffect(() => { startCart(want); }, [want]);
  const cart = useCart();
  const buying = cart.kind === "bill";
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const ctx = useLoad(() => (cart.party ? api.get<PartyContext>(buying ? "/purchase/party-context" : "/sales/party-context", { partyId: cart.party.id }) : Promise.resolve(null)), [cart.party?.id, buying]);
  const totals = cartTotals(cart.lines);

  async function confirm() {
    if (!cart.party) return;
    setBusy(true); setError("");
    try {
      const [godown] = await api.get<StockSummaryRow[]>("/stock/summary");
      if (!godown) throw new Error("Add a godown on the web app first.");
      const body = { partyId: cart.party.id, godownId: godown.godownId, book: "gst", lines: cart.lines.map((l) => ({ variantId: l.variantId, qty: l.qty, rate: l.rate, taxPct: l.taxPct })), ...(buying ? { vendorBillNo: cart.vendorBillNo.trim() } : {}) };
      const doc = await api.post<SalesDoc>(buying ? "/purchase/bills" : "/sales/invoices", body, idemKey());
      clearCart();
      router.replace(`/invoice/${doc.id}${buying ? "?kind=bill" : ""}`);
    } catch (x) { setError((x as Error).message); } finally { setBusy(false); }
  }

  return (
    <Screen title={buying ? "New purchase" : "New bill"} back={buying ? "/purchase" : "/invoices"}>
      <PartyPicker kind={buying ? "vendor" : "customer"} value={cart.party} onChange={setParty} />
      <Card title="Items" action={{ label: "+ Add item", href: "/item-picker" }}>
        {cart.lines.length === 0 ? <Note>No items yet. Tap Add item.</Note> : cart.lines.map((l, i) => (
          <Row key={l.variantId} first={i === 0} title={l.label} sub={`${meters(l.qty)} × ${rupees(l.rate)}`} right={rupees(l.qty * l.rate)} rightSub="Remove" onPress={() => removeLine(l.variantId)} />
        ))}
      </Card>
      {buying ? <Field label="Vendor bill no. (optional)" value={cart.vendorBillNo} onChangeText={setVendorBillNo} /> : null}
      <Card>
        <Line label="Subtotal" value={rupees(totals.subtotal)} />
        <Line label="GST" value={rupees(totals.tax)} />
        <Line label="Round off" value={rupees(totals.roundOff)} />
        {!buying && ctx.data ? <Line label="Payment terms" value={`${ctx.data.creditDays} days`} /> : null}
        <Line label="Total" value={rupees(totals.total)} big />
      </Card>
      {error ? <Note bad>{error}</Note> : null}
      <Button label={buying ? "Save purchase" : "Confirm bill"} onPress={() => void confirm()} busy={busy} disabled={!cart.party || cart.lines.length === 0} />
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
