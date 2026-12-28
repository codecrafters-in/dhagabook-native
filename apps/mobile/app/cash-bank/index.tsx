import { ArchiveFold } from "../../lib/archive-list";
import { useState } from "react";
import { Pressable, View } from "react-native";
import type { AccountBalance, TransferItem } from "@dhagabook/shared";
import { toArchive } from "../../lib/archive-words";
import { api } from "../../lib/client";
import { useLoad } from "../../lib/hooks";
import { AddAccountSheet, TransferSheet } from "../../lib/cf-cash";
import { accountName } from "../../lib/cf-logic";
import { rupees, shortDate } from "../../lib/format";
import { Paged } from "../../lib/list";
import { Ico } from "../../lib/icons";
import { ActionSheet, ConfirmSheet } from "../../lib/sheets";
import { Actions, Async, Button, Card, Empty, Label, Row, Screen, Txt, go, t } from "../../lib/ui";

/** Cash and bank: every account with its balance, money transfers between them, and a tap into each account's passbook. */
export default function CashBank() {
  const load = useLoad(async () => {
    const [accounts, transfers] = await Promise.all([api.get<AccountBalance[]>("/accounts/balances"), api.get<TransferItem[]>("/account-transfers").catch(() => [] as TransferItem[])]);
    return { accounts, transfers };
  });
  const [add, setAdd] = useState(false), [tr, setTr] = useState(false), [edit, setEdit] = useState<TransferItem | null>(null);
  const [menu, setMenu] = useState<TransferItem | null>(null), [drop, setDrop] = useState<TransferItem | null>(null);
  return (
    <Screen title="Cash and bank" refresh={load}>
      <Async load={load}>{({ accounts, transfers }) => {
        const sorted = [...accounts].sort((a, b) => (a.kind === b.kind ? 0 : a.kind === "cash" ? -1 : 1));
        const total = accounts.reduce((s, a) => s + a.balance, 0);
        return (
          <>
            <Actions>
              <Button label="Transfer money" onPress={() => setTr(true)} disabled={accounts.length < 2} />
              <Button kind="ghost" label="Add account" onPress={() => setAdd(true)} />
            </Actions>
            {accounts.length === 0 ? <Empty title="No accounts yet" hint="Add your cash and bank accounts." /> : (
              <>
                <View style={{ backgroundColor: t.receive.bg, borderRadius: 16, padding: 14 }}><Txt size={12} weight="600" tone={t.receive.text}>Total in cash and bank</Txt><Txt size={24} weight="700">{rupees(total)}</Txt></View>
                <Card>
                  {sorted.map((a, i) => (
                    <Row key={a.id} first={i === 0} title={accountName(a)} sub={a.kind === "cash" ? "Cash" : a.lastMatchedAt ? `Bank, last matched ${shortDate(a.lastMatchedAt.slice(0, 10))}` : "Bank"}
                      right={<Txt size={15} weight="700" tone={a.balance < 0 ? t.alert : t.ink}>{rupees(a.balance)}</Txt>} onPress={() => go(`/cash-bank/${a.id}`)} />
                  ))}
                </Card>
              </>
            )}
            {transfers.length > 0 ? (
              <View style={{ gap: 8 }}>
                <Label>Recent transfers</Label>
                <Paged all={transfers} by={[]} size={10}>{(page) => <Card>
                  {page.map((x, i) => (
                    <Row key={x.id} first={i === 0} title={`${x.fromName} to ${x.toName}`} sub={`${shortDate(x.date)}${x.note ? ` · ${x.note}` : ""}`} right={rupees(x.amount)}
                      onPress={() => setMenu(x)} lead={<Ico n="swap" size={18} color={t.muted} />} />
                  ))}
                </Card>}</Paged>
              </View>
            ) : null}
            <Pressable accessibilityRole="button" onPress={() => go("/payments")} style={{ minHeight: 44, justifyContent: "center" }}><Txt size={13} weight="600" tone={t.primary}>See payments and expenses</Txt></Pressable>
            <AddAccountSheet visible={add} onClose={() => setAdd(false)} onDone={load.reload} />
            <TransferSheet visible={tr || !!edit} editing={edit} accounts={accounts} onClose={() => { setTr(false); setEdit(null); }} onDone={load.reload} />
          </>
        );
      }}</Async>
      <ArchiveFold kinds="account,transfer" onChange={load.reload} />
      <ActionSheet visible={!!menu} title={menu ? `${menu.fromName} to ${menu.toName}, ${rupees(menu.amount)}` : undefined} onClose={() => setMenu(null)}
        actions={menu ? [{ label: "Edit transfer", onPress: () => setEdit(menu) }, { label: "Delete", danger: true, onPress: () => setDrop(menu) }] : []} />
      <ConfirmSheet visible={!!drop} title="Delete this transfer?" message={drop ? `The ${rupees(drop.amount)} transfer from ${drop.fromName} to ${drop.toName} is taken out and both balances go back as they were. ${toArchive()}` : undefined}
        confirmLabel="Delete" onConfirm={async () => { if (drop) { await api.del(`/account-transfers/${drop.id}`); load.reload(); } }} onClose={() => setDrop(null)} />
    </Screen>
  );
}
