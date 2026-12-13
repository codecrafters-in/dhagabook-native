import { useState } from "react";
import { Linking, Pressable, View } from "react-native";
import { useLocalSearchParams } from "expo-router";
import type { CategoryRow, CommissionAgentDetail, CommissionScope, CommissionStatement, PartyPage, ProductPage } from "@dhagabook/shared";
import { api } from "../../lib/client";
import { useDebounced, useLoad } from "../../lib/hooks";
import { digits, parseAmount } from "../../lib/forms";
import { friendlyError } from "../../lib/errors";
import { rupees, shortDate, todayIso } from "../../lib/format";
import { ActionSheet } from "../../lib/sheets";
import { BottomSheet, EditCard, KV, Select, SearchBar } from "../../lib/ui-items";
import { Actions, Async, Button, Chips, Field, IconButton, Note, Row, Screen, Txt, go, t } from "../../lib/ui";

const SCOPES: { value: CommissionScope; label: string }[] = [{ value: "customer", label: "Customer" }, { value: "category", label: "Category" }, { value: "product", label: "Product" }];
const MODES = [{ value: "cash", label: "Cash" }, { value: "bank", label: "Bank" }, { value: "upi", label: "UPI" }, { value: "cheque", label: "Cheque" }];
const monthStart = () => `${todayIso().slice(0, 8)}01`;

/** An agent: commission summary, rules, statement, pay commission. Same calls as the web agent page. */
export default function Agent() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const [range, setRange] = useState<"month" | "all">("month");
  const load = useLoad(async () => {
    const [d, st, custs] = await Promise.all([
      api.get<CommissionAgentDetail>(`/commission/agents/${id}`),
      api.get<CommissionStatement>(`/commission/agents/${id}/statement`, { from: range === "month" ? monthStart() : "2000-01-01", to: todayIso() }),
      api.get<PartyPage>("/parties", { kind: "customer", agentId: id, limit: 100 }).catch(() => ({ items: [], nextCursor: null }) as PartyPage),
    ]);
    return { d, st, custs: custs.items };
  }, [id, range]);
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
      <Async load={load}>{({ d, st, custs }) => {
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
              {d.rules.map((r) => (
                <View key={r.id} style={{ flexDirection: "row", alignItems: "center", gap: 8, minHeight: 48, borderTopWidth: 1, borderTopColor: t.line }}>
                  <View style={{ flex: 1 }}><Txt size={14} weight="600">{r.targetName}</Txt><Txt size={12} tone={t.muted}>{r.scope}</Txt></View>
                  <Txt size={14} weight="700">{r.rate}%</Txt>
                  <Pressable accessibilityLabel={`Remove rule for ${r.targetName}`} onPress={() => { api.del(`/commission/rules/${r.id}`).then(load.reload, (x) => setMsg(friendlyError(x))); }} style={{ minHeight: 44, minWidth: 60, alignItems: "center", justifyContent: "center" }}><Txt size={12} weight="700" tone={t.alert}>Remove</Txt></Pressable>
                </View>
              ))}
              <Button kind="ghost" label="Add a rule" onPress={() => setRule(true)} />
            </EditCard>

            <EditCard title={`Customers (${custs.length})`}>
              {custs.length === 0 ? <Txt size={13} tone={t.muted}>No customers use this agent yet. Pick this agent on a customer.</Txt> : custs.slice(0, 20).map((c, i) => <Row key={c.id} first={i === 0} title={c.name} sub={c.city || c.phone} right={c.owes > 0 ? rupees(c.owes) : "Settled"} rightSub={c.owes > 0 ? "to receive" : undefined} href={`/party/${c.id}`} />)}
            </EditCard>

            <EditCard title="Statement">
              <Chips value={range} onChange={setRange} items={[{ value: "month", label: "This month" }, { value: "all", label: "All time" }]} />
              <KV k="Opening due" v={rupees(st.opening)} /><KV k="Earned" v={rupees(st.earned)} /><KV k="Reversed" v={rupees(st.reversed)} /><KV k="Paid" v={rupees(st.paid)} /><KV k="Due" v={rupees(st.due)} />
              {st.rows.slice(-25).reverse().map((r, i) => (
                <Row key={r.id} first={i === 0} title={`${r.kind === "paid" ? "Paid" : r.kind === "reversed" ? "Reversed" : "Earned"} ${r.ref}`.trim()} sub={`${shortDate(r.date, true)}${r.party ? ` · ${r.party}` : ""}${r.rate ? ` · ${r.rate}% of ${rupees(r.base)}` : ""}`} right={rupees(r.amount)} href={r.invoiceId ? `/invoice/${r.invoiceId}` : undefined} />
              ))}
            </EditCard>
            <PayoutSheet id={id} due={a.due} visible={pay} onClose={() => setPay(false)} onDone={() => { setMsg("Commission payment recorded."); load.reload(); }} />
            <RuleSheet id={id} visible={rule} onClose={() => setRule(false)} onDone={load.reload} />
          </>
        );
      }}</Async>
    </Screen>
  );
}

