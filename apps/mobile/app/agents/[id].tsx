import { useState } from "react";
import { Linking, Pressable, View } from "react-native";
import { useLocalSearchParams } from "expo-router";
import type { AccountBalance, CommissionAgentDetail, CommissionStatement, PartyPage, SalesDocPage } from "@dhagabook/shared";
import { useAccess } from "../../lib/access";
import { api } from "../../lib/client";
import { RuleList, RuleSheet } from "../../lib/commission-rules";
import { useLoad } from "../../lib/hooks";
import { digits, parseAmount } from "../../lib/forms";
import { friendlyError } from "../../lib/errors";
import { rupees, shortDate, todayIso } from "../../lib/format";
import { ActionSheet, ConfirmSheet } from "../../lib/sheets";
import { DateBox } from "../../lib/ui-forms";
import { BottomSheet, EditCard, KV, Select } from "../../lib/ui-items";
import { Actions, Async, Button, Chips, Field, IconButton, Note, Row, Screen, Txt, go, t } from "../../lib/ui";

const MODES = [{ value: "cash", label: "Cash" }, { value: "bank", label: "Bank" }, { value: "upi", label: "UPI" }, { value: "cheque", label: "Cheque" }];
const monthStart = () => `${todayIso().slice(0, 8)}01`;

/** An agent: commission summary, rules, statement, pay commission. Same calls as the web agent page. */
export default function Agent() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const [range, setRange] = useState<"month" | "all" | "dates">("month"), [dates, setDates] = useState({ from: monthStart(), to: todayIso() }), [drop, setDrop] = useState<{ id: string; ref: string } | null>(null), may = useAccess();
  const load = useLoad(async () => {
    const [d, st, custs, bills] = await Promise.all([
      api.get<CommissionAgentDetail>(`/commission/agents/${id}`),
      api.get<CommissionStatement>(`/commission/agents/${id}/statement`, range === "dates" ? dates : { from: range === "month" ? monthStart() : "2000-01-01", to: todayIso() }),
      api.get<PartyPage>("/parties", { kind: "customer", agentId: id, limit: 100 }).catch(() => ({ items: [], nextCursor: null }) as PartyPage),
      api.get<SalesDocPage>("/sales/docs", { kind: "invoice", agentId: id, limit: 10, page: 1 }).catch(() => ({ items: [], nextCursor: null }) as SalesDocPage),
    ]);
    return { d, st, custs: custs.items, bills };
  }, [id, range, dates.from, dates.to]);
  const [menu, setMenu] = useState(false);
  const [pay, setPay] = useState(false);
  const [rule, setRule] = useState(false);
  const [msg, setMsg] = useState("");

  return (
    <Screen title="Agent" back="/parties?kind=agent" refresh={load} right={<IconButton glyph="more" label="More" onPress={() => setMenu(true)} />}>
      <ActionSheet visible={menu} onClose={() => setMenu(false)} title={load.data?.d.agent.name} actions={[
        { label: "Edit agent", onPress: () => go(`/party/edit?id=${id}`) },
        { label: "Open as party (ledger, bills)", onPress: () => go(`/party/${id}`) },
      ]} />
      <Async load={load}>{({ d, st, custs, bills }) => {
        const a = d.agent;
        const phone = digits(a.phone);
        return (
          <>
            <View style={{ gap: 2 }}>
              <Txt size={22} weight="700">{a.name}</Txt>
              <Txt size={13} tone={t.muted}>{[a.city, a.phone].filter(Boolean).join(" · ")}</Txt>
            </View>
            <EditCard title="Commission" href={`/party/edit?id=${id}`}>
              <KV k="Default rate" v={`${a.commissionRate}% on ${a.commissionBasis === "billing" ? "billing" : "payment received"}`} />
              <KV k="Customers" v={String(a.customers)} /><KV k="Sales this month (before GST)" v={rupees(a.salesMonth)} />
              <KV k="Earned" v={rupees(a.earned - a.reversed)} /><KV k="Paid" v={rupees(a.paid)} />
              <KV k="Commission due" v={rupees(a.due)} />
            </EditCard>
            <Actions>
              <Button label="Pay commission" onPress={() => setPay(true)} disabled={a.due <= 0} />
              <Button kind="ghost" label="Call" disabled={!phone} onPress={() => void Linking.openURL(`tel:${phone}`)} />
            </Actions>
            {msg ? <Note>{msg}</Note> : null}

            <EditCard title={`Commission rules (${d.rules.length})`}>
              <Txt size={12} tone={t.muted}>The default rate applies to every sale. A rule pays a different rate for one customer, category or product; the most specific wins: product, then category, then customer.</Txt>
              <RuleList rules={d.rules} onRemove={(r) => { api.del(`/commission/rules/${r.id}`).then(load.reload, (x) => setMsg(friendlyError(x))); }} />
              <Button kind="ghost" label="Add a rule" onPress={() => setRule(true)} />
            </EditCard>

            <EditCard title={`Customers (${custs.length})`}>
              {custs.length === 0 ? <Txt size={13} tone={t.muted}>No customers use this agent yet. Pick this agent on a customer.</Txt> : custs.slice(0, 20).map((c, i) => <Row key={c.id} first={i === 0} title={c.name} sub={c.city || c.phone} right={c.owes > 0 ? rupees(c.owes) : "Settled"} rightSub={c.owes > 0 ? "to receive" : undefined} href={`/party/${c.id}`} />)}
            </EditCard>

            <EditCard title="Bills">
              {bills.items.length === 0 ? <Txt size={13} tone={t.muted}>No invoices carry this agent yet.</Txt> : bills.items.map((x, i) => <Row key={x.id} first={i === 0} title={x.partyName} sub={`${x.number} · ${shortDate(x.date)}`} right={rupees(x.total)} href={`/invoice/${x.id}`} />)}
              {(bills.found ?? 0) > bills.items.length ? <Txt size={12} tone={t.muted}>The latest {bills.items.length} of {bills.found} are shown.</Txt> : null}
            </EditCard>

            <EditCard title="Statement">
              <Chips value={range} onChange={setRange} items={[{ value: "month", label: "This month" }, { value: "all", label: "All time" }, { value: "dates", label: "Pick dates" }]} />
              {range === "dates" ? <View style={{ flexDirection: "row", gap: 10 }}><View style={{ flex: 1 }}><DateBox label="From" value={dates.from} max={dates.to} onChange={(from) => setDates({ ...dates, from })} /></View><View style={{ flex: 1 }}><DateBox label="To" value={dates.to} min={dates.from} onChange={(to) => setDates({ ...dates, to })} /></View></View> : null}
              <KV k="Opening due" v={rupees(st.opening)} /><KV k="Earned" v={rupees(st.earned)} /><KV k="Reversed" v={rupees(st.reversed)} /><KV k="Paid" v={rupees(st.paid)} /><KV k="Due" v={rupees(st.due)} />
              {st.rows.slice(-25).reverse().map((r, i) => (
                <Row key={r.id} first={i === 0} title={`${r.kind === "paid" ? "Paid" : r.kind === "reversed" ? "Reversed" : "Earned"} ${r.ref}`.trim()} sub={`${shortDate(r.date, true)}${r.party ? ` · ${r.party}` : ""}${r.rate ? ` · ${r.rate}% of ${rupees(r.base)}` : ""}`} right={rupees(r.amount)} href={r.invoiceId ? `/invoice/${r.invoiceId}` : undefined} onPress={r.invoiceId ? () => go(`/invoice/${r.invoiceId}`) : r.kind === "paid" && may.can("payments", "edit") ? () => setDrop({ id: r.id, ref: r.ref }) : undefined} />
              ))}
            </EditCard>
            <PayoutSheet id={id} due={a.due} visible={pay} onClose={() => setPay(false)} onDone={() => { setMsg("Commission payment recorded."); load.reload(); }} />
            <ConfirmSheet visible={!!drop} onClose={() => setDrop(null)} title={`Cancel payout ${drop?.ref ?? ""}?`} message="The commission becomes due again." confirmLabel="Cancel payout" onConfirm={async () => { await api.post(`/commission/payouts/${drop!.id}/cancel`, {}); setMsg("Payout cancelled."); load.reload(); }} />
            <RuleSheet visible={rule} onClose={() => setRule(false)} onAdd={async (r) => { await api.post(`/commission/agents/${id}/rules`, { scope: r.scope, targetId: r.targetId, rate: r.rate }); load.reload(); }} />
          </>
        );
      }}</Async>
    </Screen>
  );
}

