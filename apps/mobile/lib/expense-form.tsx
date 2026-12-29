import { useState, type ReactNode } from "react";
import { Image, Pressable, View } from "react-native";
import { router } from "expo-router";
import type { AccountBalance, ExpenseReport, ExpenseRow } from "@dhagabook/shared";
import { useAccess } from "./access";
import { toArchive } from "./archive-words";
import { api } from "./client";
import { friendlyError } from "./errors";
import { EXPENSE_MODES, kindHelp, kindsToOffer, savedId, type ExpenseMode } from "./expense-logic";
import { parseAmount } from "./forms";
import { rupees, shortDate, todayIso } from "./format";
import { useLoad } from "./hooks";
import { Files } from "./party-parts";
import { pickPhoto, type PickedFile } from "./pick-file";
import { ActionSheet, ConfirmSheet } from "./sheets";
import { DateField, Select } from "./ui-forms";
import { ActionBar, Button, Card, Field, Note, Screen, Txt, go, goBack, t } from "./ui";

/** A question in plain words, a line that explains it, and the box to answer in. */
function Ask({ q, help, children }: { q: string; help?: string; children: ReactNode }) {
  return <View style={{ gap: 8, paddingBottom: 8 }}><View style={{ gap: 2 }}><Txt size={15} weight="700">{q}</Txt>{help ? <Txt size={13} tone={t.muted}>{help}</Txt> : null}</View>{children}</View>;
}

/** Choices that wrap, so none of them is hidden off to the right. */
function Choices<V extends string>({ items, value, onChange }: { items: { value: V; label: string }[]; value: V | ""; onChange: (v: V) => void }) {
  return (
    <View style={{ flexDirection: "row", flexWrap: "wrap", gap: 8 }}>
      {items.map((i) => { const on = i.value === value; return (
        <Pressable key={i.value} accessibilityRole="button" accessibilityState={{ selected: on }} onPress={() => onChange(i.value)} style={{ minHeight: 44, justifyContent: "center", paddingHorizontal: 14, borderRadius: 22, borderWidth: 1, borderColor: on ? t.primary : t.line, backgroundColor: on ? t.primary : t.surface }}>
          <Txt size={14} weight="600" tone={on ? t.primaryOnColor : t.ink}>{i.label}</Txt>
        </Pressable>); })}
    </View>
  );
}

const NEW = "+ New type";

