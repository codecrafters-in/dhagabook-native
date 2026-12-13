import { useEffect, useRef, useState } from "react";
import { View } from "react-native";
import { router, useLocalSearchParams, type Href } from "expo-router";
import { roundQty, type SalesDoc, type SalesDocPage } from "@dhagabook/shared";
import { api } from "../../lib/client";
import { friendlyError } from "../../lib/errors";
import { useDebounced, useLoad } from "../../lib/hooks";
import { CN_TYPES, cnBody, cnMissing, leftToReturn, returnValue, type CnType } from "../../lib/cn-logic";
import { rupees, shortDate } from "../../lib/format";
import { Select } from "../../lib/ui-forms";
import { Button, Card, Chips, Empty, Field, Note, Row, Screen, Txt, t } from "../../lib/ui";

/** New credit note against an invoice: goods returned (per line), or a rate difference, discount or extra charge. */
export default function NewCreditNote() {
  const { invoice } = useLocalSearchParams<{ invoice?: string }>();
  const [inv, setInv] = useState<SalesDoc | null>(null);
  const [q, setQ] = useState("");
  const dq = useDebounced(q);
  const [type, setType] = useState<CnType>("return");
  const [back, setBack] = useState<Record<string, number>>({});
  const [reason, setReason] = useState("");
  const [amount, setAmount] = useState("");
  const [restock, setRestock] = useState(true);
  const [godownId, setGodownId] = useState("");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const [tried, setTried] = useState(false);
  const key = useRef(`cn-${Date.now()}-${Math.random().toString(36).slice(2)}`);
  const godowns = useLoad(() => api.get<{ id: string; name: string }[]>("/masters/godowns"));
  const found = useLoad(() => (inv || !dq.trim() ? Promise.resolve(null) : api.get<SalesDocPage>("/sales/docs", { kind: "invoice", q: dq.trim(), book: "gst", limit: 15 })), [dq, inv?.id]);
  useEffect(() => { if (invoice) void api.get<SalesDoc>(`/sales/docs/${invoice}`).then(setInv, (x) => setError(friendlyError(x))); }, [invoice]);
  // Goods go back to the godown they left from, else the first one.
  useEffect(() => {
    const g = godowns.data ?? [];
    setGodownId(inv?.godownId && g.some((x) => x.id === inv.godownId) ? inv.godownId : g[0]?.id ?? "");
  }, [inv, godowns.data]);

  const lines = inv ? inv.lines.map((l) => ({ l, left: leftToReturn(l.qty, inv.credited[l.variantId] ?? 0) })) : [];
  const val = returnValue(lines.map(({ l }) => ({ variantId: l.variantId, qty: l.qty, taxable: l.taxable, tax: l.tax })), back);
  const missing = cnMissing(type, { picked: val.picked, amount, reason });

  async function save() {
    if (!inv) return;
    if (missing) return setTried(true);
    setBusy(true); setError("");
    try {
      const b = cnBody(type, { reason, amount, back, restock, godownId });
      const made = await api.post<SalesDoc>(`/sales/docs/${inv.id}/${b.path}`, b.body, key.current);
      router.replace((type === "debit" ? `/invoice/${made.id}` : `/credit-notes/${made.id}`) as Href);
    } catch (x) { setError(friendlyError(x)); setBusy(false); }
  }

  return (
    <Screen title="New credit note" back="/credit-notes">
      <Card title="Against which invoice">
        {inv ? <Row first title={inv.number} sub={`${inv.partyName} · ${shortDate(inv.date, true)} · ${rupees(inv.total)}`} right={<Txt size={14} weight="600" tone={t.primary}>Change</Txt>} onPress={() => { setInv(null); setBack({}); }} /> : (
          <>
            <Field value={q} onChangeText={setQ} placeholder="Invoice number or customer" autoFocus />
            {(found.data?.items ?? []).filter((d) => d.status !== "cancelled").map((d, i) => <Row key={d.id} first={i === 0} title={`${d.number} · ${d.partyName}`} sub={`${shortDate(d.date)} · ${rupees(d.total)}`} onPress={() => void api.get<SalesDoc>(`/sales/docs/${d.id}`).then(setInv, (x) => setError(friendlyError(x)))} />)}
            {!dq.trim() ? <Empty title="Find the invoice" hint="Search for the invoice the goods came back on." /> : null}
          </>
        )}
      </Card>
      {inv ? (
        <>
          <Card title="What is this credit for">
            <Chips value={type} onChange={setType} items={CN_TYPES} />
            {type === "rate_difference" ? <Note>Price was too high on the invoice.</Note> : null}
          </Card>
          {type === "return" ? (
            <Card title="Items returned" action={undefined}>
              <Button kind="ghost" label="Return all" onPress={() => setBack(Object.fromEntries(lines.filter((x) => x.left > 0).map(({ l, left }) => [l.variantId, left])))} />
              {lines.map(({ l, left }, i) => (
                <View key={l.id} style={{ flexDirection: "row", alignItems: "center", gap: 10, minHeight: 60, borderTopWidth: i === 0 ? 0 : 1, borderTopColor: t.line, paddingTop: i === 0 ? 0 : 8 }}>
                  <View style={{ flex: 1 }}>
                    <Txt size={14} weight="600">{l.label || l.name}</Txt>
                    <Txt size={12} tone={t.muted}>Sold {roundQty(l.qty)} {l.unit} · returned before {inv.credited[l.variantId] ?? 0}</Txt>
                  </View>
                  <Field aria-label={`Return of ${l.label}`} value={back[l.variantId] ? String(back[l.variantId]) : ""} placeholder={`max ${left}`} editable={left > 0} keyboardType="decimal-pad"
                    onChangeText={(x) => { const n = Number(x); setBack({ ...back, [l.variantId]: Number.isFinite(n) ? Math.min(Math.max(0, n), left) : 0 }); }} style={{ width: 92, textAlign: "right" }} />
                </View>
              ))}
              <Field label="Reason" value={reason} onChangeText={setReason} autoCapitalize="sentences" placeholder="For example: colour fade, 12 m returned" maxLength={300} />
              {(godowns.data ?? []).length > 0 ? <Select label="Put the goods back in" value={godownId} options={(godowns.data ?? []).map((g) => ({ value: g.id, label: g.name }))} onChange={setGodownId} /> : null}
              <Chips value={restock ? "yes" : "no"} onChange={(v) => setRestock(v === "yes")} items={[{ value: "yes", label: "Back in stock" }, { value: "no", label: "Not back in stock" }]} />
              <Txt size={14}>Credit {rupees(val.value)} + tax {rupees(val.tax)} = <Txt size={14} weight="700">{rupees(val.total)}</Txt></Txt>
              <Note>The final amount is rounded to the rupee when saved.</Note>
            </Card>
          ) : (
            <Card title={type === "debit" ? "Amount to charge" : "Amount to credit"}>
              <Field label="Amount before GST" value={amount} onChangeText={setAmount} keyboardType="decimal-pad" placeholder="0" />
              <Note>GST is added at the invoice's own rates.</Note>
              <Field label="Reason" value={reason} onChangeText={setReason} autoCapitalize="sentences" maxLength={300} />
            </Card>
          )}
          {tried && missing ? <Note bad>{missing}</Note> : null}
          {error ? <Note bad>{error}</Note> : null}
          <Button label="Save credit note" onPress={() => void save()} busy={busy} />
        </>
      ) : error ? <Note bad>{error}</Note> : null}
    </Screen>
  );
}
