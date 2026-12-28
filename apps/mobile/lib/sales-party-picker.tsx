import { useEffect, useState } from "react";
import { Pressable, View } from "react-native";
import type { PartyKind, PartyListItem } from "@dhagabook/shared";
import { api } from "./client";
import { useDebounced, useLoad } from "./hooks";
import { kvGet, kvSet } from "./store";
import { NewPartyFields } from "./new-party";
import { Sheet } from "./ui-sales";
import { Button, Field, Ico, Note, Txt, t } from "./ui";

export interface PickedParty { id: string; name: string; phone?: string }
type Kind = Extract<PartyKind, "customer" | "vendor">;

const KEY = (k: Kind) => `dhagabook.recent.${k}`;
/** The last few parties picked on this phone, newest first. */
async function loadRecent(kind: Kind): Promise<PickedParty[]> {
  try { const v = JSON.parse((await kvGet(KEY(kind))) ?? "[]") as PickedParty[]; return Array.isArray(v) ? v.filter((p) => p && typeof p.id === "string").slice(0, 6) : []; } catch { return []; }
}
const remember = async (kind: Kind, p: PickedParty) => kvSet(KEY(kind), JSON.stringify([p, ...(await loadRecent(kind)).filter((x) => x.id !== p.id)].slice(0, 6)));

/** The customer (or vendor) box on the bill screen: shows the chosen party, or opens a searchable list with recent ones first and "Add new" at the end. */
export function PartyDropdown({ kind, value, onChange, label, extra, none }: { kind: Kind; value: PickedParty | null; onChange: (p: PickedParty | null) => void; label?: string; extra?: string; /** Words for "nobody", when choosing nobody is allowed. */ none?: string }) {
  const [open, setOpen] = useState(false);
  const [q, setQ] = useState("");
  const dq = useDebounced(q);
  const [recent, setRecent] = useState<PickedParty[]>([]);
  const [adding, setAdding] = useState(false);
  const who = kind === "vendor" ? "supplier" : "customer";
  useEffect(() => { if (open) void loadRecent(kind).then(setRecent); }, [open, kind]);
  const hits = useLoad(() => (!open ? Promise.resolve([] as PartyListItem[]) : dq.trim() ? api.get<PartyListItem[]>("/parties/search", { q: dq.trim(), kind }) : api.get<{ items: PartyListItem[] }>("/parties", { kind, limit: 30 }).then((p) => p.items)), [open, dq, kind]);
  const close = () => { setOpen(false); setQ(""); setAdding(false); };
  const pick = (p: PickedParty) => { void remember(kind, p); onChange(p); close(); };

  const list = hits.data ?? [];
  const showRecent = !dq.trim() && recent.length > 0;
  return (
    <View style={{ gap: 6 }}>
      <Txt size={13} weight="600" tone={t.muted}>{label ?? (kind === "vendor" ? "Supplier" : "Customer")}</Txt>
      <Pressable accessibilityRole="button" accessibilityLabel={`Choose ${who}`} onPress={() => setOpen(true)}
        style={{ minHeight: 56, borderRadius: 16, borderWidth: 1, borderColor: value ? t.line : t.primary, backgroundColor: t.surface, paddingHorizontal: 14, paddingVertical: 8, flexDirection: "row", alignItems: "center", gap: 10 }}>
        <View style={{ flex: 1 }}>
          <Txt size={16} weight={value ? "700" : "500"} tone={value ? t.ink : t.muted}>{value?.name ?? `Select ${who}`}</Txt>
          {value && extra ? <Txt size={12} tone={t.muted}>{extra}</Txt> : null}
        </View>
        <Ico n="chevron" size={18} color={t.muted} />
      </Pressable>
      <Sheet visible={open} title={adding ? `New ${who}` : `Select ${who}`} onClose={close} top={adding ? undefined : <Field value={q} onChangeText={setQ} placeholder={`Search ${who} by name or phone`} autoFocus />}>
        {adding ? (
          <NewPartyFields kind={kind} typed={q} onDone={pick} onBack={() => setAdding(false)} />
        ) : (
          <>
            <Button kind="ghost" icon="plus" label={q.trim() ? `Add "${q.trim()}" as a new ${who}` : `Add new ${who}`} onPress={() => setAdding(true)} />
            {none && value ? <PartyRow name={none} on={false} onPress={() => { onChange(null); close(); }} /> : null}
            {showRecent ? <Txt size={12} weight="700" tone={t.muted}>RECENT</Txt> : null}
            {showRecent ? recent.map((p) => <PartyRow key={`r${p.id}`} name={p.name} sub={p.phone} on={p.id === value?.id} onPress={() => pick(p)} />) : null}
            {showRecent && list.length > 0 ? <Txt size={12} weight="700" tone={t.muted}>ALL {who.toUpperCase()}S</Txt> : null}
            {list.filter((p) => !showRecent || !recent.some((r) => r.id === p.id)).map((p) => <PartyRow key={p.id} name={p.name} sub={[p.city, p.phone].filter(Boolean).join(" · ")} on={p.id === value?.id} onPress={() => pick({ id: p.id, name: p.name, phone: p.phone })} />)}
            {hits.error ? <Note bad>{hits.error.message}</Note> : null}
            {!hits.loading && list.length === 0 && !hits.error ? <Note>{dq.trim() ? `No ${who} found. Add one above.` : `No ${who}s yet.`}</Note> : null}
          </>
        )}
      </Sheet>
    </View>
  );
}

function PartyRow({ name, sub, on, onPress }: { name: string; sub?: string; on: boolean; onPress: () => void }) {
  return (
    <Pressable accessibilityRole="button" onPress={onPress} style={{ minHeight: 52, borderRadius: 12, paddingHorizontal: 12, paddingVertical: 8, backgroundColor: on ? t.primaryTint : "transparent", justifyContent: "center" }}>
      <Txt size={15} weight="600">{name}</Txt>
      {sub ? <Txt size={12} tone={t.muted}>{sub}</Txt> : null}
    </Pressable>
  );
}