function PayoutSheet({ id, due, visible, onClose, onDone }: { id: string; due: number; visible: boolean; onClose: () => void; onDone: () => void }) {
  const [amount, setAmount] = useState(""); const [mode, setMode] = useState("cash"); const [ref, setRef] = useState(""); const [note, setNote] = useState("");
  const [busy, setBusy] = useState(false); const [error, setError] = useState("");
  const n = parseAmount(amount || String(due));
  async function go() {
    if (!n) return;
    setBusy(true); setError("");
    try { await api.post(`/commission/agents/${id}/payouts`, { amount: n, date: todayIso(), mode, reference: ref, note }); setAmount(""); setRef(""); setNote(""); onClose(); onDone(); } catch (x) { setError(friendlyError(x)); } finally { setBusy(false); }
  }
  return (
    <BottomSheet visible={visible} title="Pay commission" onClose={onClose} footer={<Button label={n ? `Pay ${rupees(n)}` : "Pay"} onPress={() => void go()} busy={busy} disabled={!n} />}>
      <Field label={`Amount (due ${rupees(due)})`} value={amount} onChangeText={setAmount} keyboardType="decimal-pad" placeholder={String(due)} />
      <Chips value={mode} onChange={setMode} items={MODES} />
      <Field label="Reference (optional)" value={ref} onChangeText={setRef} maxLength={60} />
      <Field label="Note (optional)" value={note} onChangeText={setNote} maxLength={200} autoCapitalize="sentences" />
      {error ? <Note bad>{error}</Note> : null}
    </BottomSheet>
  );
}

function RuleSheet({ id, visible, onClose, onDone }: { id: string; visible: boolean; onClose: () => void; onDone: () => void }) {
  const [scope, setScope] = useState<CommissionScope>("customer");
  const [target, setTarget] = useState(""); const [rate, setRate] = useState(""); const [q, setQ] = useState("");
  const dq = useDebounced(q);
  const [busy, setBusy] = useState(false); const [error, setError] = useState("");
  const opts = useLoad(async (): Promise<{ value: string; label: string }[]> => {
    if (!visible) return [];
    if (scope === "customer") return (await api.get<PartyPage>("/parties", { kind: "customer", q: dq || undefined, limit: 30 })).items.map((p) => ({ value: p.id, label: p.name }));
    if (scope === "category") return (await api.get<CategoryRow[]>("/categories")).filter((c) => !c.archived).map((c) => ({ value: c.id, label: c.name }));
    return (await api.get<ProductPage>("/products", { q: dq || undefined, limit: 30 })).items.map((p) => ({ value: p.id, label: `${p.designNo} ${p.name}`.trim() }));
  }, [scope, dq, visible]);
  const r = Number(rate);
  async function save() {
    setBusy(true); setError("");
    try { await api.post(`/commission/agents/${id}/rules`, { scope, targetId: target, rate: r }); setTarget(""); setRate(""); onClose(); onDone(); } catch (x) { setError(friendlyError(x)); } finally { setBusy(false); }
  }
  return (
    <BottomSheet visible={visible} title="Add a commission rule" onClose={onClose} footer={<Button label="Save rule" onPress={() => void save()} busy={busy} disabled={!target || !(r >= 0 && r <= 100) || rate === ""} />}>
      <Chips value={scope} onChange={(v) => { setScope(v); setTarget(""); }} items={SCOPES} />
      {scope !== "category" ? <SearchBar value={q} onChange={setQ} placeholder={`Search ${scope}`} /> : null}
      <Async load={opts}>{(o) => <Select label={scope === "customer" ? "Customer" : scope === "category" ? "Category" : "Product"} value={target} onChange={setTarget} options={o} placeholder={`Choose a ${scope}`} />}</Async>
      <Field label="Rate (%)" value={rate} onChangeText={(v) => setRate(v.replace(/[^\d.]/g, ""))} keyboardType="decimal-pad" placeholder="2" />
      {error ? <Note bad>{error}</Note> : null}
    </BottomSheet>
  );
}
