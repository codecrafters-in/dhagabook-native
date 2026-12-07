import { useState } from "react";
import { router } from "expo-router";
import type { PartyListItem, PartyContext, SalesDoc, StockSummaryRow } from "@dhagabook/shared";
import { api, idemKey } from "../lib/client";
import { cartTotals, clearCart, removeLine, setParty, useCart } from "../lib/cart";
import { useDebounced, useLoad } from "../lib/hooks";
import { meters, rupees } from "../lib/format";
import { Button, Card, Field, Note, Row, Screen, Txt, go, t } from "../lib/ui";

export default function QuickSale() {
  const cart = useCart();
  const [q, setQ] = useState("");
  const dq = useDebounced(q);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const hits = useLoad(() => (dq.length > 1 ? api.get<PartyListItem[]>("/parties/search", { q: dq, kind: "customer" }) : Promise.resolve([])), [dq]);
  const ctx = useLoad(() => (cart.party ? api.get<PartyContext>("/sales/party-context", { partyId: cart.party.id }) : Promise.resolve(null)), [cart.party?.id]);
  const totals = cartTotals(cart.lines);

  async function confirm() {
    if (!cart.party) return;
    setBusy(true); setError("");
    try {
      const [godown] = await api.get<StockSummaryRow[]>("/stock/summary");
      if (!godown) throw new Error("Add a godown on the web app first.");
      const doc = await api.post<SalesDoc>("/sales/invoices", {
        partyId: cart.party.id, godownId: godown.godownId, book: "gst",
        lines: cart.lines.map((l) => ({ variantId: l.variantId, qty: l.qty, rate: l.rate, taxPct: l.taxPct })),
      }, idemKey());
      clearCart();
      router.replace(`/invoice/${doc.id}`);
    } catch (x) { setError((x as Error).message); } finally { setBusy(false); }
  }

  return (
    <Screen title="New bill" back="/invoices">
      <Card title="Customer">
        {cart.party ? <Row first title={cart.party.name} right="Change" onPress={() => setParty(null)} /> : (
          <>
            <Field value={q} onChangeText={setQ} placeholder="Search customer" />
            {(hits.data ?? []).map((p, i) => <Row key={p.id} first={i === 0} title={p.name} sub={p.city} onPress={() => { setParty({ id: p.id, name: p.name }); setQ(""); }} />)}
          </>
        )}
      </Card>
      <Card title="Items" action={{ label: "Add item", href: "/item-picker" }}>
        {cart.lines.length === 0 ? <Note>No items yet.</Note> : cart.lines.map((l, i) => (
          <Row key={l.variantId} first={i === 0} title={l.label} sub={`${meters(l.qty)} × ${rupees(l.rate)}`} right={rupees(l.qty * l.rate)} onPress={() => removeLine(l.variantId)} />
        ))}
        {cart.lines.length > 0 ? <Note>Tap an item to remove it.</Note> : null}
      </Card>
      <Card>
        <Line label="Subtotal" value={rupees(totals.subtotal)} />
        <Line label="GST" value={rupees(totals.tax)} />
        <Line label="Round off" value={rupees(totals.roundOff)} />
        <Line label="Payment terms" value={ctx.data ? `${ctx.data.creditDays} days` : "-"} />
        <Line label="Total with GST" value={rupees(totals.total)} big />
      </Card>
      {error ? <Note bad>{error}</Note> : null}
      <Button label="Confirm" onPress={confirm} busy={busy} disabled={!cart.party || cart.lines.length === 0} />
      <Button kind="ghost" label="Add item" onPress={() => go("/item-picker")} />
    </Screen>
  );
}

const Line = ({ label, value, big }: { label: string; value: string; big?: boolean }) => (
  <Row first title={label} right={<Txt size={big ? 20 : 14} weight="700" tone={t.ink}>{value}</Txt>} />
);
