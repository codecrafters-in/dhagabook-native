import { useState } from "react";
import type { CategoryRow, CommissionScope, PartyPage, ProductPage } from "@dhagabook/shared";
import { Pressable, View } from "react-native";
import { api } from "./client";
import { friendlyError } from "./errors";
import { useDebounced, useLoad } from "./hooks";
import { BottomSheet } from "./ui-items";
import { Select } from "./ui-forms";
import { Async, Button, Chips, Field, Note, Txt, t } from "./ui";

const SCOPES: { value: CommissionScope; label: string }[] = [{ value: "customer", label: "Customer" }, { value: "category", label: "Category" }, { value: "product", label: "Product" }];
/** A rate of its own for one customer, category or product; `id` is set once it is saved. */
export interface DraftRule { id?: string; scope: CommissionScope; targetId: string; targetName: string; rate: number }

/** The rules one under the other, each with Remove. */
export const RuleList = ({ rules, onRemove }: { rules: DraftRule[]; onRemove?: (r: DraftRule) => void }) => (
  <>
    {rules.length ? null : <Txt size={13} tone={t.muted}>No rules yet. Every sale earns the default rate.</Txt>}
    {rules.map((r) => (
      <View key={`${r.scope}${r.targetId}`} style={{ flexDirection: "row", alignItems: "center", gap: 8, minHeight: 48, borderTopWidth: 1, borderTopColor: t.line }}>
        <View style={{ flex: 1 }}><Txt size={14} weight="600">{r.targetName}</Txt><Txt size={12} tone={t.muted}>{SCOPES.find((x) => x.value === r.scope)?.label}</Txt></View>
        <Txt size={14} weight="700">{r.rate}%</Txt>
        {onRemove ? <Pressable accessibilityRole="button" accessibilityLabel={`Remove rule for ${r.targetName}`} onPress={() => onRemove(r)} style={{ minHeight: 44, minWidth: 60, alignItems: "center", justifyContent: "center" }}><Txt size={12} weight="700" tone={t.alert}>Remove</Txt></Pressable> : null}
      </View>
    ))}
  </>
);

export function RuleSheet({ visible, onClose, onAdd }: { visible: boolean; onClose: () => void; /** Saves the rule, or keeps it on a form until that is saved. */ onAdd: (r: DraftRule) => Promise<void> | void }) {
  const [scope, setScope] = useState<CommissionScope>("customer");
  const [picked, setPicked] = useState<{ value: string; label: string } | null>(null), target = picked?.value ?? ""; const [rate, setRate] = useState(""); const [q, setQ] = useState("");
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
    try { await onAdd({ scope, targetId: target, targetName: picked?.label ?? "", rate: r }); setPicked(null); setRate(""); onClose(); } catch (x) { setError(friendlyError(x)); } finally { setBusy(false); }
  }
  return (
    <BottomSheet visible={visible} title="Add a commission rule" onClose={onClose} footer={<Button label="Save rule" onPress={() => void save()} busy={busy} disabled={!target || !(r >= 0 && r <= 100) || rate === ""} />}>
      <Chips value={scope} onChange={(v) => { setScope(v); setPicked(null); setQ(""); }} items={SCOPES} />
      <Async load={opts}>{(o) => <Select label={scope === "customer" ? "Customer" : scope === "category" ? "Category" : "Product"} value={target} onChange={(v) => setPicked(o.find((x) => x.value === v) ?? picked)} options={picked && !o.some((x) => x.value === picked.value) ? [picked, ...o] : o} onSearch={scope === "category" ? undefined : setQ} placeholder={`Choose a ${scope}`} />}</Async>
      <Field label="Rate (%)" value={rate} onChangeText={(v) => setRate(v.replace(/[^\d.]/g, ""))} keyboardType="decimal-pad" placeholder="2" />
      {error ? <Note bad>{error}</Note> : null}
    </BottomSheet>
  );
}
