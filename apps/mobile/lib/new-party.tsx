import { useState } from "react";
import { Pressable, View } from "react-native";
import { GST_STATES, type PartyKind } from "@dhagabook/shared";
import { api } from "./client";
import { friendlyError } from "./errors";
import { isDuplicateMsg } from "./forms";
import { Ico } from "./icons";
import { blankParty, fromGstin, gstinError, partyBody, partyProblem, STATE_OPTIONS, type PartyFormState } from "./party-logic";
import { Pick } from "./ui-sales";
import { Button, Field, Note, Txt, t } from "./ui";

export interface MadeParty { id: string; name: string; phone?: string }

/** Add a customer or vendor from inside a bill: name and phone are enough; GSTIN, address and credit days open below. */
export function NewPartyFields({ kind, typed, onDone, onBack }: { kind: Extract<PartyKind, "customer" | "vendor">; /** What was typed in the search box: a name or a phone number. */ typed: string; onDone: (p: MadeParty) => void; onBack: () => void }) {
  const isPhone = /^[+\d][\d\s-]{4,}$/.test(typed.trim());
  const [f, setF] = useState<PartyFormState>({ ...blankParty, creditDays: "", ...(isPhone ? { phone: typed.trim() } : { name: typed.trim() }) });
  const [more, setMore] = useState(false), [busy, setBusy] = useState(false), [error, setError] = useState("");
  const set = (k: keyof PartyFormState) => (v: string) => { setError(""); setF((o) => ({ ...o, [k]: v })); };
  const gst = fromGstin(f.gstin), wrong = f.gstin.trim().length >= 15 ? gstinError(f.gstin) : "";
  async function save(force = false) {
    const bad = partyProblem(f, [kind]);
    if (bad) return setError(bad);
    setBusy(true); setError("");
    try {
      const p = await api.post<MadeParty>("/parties", partyBody([kind], { ...f, ...(gst ?? {}) }, { force, openingChanged: false }));
      onDone({ id: p.id, name: p.name ?? f.name.trim(), phone: p.phone ?? f.phone.trim() });
    } catch (x) { setError(friendlyError(x)); setBusy(false); }
  }
  return (
    <>
      <Field label="Name" value={f.name} onChangeText={set("name")} autoCapitalize="words" autoFocus={!f.name} maxLength={120} />
      <Field label="Phone" value={f.phone} onChangeText={set("phone")} keyboardType="phone-pad" placeholder="10-digit mobile number" autoFocus={!!f.name} maxLength={30} />
      <Pressable accessibilityRole="button" accessibilityState={{ expanded: more }} onPress={() => setMore(!more)} style={{ minHeight: 44, flexDirection: "row", alignItems: "center", gap: 8 }}>
        <View style={{ flex: 1 }}><Txt size={14} weight="700" tone={t.primary}>{more ? "Fewer details" : "Add GSTIN, address and credit days"}</Txt></View>
        <View style={{ transform: [{ rotate: more ? "180deg" : "0deg" }] }}><Ico n="chevron" size={18} color={t.primary} /></View>
      </Pressable>
      {more ? (
        <>
          <Field label="GSTIN" value={f.gstin} onChangeText={(v) => set("gstin")(v.toUpperCase())} autoCapitalize="characters" maxLength={15} />
          {wrong ? <Note bad>{wrong}</Note> : gst ? <Note>{`State: ${GST_STATES[gst.stateCode] ?? gst.stateCode}, from the GSTIN.`}</Note> : <Pick label="State" value={f.stateCode} onChange={set("stateCode")} options={STATE_OPTIONS} allowEmpty emptyLabel="Same as my company" />}
          <Field label="Address" value={f.address} onChangeText={set("address")} autoCapitalize="words" maxLength={300} />
          <View style={{ flexDirection: "row", gap: 10 }}>
            <View style={{ flex: 1 }}><Field label="City" value={f.city} onChangeText={set("city")} autoCapitalize="words" maxLength={80} /></View>
            <View style={{ flex: 1 }}><Field label="PIN code" value={f.pincode} onChangeText={(v) => set("pincode")(v.replace(/\D/g, ""))} keyboardType="number-pad" maxLength={6} /></View>
          </View>
          <Field label="Credit days" value={f.creditDays} onChangeText={(v) => set("creditDays")(v.replace(/\D/g, ""))} keyboardType="number-pad" placeholder="0" maxLength={3} />
        </>
      ) : null}
      {error ? <Note bad>{error}</Note> : null}
      {isDuplicateMsg(error) ? <Button kind="ghost" label="Save anyway" onPress={() => void save(true)} busy={busy} /> : null}
      <Button label={`Save ${kind === "vendor" ? "supplier" : kind} and use`} onPress={() => void save()} busy={busy} />
      <Button kind="ghost" label="Back to list" onPress={onBack} />
    </>
  );
}
