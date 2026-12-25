import { useState } from "react";
import { View } from "react-native";
import { router, useLocalSearchParams } from "expo-router";
import type { AccountBalance, AccountInfo, BankEntry, TransferItem } from "@dhagabook/shared";
import { useAccess } from "../../lib/access";
import { api } from "../../lib/client";
import { useLoad } from "../../lib/hooks";
import { BankDetailsSheet, TransferSheet } from "../../lib/cf-cash";
import { accountName, passbook } from "../../lib/cf-logic";
import { friendlyError } from "../../lib/errors";
import { rupees, shortDate } from "../../lib/format";
import { ActionSheet, ConfirmSheet } from "../../lib/sheets";
import { SheetFrame } from "../../lib/ui-forms";
import { Async, Badge, Button, Card, Empty, Field, IconButton, Note, Row, Screen, Txt, t } from "../../lib/ui";

/** One account's passbook: its statement lines and the transfers in and out, newest first. */
export default function Passbook() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const load = useLoad(async () => {
    const [balances, infos, open, matched, transfers] = await Promise.all([
      api.get<AccountBalance[]>("/accounts/balances"), api.get<AccountInfo[]>("/accounts"),
      api.get<BankEntry[]>("/bank-entries", { accountId: id, status: "open" }).catch(() => [] as BankEntry[]),
      api.get<BankEntry[]>("/bank-entries", { accountId: id, status: "matched" }).catch(() => [] as BankEntry[]),
      api.get<TransferItem[]>("/account-transfers").catch(() => [] as TransferItem[]),
    ]);
    return { account: balances.find((a) => a.id === id), balances, info: infos.find((a) => a.id === id) ?? null, lines: passbook(id, [...open, ...matched], transfers) };
  }, [id]);
  const [menu, setMenu] = useState(false), [rename, setRename] = useState(false), [name, setName] = useState(""), [bank, setBank] = useState(false), [archive, setArchive] = useState(false), [del, setDel] = useState(false), [tr, setTr] = useState(false);
  const [error, setError] = useState(""), canDel = useAccess().can("payments", "delete");
  async function saveName() {
    setError("");
    if (!name.trim()) return setError("Enter a name.");
    try { await api.patch(`/accounts/${id}`, { name: name.trim() }); setRename(false); load.reload(); } catch (x) { setError(friendlyError(x)); }
  }
  return (
    <Screen title={load.data?.account ? accountName(load.data.account) : "Account"} back="/cash-bank" refresh={load} right={<IconButton glyph="more" label="More" onPress={() => setMenu(true)} />}>
      <Async load={load}>{({ account, balances, info, lines }) => !account ? <Empty title="Account not found" hint="It may have been archived." /> : (
        <>
          <View style={{ backgroundColor: t.primaryTint, borderRadius: 16, padding: 14 }}>
            <Txt size={12} weight="600" tone={t.muted}>{account.kind === "cash" ? "Cash balance" : "Bank balance"}</Txt>
            <Txt size={26} weight="700" tone={account.balance < 0 ? t.alert : t.ink}>{rupees(account.balance)}</Txt>
            {account.note ? <Txt size={12} tone={t.muted}>{account.note}</Txt> : null}
          </View>
          <Button label="Transfer from this account" onPress={() => setTr(true)} disabled={balances.length < 2} kind="ghost" />
          <Card title="Passbook">
            {lines.length === 0 ? <Empty title="No entries yet" hint="Transfers and imported bank lines show here." /> : lines.map((l, i) => (
              <Row key={l.key} first={i === 0} title={l.text || "Entry"} sub={`${shortDate(l.date, true)}`} right={<><Txt size={14} weight="700" tone={l.amount < 0 ? t.alert : t.receive.text}>{l.amount < 0 ? "-" : "+"}{rupees(Math.abs(l.amount))}</Txt><Badge label={l.tag} tone={l.tag === "To match" ? "warn" : "muted"} /></>} />
            ))}
          </Card>
          <Note>Payments and expenses paid from this account are in Payments. Import and match bank statements on the web app.</Note>
          <TransferSheet visible={tr} accounts={balances} onClose={() => setTr(false)} onDone={load.reload} />
          <BankDetailsSheet visible={bank} account={info} onClose={() => setBank(false)} onDone={load.reload} />
          <ActionSheet visible={menu} title={account.name} onClose={() => setMenu(false)} actions={[
            { label: "Rename", onPress: () => { setName(account.name); setRename(true); } }, { label: "Bank details", onPress: () => setBank(true) }, { label: "Archive", danger: true, onPress: () => setArchive(true) }, ...(canDel ? [{ label: "Delete account", danger: true, onPress: () => setDel(true) }] : [])]} />
          <ConfirmSheet visible={archive} title={`Archive ${account.name}?`} message={`It holds ${rupees(account.balance)}. It stops showing in lists and dropdowns; its history stays.`} confirmLabel="Archive"
            onConfirm={async () => { await api.patch(`/accounts/${id}`, { archived: true }); router.replace("/cash-bank"); }} onClose={() => setArchive(false)} />
          <ConfirmSheet visible={del} title={`Delete ${account.name}?`} message="Only an account that was never used can be deleted. Archive it instead if it has entries." confirmLabel="Delete account"
            onConfirm={async () => { await api.del(`/accounts/${id}`); router.replace("/cash-bank"); }} onClose={() => setDel(false)} />
        </>
      )}</Async>
      <SheetFrame visible={rename} title="Rename account" onClose={() => setRename(false)}>
        <Field label="Name" value={name} onChangeText={setName} autoCapitalize="words" maxLength={80} />
        {error ? <Note bad>{error}</Note> : null}
        <Button label="Save" onPress={() => void saveName()} />
      </SheetFrame>
    </Screen>
  );
}
