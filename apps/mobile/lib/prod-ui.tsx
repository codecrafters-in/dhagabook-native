import { useState } from "react";
import { Pressable, View } from "react-native";
import { api } from "./client";
import { useDebounced, useLoad } from "./hooks";
import { Select, SheetFrame } from "./ui-forms";
import { Ico } from "./icons";
import { Badge, Field, Note, Txt, t } from "./ui";

interface VariantHit { variantId: string; label: string; unit?: string }

/** Search stock items (same call as web's variant picker: /stock/variants?q=). Shows the chosen item; tap to change; "None" unlinks. */
export function VariantSelect({ label, value, current, onChange, none = "None (not linked to stock)" }: { label: string; value: string; current?: string; onChange: (id: string, label: string, unit?: string) => void; none?: string }) {
  const [open, setOpen] = useState(false);
  const [q, setQ] = useState("");
  const dq = useDebounced(q, 250);
  const hits = useLoad(() => (dq.trim().length < 2 ? Promise.resolve([] as VariantHit[]) : api.get<VariantHit[]>("/stock/variants", { q: dq.trim() })), [dq]);
  return (
    <View style={{ gap: 6 }}>
      <Txt size={13} weight="600" tone={t.muted}>{label}</Txt>
      <Pressable accessibilityRole="button" accessibilityLabel={label} onPress={() => { setQ(""); setOpen(true); }}
        style={{ minHeight: 48, borderRadius: 14, borderWidth: 1, borderColor: t.line, backgroundColor: t.surface, paddingHorizontal: 14, flexDirection: "row", alignItems: "center", gap: 8 }}>
        <Txt size={15} tone={value ? t.ink : t.muted} style={{ flex: 1 }}>{value ? current || "Chosen item" : none}</Txt>
        <Ico n="search" size={18} color={t.muted} />
      </Pressable>
      <SheetFrame visible={open} title={label} onClose={() => setOpen(false)}>
        <Field value={q} onChangeText={setQ} placeholder="Type a design or size" autoFocus />
        <Pressable onPress={() => { onChange("", ""); setOpen(false); }} style={{ minHeight: 48, justifyContent: "center" }}><Txt tone={t.muted}>{none}</Txt></Pressable>
        {dq.trim().length < 2 ? <Note>Type at least 2 letters.</Note> : null}
        {hits.error ? <Note bad>{hits.error.message}</Note> : null}
        {(hits.data ?? []).map((h) => (
          <Pressable key={h.variantId} accessibilityRole="button" onPress={() => { onChange(h.variantId, h.label, h.unit); setOpen(false); }} style={{ minHeight: 52, justifyContent: "center", borderTopWidth: 1, borderTopColor: t.line }}>
            <Txt size={15} weight={h.variantId === value ? "700" : "500"} tone={h.variantId === value ? t.primary : t.ink}>{h.label}</Txt>
          </Pressable>
        ))}
        {!hits.loading && dq.trim().length >= 2 && (hits.data ?? []).length === 0 ? <Note>No stock item found.</Note> : null}
      </SheetFrame>
    </View>
  );
}

/** Godown dropdown (same list as web: /masters/godowns, archived ones left out). */
export function GodownSelect({ label, value, onChange, empty = "Default godown" }: { label: string; value: string; onChange: (id: string) => void; empty?: string }) {
  const list = useLoad(() => api.get<{ id: string; name: string; archived?: boolean }[]>("/masters/godowns"));
  return <Select label={label} value={value} onChange={(v) => onChange(v)} allowEmpty emptyLabel={empty} placeholder={empty} options={(list.data ?? []).filter((g) => !g.archived).map((g) => ({ value: g.id, label: g.name }))} />;
}

export const StatusBadge = ({ label, tone }: { label: string; tone: "muted" | "good" | "warn" }) => <Badge label={label} tone={tone} />;

/** Label and value on one line, for detail screens. */
export const Fact = ({ label, value }: { label: string; value: string }) => (
  <View style={{ flexDirection: "row", justifyContent: "space-between", gap: 12, minHeight: 28, alignItems: "center" }}>
    <Txt size={13} tone={t.muted}>{label}</Txt><Txt size={14} weight="600" style={{ flexShrink: 1, textAlign: "right" }}>{value || "-"}</Txt>
  </View>
);
