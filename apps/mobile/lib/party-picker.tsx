import { useState } from "react";
import { View } from "react-native";
import type { PartyKind, PartyListItem } from "@dhagabook/shared";
import { api } from "./client";
import { useDebounced, useLoad } from "./hooks";
import { isDuplicateMsg, phoneOk } from "./forms";
import { Button, Card, Field, Note, Row, Txt, t } from "./ui";

export interface PickedParty { id: string; name: string; phone?: string }

/** Choose a customer or vendor: recent ones, search, or add a new one on the spot. */
export function PartyPicker({ kind, value, onChange, title }: { kind: Extract<PartyKind, "customer" | "vendor">; value: PickedParty | null; onChange: (p: PickedParty | null) => void; title?: string }) {
  const [q, setQ] = useState("");
  const dq = useDebounced(q);
  const [adding, setAdding] = useState(false);
  const [name, setName] = useState("");
  const [phone, setPhone] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const who = kind === "vendor" ? "supplier" : "customer";
  const hits = useLoad(() => (value ? Promise.resolve([] as PartyListItem[]) : dq.trim().length > 0 ? api.get<PartyListItem[]>("/parties/search", { q: dq.trim(), kind }) : api.get<{ items: PartyListItem[] }>("/parties", { kind, limit: 6 }).then((p) => p.items)), [dq, kind, value?.id]);

  async function add(force = false) {
    if (!name.trim()) return setError("Enter a name.");
    if (!phoneOk(phone)) return setError("Phone needs at least 10 digits.");
    setBusy(true); setError("");
    try {
      const p = await api.post<{ id: string; name: string; phone?: string }>("/parties", { name: name.trim(), kinds: [kind], phone: phone.trim(), ...(force ? { force: true } : {}) });
      onChange({ id: p.id, name: p.name ?? name.trim(), phone: p.phone ?? phone.trim() });
      setAdding(false); setName(""); setPhone(""); setQ("");
    } catch (x) { setError((x as Error).message); } finally { setBusy(false); }
  }

  return (
    <Card title={title ?? (kind === "vendor" ? "Supplier" : "Customer")}>
      {value ? <Row first title={value.name} right={<Txt size={14} weight="600" tone={t.primary}>Change</Txt>} onPress={() => onChange(null)} /> : adding ? (
        <>
          <Field label="Name" value={name} onChangeText={setName} autoCapitalize="words" autoFocus />
          <Field label="Phone (optional)" value={phone} onChangeText={setPhone} keyboardType="phone-pad" />
          {error ? <Note bad>{error}</Note> : null}
          {isDuplicateMsg(error) ? <Button kind="ghost" label="Save anyway" onPress={() => void add(true)} busy={busy} /> : null}
          <Button label={`Save ${who}`} onPress={() => void add()} busy={busy} />
          <Button kind="ghost" label="Cancel" onPress={() => { setAdding(false); setError(""); }} />
        </>
      ) : (
        <>
          <Field value={q} onChangeText={setQ} placeholder={`Search ${who}`} />
          {(hits.data ?? []).map((p, i) => <Row key={p.id} first={i === 0} title={p.name} sub={p.city || p.phone} onPress={() => onChange({ id: p.id, name: p.name, phone: p.phone })} />)}
          {hits.error ? <Note bad>{hits.error.message}</Note> : null}
          <Row title={`+ Add new ${who}`} lead={<View />} onPress={() => { setAdding(true); setName(q); }} />
        </>
      )}
    </Card>
  );
}
