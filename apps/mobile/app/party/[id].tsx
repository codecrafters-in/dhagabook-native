import { useEffect, useState } from "react";
import { Linking, View } from "react-native";
import { router, useLocalSearchParams } from "expo-router";
import { GST_STATES, whatsappLink, type LedgerRow, type OpenBill, type PartyDetail } from "@dhagabook/shared";
import { useAccess } from "../../lib/access";
import { api } from "../../lib/client";
import { setParty, startCart } from "../../lib/cart";
import { useLoad } from "../../lib/hooks";
import { digits } from "../../lib/forms";
import { friendlyError } from "../../lib/errors";
import { rupees, shortDate, todayIso } from "../../lib/format";
import { ActionSheet, ConfirmSheet, InfoSheet } from "../../lib/sheets";
import { Files, MergeSheet, OldBills } from "../../lib/party-parts";
import { PartyTabs } from "../../lib/party-tabs";
import { BottomSheet, EditCard, KV } from "../../lib/ui-items";
import { KIND_LABEL, statementText, termLabel } from "../../lib/party-logic";
import { Actions, Async, Badge, Button, Field, IconButton, Note, Screen, Txt, go, t } from "../../lib/ui";

/** One party: balance, everything done with them, their details, old bills and files (the web party page). */
export default function Party() {
  const { id } = useLocalSearchParams<{ id: string }>(), may = useAccess();
  const load = useLoad(() => api.get<PartyDetail>(`/parties/${id}`), [id]);
  const [book, setBook] = useState<"gst" | "ch">("gst");
  const ledger = useLoad(() => api.get<{ rows: LedgerRow[]; closing: number }>(`/parties/${id}/ledger`, { book }).catch(() => ({ rows: [] as LedgerRow[], closing: 0 })), [id, book]);
  const [menu, setMenu] = useState(false), [archive, setArchive] = useState(false), [remove, setRemove] = useState(false), [merge, setMerge] = useState(false);
  const [blocked, setBlocked] = useState(""), [msg, setMsg] = useState<{ text: string; bad?: boolean } | null>(null), [statement, setStatement] = useState<string | null>(null);
  const p = load.data, name = p?.name ?? "this party";
  const cust = !!p?.kinds.includes("customer"), vend = !!p?.kinds.includes("vendor"), vendor = vend && !cust, edit = may.can("parties", "edit"), del = may.can("parties", "delete"), live = !p?.archived;
  useEffect(() => { if (p && p.kinds.length === 1 && p.kinds[0] === "agent") router.replace(`/agents/${id}`); }, [p, id]);
  const reload = () => { load.reload(); ledger.reload(); };

  /** The API lists what is still open; show it in words instead of failing on the delete. */
  async function startDelete() {
    try {
      const { blockers } = await api.get<{ blockers: { text: string }[] }>(`/parties/${id}/delete-check`);
      if (blockers.length > 0) return setBlocked(`${blockers.slice(0, 3).map((b) => b.text).join("\n\n")}${blockers.length > 3 ? `\n\n...and ${blockers.length - 3} more.` : ""}\n\nYou can archive ${name} instead: it hides them and keeps the books.`);
      setRemove(true);
    } catch (x) { setBlocked(friendlyError(x)); }
  }
  async function writeStatement() {
    if (!p) return;
    const [open, print] = await Promise.all([api.get<OpenBill[]>(`/parties/${id}/open-bills`, { book: "gst", kind: vendor ? "payment" : "receipt" }).catch(() => []), api.get<{ company: { upiId: string; tradeName: string; legalName: string } }>("/print-profile").catch(() => null)]);
    const c = print?.company;
    setStatement(statementText(p, open, c?.upiId ? { id: c.upiId, name: c.tradeName || c.legalName || "" } : null, todayIso(), rupees, (d) => shortDate(d, true)));
  }
  const applyAdvance = async () => { try { const a = await api.post<{ applied: number }>(`/parties/${id}/apply-advance?book=${book}`, {}); setMsg({ text: a.applied ? `${rupees(a.applied)} of advance applied.` : "No open bill to apply the advance to." }); reload(); } catch (x) { setMsg({ text: friendlyError(x), bad: true }); } };
  const restore = async () => { try { await api.patch(`/parties/${id}`, { archived: false }); reload(); } catch (x) { setMsg({ text: friendlyError(x), bad: true }); } };
  const cart = (kind: "invoice" | "quotation" | "order") => { if (!p) return; startCart(kind); setParty({ id: p.id, name: p.name, phone: p.phone }); go(kind === "invoice" ? "/quick-sale" : `/quick-sale?kind=${kind}`); };
  const sell = cust && live && may.can("sales", "create"), pay = may.can("payments", "create"), buy = vend && live && may.can("purchase", "create");

  return (
    <Screen title="Party" back="/parties" refresh={load} right={<IconButton glyph="more" label="More" onPress={() => setMenu(true)} />}>
      <ActionSheet visible={menu} onClose={() => setMenu(false)} title={name} actions={[
        ...(edit ? [{ label: "Edit all details", onPress: () => go(`/party/edit?id=${id}`) }] : []),
        ...(sell ? [{ label: "New quote", onPress: () => cart("quotation") }, { label: "New order", onPress: () => cart("order") }] : []),
        ...(may.can("settings", "view") ? [{ label: "Messages sent", onPress: () => go(`/whatsapp/messages?q=${encodeURIComponent(name)}`) }] : []),
        ...(del && live ? [{ label: "Merge into another party", onPress: () => setMerge(true) }] : []),
        ...(edit ? [live ? { label: "Archive", onPress: () => setArchive(true) } : { label: "Take out of archive", onPress: () => void restore() }] : []),
        ...(del ? [{ label: "Delete", danger: true, onPress: () => void startDelete() }] : []),
      ]} />
      <ConfirmSheet visible={archive} onClose={() => setArchive(false)} title={`Archive ${name}?`} message={`They are hidden from lists and pickers. Bills and balances stay in your books.${p && (p.owes > 0 || p.owe > 0) ? ` There is still a balance${p.owes > 0 ? `: they owe you ${rupees(p.owes)}` : ""}${p.owe > 0 ? `${p.owes > 0 ? "," : ":"} you owe ${rupees(p.owe)}` : ""}.` : ""}`} confirmLabel="Archive"
        onConfirm={async () => { await api.patch(`/parties/${id}`, { archived: true }); router.replace("/parties"); }} />
      <ConfirmSheet visible={remove} onClose={() => setRemove(false)} title={`Delete ${name}?`} message="This removes them for good. It only works when they have no bills or payments." confirmLabel="Delete"
        onConfirm={async () => { await api.del(`/parties/${id}`); router.replace("/parties"); }} />
      <InfoSheet visible={!!blocked} title={`Cannot delete ${name}`} message={blocked} onClose={() => setBlocked("")} action={{ label: "Archive instead", onPress: () => setArchive(true) }} />
      <MergeSheet id={id} name={name} visible={merge} onClose={() => setMerge(false)} onDone={(to) => { setMerge(false); router.replace(`/party/${to}`); }} />
      <BottomSheet visible={statement !== null} title="Statement message" onClose={() => setStatement(null)} footer={<Button label="Open WhatsApp" onPress={() => { void Linking.openURL(whatsappLink(p?.phone ?? "", statement ?? "")); setStatement(null); }} />}>
        <Txt size={13} tone={t.muted}>{p?.phone ? `To ${name} (${p.phone}).` : "This party has no phone number. WhatsApp will ask you to choose a contact."} You can change the words before sending.</Txt>
        <Field value={statement ?? ""} onChangeText={setStatement} multiline style={{ minHeight: 180, textAlignVertical: "top", paddingTop: 12 }} autoCapitalize="sentences" />
      </BottomSheet>
      <Async load={load}>{(p) => {
        const phone = digits(p.phone), dual = cust && vend, net = Math.round((p.owes - p.owe) * 100) / 100;
        // Below zero on the ledger means money was paid ahead of the bills.
        const closing = ledger.data?.closing ?? null, advance = closing === null ? (vendor ? p.advOut : p.advIn) ?? 0 : vendor ? Math.max(0, closing) : Math.max(0, -closing);
        const left = p.creditLimit > 0 ? p.creditLimit - Math.max(0, closing !== null && book === "gst" ? closing : p.owes) : null;
        const boxes: Box[] = [
          ...(dual ? [{ label: "They owe you", value: rupees(p.owes), note: "Open invoices", tone: t.receive.text }, { label: "You owe them", value: rupees(p.owe), note: "Open vendor bills", tone: t.pay.text }, { label: "Net position", value: net === 0 ? "Settled" : rupees(Math.abs(net)), note: net === 0 ? "Nothing either way" : net > 0 ? "They owe you" : "You owe them" }]
            : [{ label: vendor ? "You owe" : cust ? "Owes you" : "Balance", value: rupees(vendor ? p.owe : p.owes), note: p.openings.length ? "With opening balance" : "Open bills", tone: vendor ? t.pay.text : t.receive.text }]),
          ...(advance > 0 ? [{ label: vendor ? "Paid in advance" : "Advance with you", value: rupees(advance), note: vendor ? "More than you owed" : "To set against a bill" }] : []),
          ...(cust ? [left !== null && left < 0 ? { label: "Over credit limit", value: rupees(-left), note: `Limit ${rupees(p.creditLimit)}`, tone: t.alert } : { label: "Credit left", value: left === null ? "No limit" : rupees(left), note: p.creditLimit ? `Limit ${rupees(p.creditLimit)}` : "No limit set" }] : []),
          { label: "Last payment", value: p.lastPayment ? rupees(p.lastPayment.amount) : "None", note: p.lastPayment ? shortDate(p.lastPayment.date, true) : "No payments yet" },
        ];
        return (
          <>
            <View style={{ gap: 4 }}>
              <View style={{ flexDirection: "row", alignItems: "center", gap: 8 }}><Txt size={22} weight="700" style={{ flexShrink: 1 }}>{p.name}</Txt>{p.archived ? <Badge label="Archived" /> : null}</View>
              <Txt size={13} tone={t.muted}>{[p.kinds.map((k) => KIND_LABEL[k]).join(" and "), cust ? (p.gstin ? "Business" : "Retail") : "", [p.city, p.stateCode ? GST_STATES[p.stateCode] : ""].filter(Boolean).join(", ")].filter(Boolean).join(" · ")}</Txt>
            </View>
            <Boxes items={boxes} />
            {msg ? <Note bad={msg.bad}>{msg.text}</Note> : null}
            <Actions>
              <Button kind="ghost" label="Call" disabled={!phone} onPress={() => void Linking.openURL(`tel:${phone}`)} />
              <Button kind="ghost" label="Send statement" onPress={() => void writeStatement()} />
            </Actions>
            {sell || (pay && cust && live) ? <Actions>
              {pay && cust && live ? <Button label="Receive payment" onPress={() => go(`/payment?partyId=${p.id}`)} /> : null}
              {sell ? <Button kind="ghost" label="New invoice" onPress={() => cart("invoice")} /> : null}
            </Actions> : null}
            {buy || (pay && vend) ? <Actions>
              {pay && vend ? <Button kind={cust ? "ghost" : "primary"} label="Make payment" onPress={() => go(`/payment?kind=payment&partyId=${p.id}`)} /> : null}
              {buy ? <Button kind="ghost" label="New vendor bill" onPress={() => go(`/purchase/new?partyId=${p.id}`)} /> : null}
            </Actions> : null}
            {pay && advance > 0 && !vendor ? <Button kind="ghost" label={`Apply ${rupees(advance)} advance`} onPress={() => void applyAdvance()} /> : null}
            <EditCard title="Details" href={edit ? `/party/edit?id=${p.id}` : undefined}>
              {([["Contact person", p.contactPerson], ["Phone", p.phone], ["Email", p.email], ["GSTIN", p.gstin], ["PAN", p.pan], ["Address", [p.address, p.city, p.pincode].filter(Boolean).join(", ")], ["Send goods to", p.deliveryAddress],
                ["Payment terms", termLabel(p.creditDays)], ["Price list", p.pricelistName], ["Agent", cust ? p.agentName || "Direct" : ""], ["Commission", p.kinds.includes("agent") ? `${p.commissionRate}% on ${p.commissionBasis === "billing" ? "billing" : "payment received"}` : ""],
                ["Bank", [p.bankAccountName, p.bankAccountNo, p.bankIfsc].filter(Boolean).join(" · ")], ...p.extra.map((e) => [e.label, e.value])] as [string, string][]).filter(([, v]) => v).map(([k, v]) => <KV key={k} k={k} v={v} />)}
            </EditCard>
            {p.kinds.includes("agent") ? <Button kind="ghost" label="Open agent commission" onPress={() => go(`/agents/${p.id}`)} /> : null}
            <PartyTabs p={p} vendor={vendor} ledger={ledger} book={book} setBook={setBook} reload={reload} />
            <OldBills id={p.id} openings={p.openings} vendorOnly={vendor} canEdit={may.can("parties", "create")} canDelete={del} reload={reload} />
            <Files kind="party" id={p.id} canEdit={edit} />
          </>
        );
      }}</Async>
    </Screen>
  );
}

interface Box { label: string; value: string; note: string; tone?: string }
/** Figures two in a row; a lone last one takes the whole width. */
const Boxes = ({ items }: { items: Box[] }) => (
  <View style={{ flexDirection: "row", flexWrap: "wrap", gap: 10 }}>
    {items.map((b) => (
      <View key={b.label} style={{ flexGrow: 1, flexBasis: "45%", backgroundColor: t.surface, borderWidth: 1, borderColor: t.line, borderRadius: 16, padding: 12, gap: 2 }}>
        <Txt size={12} weight="600" tone={t.muted}>{b.label}</Txt><Txt size={18} weight="700" tone={b.tone} lines={1}>{b.value}</Txt><Txt size={12} tone={t.muted} lines={1}>{b.note}</Txt>
      </View>
    ))}
  </View>
);
