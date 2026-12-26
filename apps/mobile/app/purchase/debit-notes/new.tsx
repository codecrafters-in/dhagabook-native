import { useEffect, useRef, useState } from "react";
import { View } from "react-native";
import { router, useLocalSearchParams, type Href } from "expo-router";
import type { SalesDoc, SalesDocItem, SalesDocPage } from "@dhagabook/shared";
import { api, idemKey } from "../../../lib/client";
import { friendlyError } from "../../../lib/errors";
import { useDebounced, useLoad } from "../../../lib/hooks";
import { inr, rupees, shortDate } from "../../../lib/format";
import { canReturn, debitValue } from "../../../lib/purchase-calc";
import { Select, Stepper } from "../../../lib/ui-forms";
import { Button, Card, Field, Note, Row, Screen, Txt, t } from "../../../lib/ui";

/** New debit note: pick the vendor bill, enter the quantity of each item returned (or none for a money claim), say why. */
export default function NewDebitNote() {
  const preset = useLocalSearchParams<{ bill?: string }>().bill;
  const [q, setQ] = useState("");
  const dq = useDebounced(q);
  const [bill, setBill] = useState<SalesDoc | null>(null);
  const [qty, setQty] = useState<Record<string, number>>({});
  const [reason, setReason] = useState("");
  const [godownId, setGodownId] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const key = useRef(idemKey());
  const godowns = useLoad(() => api.get<{ id: string; name: string }[]>("/masters/godowns"));
  const found = useLoad(() => (bill || dq.trim().length === 0 ? Promise.resolve([] as SalesDocItem[]) : api.get<SalesDocPage>("/purchase/docs", { kind: "bill", q: dq.trim(), limit: 8 }).then((p) => p.items.filter((b) => b.status !== "cancelled" && b.status !== "draft"))), [dq, bill?.id]);
  const recent = useLoad(() => (bill ? Promise.resolve([] as SalesDocItem[]) : api.get<SalesDocPage>("/purchase/docs", { kind: "bill", limit: 6 }).then((p) => p.items.filter((b) => b.status !== "cancelled" && b.status !== "draft"))), [bill?.id]);
  async function pick(id: string) {
    try { const b = await api.get<SalesDoc>(`/purchase/docs/${id}`); setBill(b); setQty({}); setError(""); setGodownId(b.godownId ?? ""); } catch (x) { setError(friendlyError(x)); }
  }
  useEffect(() => { if (preset) void pick(preset); }, [preset]);
  useEffect(() => { if (!godownId && godowns.data?.[0] && !bill) setGodownId(godowns.data[0].id); }, [godowns.data, bill]);

  const lines = bill ? bill.lines.map((l) => ({ l, q: qty[l.variantId] ?? 0 })).filter((x) => x.q > 0) : [];
  const amount = bill ? debitValue(bill, qty) : 0;
  const ready = !!bill && lines.length > 0 && reason.trim().length >= 3;
  async function save() {
    if (!bill || !ready) return;
    setBusy(true); setError("");
    try {
      const d = await api.post<SalesDoc>(`/sales/docs/${bill.id}/credit-note`, { reason: reason.trim(), godownId: godownId || null, lines: lines.map(({ l, q: n }) => ({ variantId: l.variantId, qty: n })) }, key.current);
      router.replace(`/purchase/debit-notes/${d.id}` as Href);
    } catch (x) { setError(friendlyError(x)); setBusy(false); }
  }
  const shownBills = dq.trim() ? (found.data ?? []) : (recent.data ?? []);
  return (
    <Screen title="New purchase return" back="/purchase/debit-notes">
      <Card title="Against which bill?">
        {bill ? (
          <Row first title={`${bill.number} · ${bill.partyName}`} sub={`${shortDate(bill.date, true)} · ${rupees(bill.total)}`} right={<Txt size={14} weight="600" tone={t.primary}>Change</Txt>} onPress={() => { setBill(null); setQ(""); }} />
        ) : (
          <>
            <Field value={q} onChangeText={setQ} placeholder="Bill number or supplier" autoFocus />
            {shownBills.map((b, i) => <Row key={b.id} first={i === 0} title={`${b.number} · ${b.partyName}`} sub={shortDate(b.date, true)} right={rupees(b.total)} onPress={() => void pick(b.id)} />)}
            {dq.trim() && !found.loading && shownBills.length === 0 ? <Note>No bill matches.</Note> : null}
          </>
        )}
      </Card>
      {bill ? (
        <Card title="Items returned">
          {bill.lines.map((l, i) => {
            const left = canReturn(bill, l);
            return (
              <View key={l.id} style={{ flexDirection: "row", alignItems: "center", gap: 8, paddingTop: i === 0 ? 0 : 8, borderTopWidth: i === 0 ? 0 : 1, borderTopColor: t.line }}>
                <View style={{ flex: 1 }}><Txt size={14} weight="600">{l.label}</Txt><Txt size={12} tone={t.muted}>billed {inr(l.qty)} · can return {inr(left)}</Txt></View>
                {left > 0 ? <Stepper value={qty[l.variantId] ?? 0} onChange={(n) => setQty({ ...qty, [l.variantId]: Math.min(left, n) })} /> : <Txt size={12} tone={t.muted}>All returned</Txt>}
              </View>
            );
          })}
          <View style={{ flexDirection: "row", justifyContent: "space-between", alignItems: "center", minHeight: 32 }}><Txt weight="700">Purchase return value</Txt><Txt size={20} weight="700">{rupees(amount)}</Txt></View>
        </Card>
      ) : null}
      <Field label="Reason" value={reason} onChangeText={setReason} autoCapitalize="sentences" placeholder="Shade mismatch, short length..." />
      {bill && (godowns.data?.length ?? 0) > 0 ? <Select label="Take returned stock out of" value={godownId} allowEmpty emptyLabel="Do not change stock (money claim only)" placeholder="Do not change stock (money claim only)" options={(godowns.data ?? []).map((g) => ({ value: g.id, label: g.name }))} onChange={setGodownId} /> : null}
      {!ready ? <Note>{!bill ? "Choose a bill to continue." : lines.length === 0 ? "Enter a return quantity for at least one item." : "Write the reason (at least 3 letters)."}</Note> : null}
      {error ? <Note bad>{error}</Note> : null}
      <Button label="Create purchase return" onPress={() => void save()} busy={busy} disabled={!ready} />
    </Screen>
  );
}
