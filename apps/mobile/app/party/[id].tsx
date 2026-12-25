import { useEffect, useState } from "react";
import { Linking, Pressable, View } from "react-native";
import { router, useLocalSearchParams } from "expo-router";
import { whatsappLink, type LedgerRow, type PartyDetail, type SalesDocPage } from "@dhagabook/shared";
import { api } from "../../lib/client";
import { setParty, startCart } from "../../lib/cart";
import { useLoad } from "../../lib/hooks";
import { digits } from "../../lib/forms";
import { friendlyError } from "../../lib/errors";
import { rupees, shortDate } from "../../lib/format";
import { ActionSheet, ConfirmSheet, InfoSheet } from "../../lib/sheets";
import { PartyPlaces } from "../../lib/party-places";
import { EditCard, KV } from "../../lib/ui-items";
import { KIND_LABEL, termLabel } from "../../lib/party-logic";
import { Actions, Async, Button, Card, IconButton, Label, Row, Screen, Txt, go, t } from "../../lib/ui";

const KIND: Record<string, string> = { invoice: "Invoice", bill: "Bill", receipt: "Received", payment: "Paid", opening: "Opening", credit_note: "Credit note", debit_note: "Debit note" };

export default function Party() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const load = useLoad(async () => {
    const [p, led, recent] = await Promise.all([
      api.get<PartyDetail>(`/parties/${id}`),
      api.get<{ rows: LedgerRow[]; closing: number }>(`/parties/${id}/ledger`).catch(() => ({ rows: [] as LedgerRow[], closing: 0 })),
      api.get<SalesDocPage>("/sales/docs", { partyId: id, limit: 12 }).catch(() => ({ items: [], nextCursor: null }) as SalesDocPage),
    ]);
    return { p, led, recent: recent.items.filter((d) => d.kind === "invoice" || d.kind === "bill").slice(0, 5) };
  }, [id]);
  const [menu, setMenu] = useState(false);
  const [archive, setArchive] = useState(false);
  const [remove, setRemove] = useState(false);
  const [blocked, setBlocked] = useState("");
  const name = load.data?.p.name ?? "this party";
  useEffect(() => { const k = load.data?.p.kinds; if (k && k.length === 1 && k[0] === "agent") router.replace(`/agents/${id}`); }, [load.data, id]);

  /** The API lists what is still open; show it in words instead of failing on the delete. */
  async function startDelete() {
    try {
      const { blockers } = await api.get<{ blockers: { text: string }[] }>(`/parties/${id}/delete-check`);
      if (blockers.length > 0) return setBlocked(`${blockers.slice(0, 3).map((b) => b.text).join("\n\n")}${blockers.length > 3 ? `\n\n...and ${blockers.length - 3} more.` : ""}\n\nYou can archive ${name} instead: it hides them and keeps the books.`);
      setRemove(true);
    } catch (x) { setBlocked(friendlyError(x)); }
  }

  return (
    <Screen title="Party" back="/parties" refresh={load} right={<IconButton glyph="more" label="More" onPress={() => setMenu(true)} />}>
      <ActionSheet visible={menu} onClose={() => setMenu(false)} title={name} actions={[
        { label: "Edit all details", onPress: () => go(`/party/edit?id=${id}`) },
        { label: "Archive", onPress: () => setArchive(true) },
        { label: "Delete", danger: true, onPress: () => void startDelete() },
      ]} />
      <ConfirmSheet visible={archive} onClose={() => setArchive(false)} title={`Archive ${name}?`} message="They are hidden from lists and pickers. Bills and balances stay in your books." confirmLabel="Archive"
        onConfirm={async () => { await api.patch(`/parties/${id}`, { archived: true }); router.replace("/parties"); }} />
      <ConfirmSheet visible={remove} onClose={() => setRemove(false)} title={`Delete ${name}?`} message="This removes them for good. It only works when they have no bills or payments." confirmLabel="Delete"
        onConfirm={async () => { await api.del(`/parties/${id}`); router.replace("/parties"); }} />
      <InfoSheet visible={!!blocked} title={`Cannot delete ${name}`} message={blocked} onClose={() => setBlocked("")} action={{ label: "Archive instead", onPress: () => setArchive(true) }} />
      <Async load={load}>{({ p, led, recent }) => {
        const phone = digits(p.phone);
        const vendor = p.kinds.includes("vendor") && !p.kinds.includes("customer");
        const owesUs = p.owes > 0 || (p.owe === 0 && !vendor);
        const amount = owesUs ? p.owes : p.owe;
        const bill = () => { startCart(vendor ? "bill" : "invoice"); setParty({ id: p.id, name: p.name, phone: p.phone }); go(vendor ? "/quick-sale?kind=bill" : "/quick-sale"); };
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
            {!vendor ? <Actions>
              <Button kind="ghost" label="New quote" onPress={() => { startCart("quotation"); setParty({ id: p.id, name: p.name, phone: p.phone }); go("/quick-sale?kind=quotation"); }} />
              <Button kind="ghost" label="New order" onPress={() => { startCart("order"); setParty({ id: p.id, name: p.name, phone: p.phone }); go("/quick-sale?kind=order"); }} />
            </Actions> : null}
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
            <EditCard title="Details" href={`/party/edit?id=${p.id}`}>
              <KV k="Type" v={p.kinds.map((k) => KIND_LABEL[k]).join(", ")} />
              {p.contactPerson ? <KV k="Contact" v={p.contactPerson} /> : null}
              <KV k="GSTIN" v={p.gstin} />
              <KV k="Address" v={[p.address, p.city, p.pincode].filter(Boolean).join(", ")} />
              {p.deliveryAddress ? <KV k="Deliver to" v={p.deliveryAddress} /> : null}
              {p.email ? <KV k="Email" v={p.email} /> : null}
              <KV k="Payment terms" v={termLabel(p.creditDays)} />
              {p.creditLimit ? <KV k="Credit limit" v={rupees(p.creditLimit)} /> : null}
              {p.pricelistName ? <KV k="Price list" v={p.pricelistName} /> : null}
              {p.kinds.includes("customer") ? <Pressable accessibilityRole="button" disabled={!p.agentId} onPress={() => p.agentId && go(`/agents/${p.agentId}`)} style={{ minHeight: 32 }}><KV k="Agent" v={p.agentName || "Direct (no agent)"} /></Pressable> : null}
              {p.kinds.includes("agent") ? <KV k="Commission" v={`${p.commissionRate}% on payments received`} /> : null}
              {p.kinds.includes("transporter") ? <KV k="Vehicle" v={p.extra.find((e) => e.label === "Vehicle number")?.value ?? ""} /> : null}
              {p.bankAccountNo ? <KV k="Bank" v={`${p.bankAccountName} · ${p.bankAccountNo} · ${p.bankIfsc}`} /> : null}
              {p.extra.filter((e) => e.label !== "Vehicle number").map((e) => <KV key={e.label} k={e.label} v={e.value} />)}
              {p.notes ? <Txt size={13} tone={t.muted}>{p.notes}</Txt> : null}
            </EditCard>
            <PartyPlaces id={p.id} />
            {p.kinds.includes("agent") ? <Button kind="ghost" label="Open agent commission" onPress={() => go(`/agents/${p.id}`)} /> : null}
          </>
        );
      }}</Async>
    </Screen>
  );
}
