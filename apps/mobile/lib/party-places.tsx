import { useState } from "react";
import { View } from "react-native";
import type { PartyPlace } from "@dhagabook/shared";
import { useAccess } from "./access";
import { toArchive } from "./archive-words";
import { api } from "./client";
import { addressLine } from "./deliver-logic";
import { friendlyError } from "./errors";
import { useLoad } from "./hooks";
import { ConfirmSheet } from "./sheets";
import { Actions, Button, Card, Field, Note, Row, Txt, t } from "./ui";
import { SheetFrame } from "./ui-forms";

const blank = { label: "", address: "", city: "", pincode: "", contactName: "", phone: "" };
/** The extra shops, godowns and people of a party. An address here can be chosen on a bill as the delivery address. */
export function PartyPlaces({ id }: { id: string }) {
  const load = useLoad(() => api.get<PartyPlace[]>(`/parties/${id}/places`).catch(() => []), [id]), edit = useAccess().can("parties", "edit");
  const [add, setAdd] = useState<"address" | "contact" | null>(null), [f, setF] = useState(blank), [drop, setDrop] = useState<PartyPlace | null>(null), [err, setErr] = useState(""), [busy, setBusy] = useState(false);
  const rows = load.data ?? [];
  if (!rows.length && !edit) return null;
  const save = async () => {
    if (add === "address" && !f.address.trim() && !f.city.trim()) return setErr("Enter the address.");
    if (add === "contact" && !f.contactName.trim() && !f.phone.trim()) return setErr("Enter the name or the phone number.");
    setBusy(true); setErr("");
    try { await api.post(`/parties/${id}/places`, { ...f, kind: add }); setAdd(null); load.reload(); } catch (x) { setErr(friendlyError(x)); } finally { setBusy(false); }
  };
  const start = (k: "address" | "contact") => { setF(blank); setErr(""); setAdd(k); };
  return (
    <Card title="Other addresses and contacts" sub="Shops, godowns and people. Choose one on a bill as the delivery address.">
      {rows.map((p, i) => <Row key={p.id} first={i === 0} title={p.kind === "address" ? p.label || addressLine(p) : p.contactName || p.phone} sub={(p.kind === "address" ? [p.label ? addressLine(p) : "", p.contactName, p.phone] : [p.label, p.contactName ? p.phone : ""]).filter(Boolean).join("\n") || undefined} onPress={edit ? () => setDrop(p) : undefined} right={edit ? <Txt size={12} weight="600" tone={t.muted}>Remove</Txt> : undefined} />)}
      {edit ? <Actions><Button kind="ghost" label="Add address" onPress={() => start("address")} /><Button kind="ghost" label="Add contact" onPress={() => start("contact")} /></Actions> : null}
      <SheetFrame visible={!!add} title={add === "contact" ? "New contact" : "New address"} onClose={() => setAdd(null)}>
        <Field label={add === "contact" ? "Work (optional)" : "Name of the place"} value={f.label} onChangeText={(label) => setF({ ...f, label })} maxLength={60} placeholder={add === "contact" ? "Accounts" : "Shop, godown 2"} autoCapitalize="words" />
        {add === "address" ? <>
          <Field label="Address" value={f.address} onChangeText={(address) => setF({ ...f, address })} maxLength={300} autoCapitalize="words" multiline />
          <View style={{ flexDirection: "row", gap: 10 }}><View style={{ flex: 1.4 }}><Field label="City" value={f.city} onChangeText={(city) => setF({ ...f, city })} maxLength={80} autoCapitalize="words" /></View><View style={{ flex: 1 }}><Field label="Pincode" value={f.pincode} onChangeText={(pincode) => setF({ ...f, pincode })} maxLength={10} keyboardType="number-pad" /></View></View>
        </> : null}
        <Field label={add === "contact" ? "Name" : "Person there (optional)"} value={f.contactName} onChangeText={(contactName) => setF({ ...f, contactName })} maxLength={80} autoCapitalize="words" />
        <Field label="Phone" value={f.phone} onChangeText={(phone) => setF({ ...f, phone })} maxLength={30} keyboardType="phone-pad" />
        {err ? <Note bad>{err}</Note> : null}
        <Button label="Save" busy={busy} onPress={() => void save()} />
      </SheetFrame>
      <ConfirmSheet visible={!!drop} title={`Delete ${drop?.label || drop?.contactName || "this"}?`} message={toArchive("Bills already made keep their address.")} confirmLabel="Delete" onConfirm={async () => { if (drop) await api.del(`/parties/${id}/places/${drop.id}`); load.reload(); }} onClose={() => setDrop(null)} />
    </Card>
  );
}