/** Add or change an expense. Every box says in plain words what goes in it, and the end says what saving will do. */
export function ExpenseForm({ row }: { row?: ExpenseRow }) {
  const a = useAccess(), canFile = a.can("payments", "edit");
  const [amount, setAmount] = useState(row ? String(row.amount) : ""), [category, setCategory] = useState(row?.category ?? ""), [typing, setTyping] = useState(false), [paidTo, setPaidTo] = useState(row?.paidTo ?? ""), [note, setNote] = useState(row?.note ?? "");
  const [mode, setMode] = useState<ExpenseMode>((EXPENSE_MODES.some((m) => m.value === row?.mode) ? row!.mode : "cash") as ExpenseMode), [date, setDate] = useState(row?.date.slice(0, 10) ?? todayIso()), [accountId, setAccountId] = useState(row?.accountId ?? "");
  const [photo, setPhoto] = useState<PickedFile | null>(null), [pick, setPick] = useState(false), [kept, setKept] = useState("");
  const [busy, setBusy] = useState(false), [error, setError] = useState(""), [del, setDel] = useState(false);
  const used = useLoad(() => api.get<ExpenseReport>("/expenses-report", { from: "2020-01-01", to: todayIso() }).then((r) => r.categories));
  const accounts = useLoad(() => api.get<AccountBalance[]>("/accounts/balances").then((l) => (row && !l.some((x) => x.id === row.accountId) ? [...l, { id: row.accountId, name: row.accountName, kind: row.mode === "cash" ? "cash" : "bank", book: row.book, balance: 0, last4: "", note: "", lastMatchedAt: null } as AccountBalance] : l)));
  // The main book comes first, so an expense never goes to the second book by itself.
  const pool = (accounts.data ?? []).filter((x) => (x.book === "gst" || a.ch || x.id === row?.accountId)).sort((x, y) => Number(x.book === "ch") - Number(y.book === "ch"));
  const want = mode === "cash" ? "cash" : "bank";
  const acct = pool.find((x) => x.id === accountId && (x.kind === want || x.id === row?.accountId)) ?? pool.find((x) => x.kind === want) ?? pool[0];
  const amt = parseAmount(amount), cat = category.trim(), ready = !!amt && !!cat;

  async function save() {
    if (!amt || !cat) return;
    if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) return setError("Choose the date.");
    if (!acct) return setError("Add a cash or bank account first.");
    setBusy(true); setError("");
    const body = { mode, accountId: acct.id, category: cat, amount: amt, paidTo: paidTo.trim(), note: note.trim(), date };
    const day = () => api.get<ExpenseReport>("/expenses-report", { from: date, to: date }).then((r) => r.items);
    try {
      if (row) { await api.put(`/expenses/${row.id}`, body); return router.replace("/payments?tab=expense"); }
      const before = photo ? await day() : [];
      await api.post("/expenses", body);
      if (photo) {
        // The expense is in: from here on a failure is about the photo only, and must not invite a second save.
        try {
          const id = savedId(before, await day(), body);
          if (!id) throw new Error("The photo could not be added.");
          await api.post("/attachments", { kind: "expense", entityId: id, name: photo.name, mime: photo.mime, data: photo.base64 });
        } catch (x) { return setKept(friendlyError(x)); }
      }
      goBack("/payments?tab=expense");
    } catch (x) { setError(friendlyError(x)); } finally { setBusy(false); }
  }
  const take = async (from: "camera" | "gallery") => { setError(""); try { const p = await pickPhoto(from); if (p) setPhoto(p); } catch (x) { setError(friendlyError(x)); } };

  if (kept) return <Screen title="Expense saved" back="/payments?tab=expense"><Card title="The expense is saved, but not its photo"><Note bad>{kept}</Note><Note>Do not add the expense again. Open it from the list of expenses and add the photo there.</Note><Button label="Open expenses" onPress={() => router.replace("/payments?tab=expense")} /></Card></Screen>;

  const kinds = kindsToOffer(row?.category ?? "", used.data ?? []), own = typing || (!!cat && !kinds.includes(category));
  const left = acct && amt ? acct.balance - amt : 0;
  return (
    <Screen title={row ? "Edit expense" : "Add expense"} back="/payments?tab=expense"
      bottom={<View>{error ? <View style={{ paddingHorizontal: 12, paddingTop: 8 }}><Note bad>{error}</Note></View> : null}<ActionBar><Button label={row ? "Save changes" : amt ? `Save expense of ${rupees(amt)}` : "Save expense"} onPress={() => void save()} busy={busy} disabled={!ready} /></ActionBar></View>}>
      {row ? null : (
        <View style={{ gap: 2, paddingHorizontal: 14, paddingTop: 12, paddingBottom: 2, borderRadius: 14, backgroundColor: t.primaryTint }}>
          <Txt size={14} weight="700">Money your business spent</Txt>
          <Txt size={13}>Like rent, tea, petrol or the light bill.</Txt>
          <Pressable accessibilityRole="button" onPress={() => router.replace("/payment?kind=payment")} style={{ minHeight: 44, justifyContent: "center" }}><Txt size={13} weight="700" tone={t.primary}>Paying a supplier for goods? Use Pay supplier</Txt></Pressable>
        </View>
      )}
      <Card>
        <Ask q="How much did you spend?"><Field accessibilityLabel="Amount" value={amount} onChangeText={setAmount} keyboardType="decimal-pad" placeholder="₹0" style={{ fontSize: 24, fontWeight: "700", minHeight: 56 }} /></Ask>
        <Ask q="What was it for?" help={own ? "Write a short name. It is offered here next time." : cat ? kindHelp(category) : "Choose one. Reports add up each type."}>
          <Choices value={own ? NEW : category} onChange={(v) => { if (v === NEW) { setTyping(true); setCategory(""); } else { setTyping(false); setCategory(v); } }} items={[...kinds, NEW].map((c) => ({ value: c, label: c }))} />
          {own ? <Field accessibilityLabel="New type of expense" value={category} onChangeText={(v) => { setTyping(true); setCategory(v); }} autoCapitalize="sentences" placeholder="Like Packing material" maxLength={60} autoFocus={typing} /> : null}
        </Ask>
        <Ask q="When did you pay?"><DateField value={date} onChange={setDate} quick={[0, -1]} /></Ask>
      </Card>
      <Card>
        <Ask q="How did you pay?" help={EXPENSE_MODES.find((m) => m.value === mode)?.help}><Choices value={mode} onChange={setMode} items={EXPENSE_MODES} /></Ask>
        <Ask q="Which account did the money go from?" help={acct && acct.kind !== want ? `You have no ${want} account yet, so ${acct.name} is used.` : "Its balance goes down by this amount."}>
          {pool.length ? <Select value={acct?.id ?? ""} onChange={setAccountId} options={pool.filter((x) => x.kind === want || x.id === acct?.id).map((x) => ({ value: x.id, label: `${x.last4 ? `${x.name} •••• ${x.last4}` : x.name}${x.book === "ch" ? " (second book)" : ""}` }))} />
            : accounts.data ? <Button kind="ghost" label="Add a cash or bank account" onPress={() => go("/cash-bank")} /> : accounts.error ? <Note bad>{accounts.error.message}</Note> : null}
        </Ask>
      </Card>
      <Card title="More details" sub="You can leave these empty.">
        <Ask q="Who did you pay?" help="The person or shop that got the money."><Field accessibilityLabel="Paid to" value={paidTo} onChangeText={setPaidTo} autoCapitalize="words" placeholder="Like Ramesh Tea Stall" maxLength={80} /></Ask>
        <Ask q="Note" help="Anything to remember later."><Field accessibilityLabel="Note" value={note} onChangeText={setNote} autoCapitalize="sentences" placeholder="Like December rent" maxLength={300} /></Ask>
        {!row && canFile ? (
          <Ask q="Photo of the bill" help="Keep it as proof. Only your team sees it.">
            {photo ? <Image source={{ uri: `data:${photo.mime};base64,${photo.base64}` }} accessibilityLabel="Photo of the bill" resizeMode="cover" style={{ width: "100%", height: 160, borderRadius: 14 }} /> : null}
            {photo ? <View style={{ flexDirection: "row", gap: 10 }}><View style={{ flex: 1 }}><Button kind="ghost" label="Change" onPress={() => setPick(true)} /></View><View style={{ flex: 1 }}><Button kind="ghost" label="Remove" onPress={() => setPhoto(null)} /></View></View> : <Button kind="ghost" icon="image" label="Add a photo" onPress={() => setPick(true)} />}
          </Ask>
        ) : null}
      </Card>
      {row ? <Files kind="expense" id={row.id} canEdit={canFile} title="Bill photo and notes" /> : null}
      {!row && ready && acct ? (
        <Card title="What happens when you save">
          <Txt size={14}>{`${rupees(amt)} for ${cat}${paidTo.trim() ? `, paid to ${paidTo.trim()},` : ""} goes out of ${acct.name} on ${shortDate(date, true)}.`}</Txt>
          <Txt size={13} tone={left < 0 ? t.alert : t.muted}>{left < 0 ? `${acct.name} has only ${rupees(acct.balance)} in the app. Check the amount and the account. You can still save.` : `${acct.name} will have ${rupees(left)} left.`}</Txt>
        </Card>
      ) : null}
      {row ? <Button kind="danger" label="Delete expense" onPress={() => setDel(true)} /> : null}
      <ActionSheet visible={pick} title="Photo of the bill" onClose={() => setPick(false)} actions={[{ label: "Take a photo", onPress: () => void take("camera") }, { label: "Choose a photo", onPress: () => void take("gallery") }]} />
      <ConfirmSheet visible={del} onClose={() => setDel(false)} title="Delete this expense?" message={toArchive("The money goes back into the account.")} confirmLabel="Delete"
        onConfirm={async () => { await api.del(`/expenses/${row!.id}`); router.replace("/payments?tab=expense"); }} />
    </Screen>
  );
}