function PayoutSheet({ id, due, visible, onClose, onDone }: { id: string; due: number; visible: boolean; onClose: () => void; onDone: () => void }) {
  const [amount, setAmount] = useState(""); const [mode, setMode] = useState("cash"); const [ref, setRef] = useState(""); const [note, setNote] = useState("");
  const [date, setDate] = useState(todayIso()), [account, setAccount] = useState("");
  const [busy, setBusy] = useState(false); const [error, setError] = useState("");
  const may = useAccess(), accs = useLoad(() => (visible ? api.get<AccountBalance[]>("/accounts/balances").catch(() => []) : Promise.resolve([])), [visible]);
  const pool = (accs.data ?? []).filter((a) => a.book === "gst" || may.ch), kind = mode === "cash" ? "cash" : "bank";
  const from = pool.find((a) => a.id === account) ?? pool.find((a) => a.kind === kind) ?? pool[0];
  const n = parseAmount(amount || String(due));
  async function go() {
    if (!n) return;
    setBusy(true); setError("");
    try { await api.post(`/commission/agents/${id}/payouts`, { amount: n, date, mode, reference: ref, note, accountId: from?.id }); setAmount(""); setRef(""); setNote(""); onClose(); onDone(); } catch (x) { setError(friendlyError(x)); } finally { setBusy(false); }
  }
  return (
    <BottomSheet visible={visible} title="Pay commission" onClose={onClose} footer={<Button label={n ? `Pay ${rupees(n)}` : "Pay"} onPress={() => void go()} busy={busy} disabled={!n} />}>
      <Field label={`Amount (due ${rupees(due)})`} value={amount} onChangeText={setAmount} keyboardType="decimal-pad" placeholder={String(due)} />
      <DateBox label="Date" value={date} max={todayIso()} onChange={setDate} />
      <Chips value={mode} onChange={(v) => { setMode(v); setAccount(""); }} items={MODES} />
      {pool.length ? <Select label="Paid from" value={from?.id ?? ""} onChange={setAccount} options={pool.map((a) => ({ value: a.id, label: a.name }))} /> : null}
      <Field label="Reference (optional)" value={ref} onChangeText={setRef} maxLength={60} />
      <Field label="Note (optional)" value={note} onChangeText={setNote} maxLength={200} autoCapitalize="sentences" />
      {error ? <Note bad>{error}</Note> : null}
    </BottomSheet>
  );
}
