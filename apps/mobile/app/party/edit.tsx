import { useState } from "react";
import { router, useLocalSearchParams } from "expo-router";
import { gstinProblem, GSTIN_MESSAGES, type PartyDetail } from "@dhagabook/shared";
import { api } from "../../lib/client";
import { useLoad } from "../../lib/hooks";
import { isDuplicateMsg, phoneOk } from "../../lib/forms";
import { friendlyError } from "../../lib/errors";
import { Async, Button, Field, Note, Screen } from "../../lib/ui";

/** Change a customer's or vendor's name, phone, GSTIN, city and address. */
export default function EditParty() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const load = useLoad(() => api.get<PartyDetail>(`/parties/${id}`), [id]);
  return (
    <Screen title="Edit party" back={`/party/${id}`}>
      <Async load={load}>{(p) => <Form p={p} />}</Async>
    </Screen>
  );
}

function Form({ p }: { p: PartyDetail }) {
  const [name, setName] = useState(p.name);
  const [phone, setPhone] = useState(p.phone);
  const [gstin, setGstin] = useState(p.gstin);
  const [city, setCity] = useState(p.city);
  const [address, setAddress] = useState(p.address);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  async function save(force = false) {
    const g = gstin.trim().toUpperCase();
    if (!name.trim()) return setError("Enter a name.");
    if (!phoneOk(phone)) return setError("Phone needs at least 10 digits.");
    const bad = g ? gstinProblem(g) : null;
    if (bad) return setError(GSTIN_MESSAGES[bad]);
    setBusy(true); setError("");
    try {
      await api.patch(`/parties/${p.id}`, { name: name.trim(), phone: phone.trim(), gstin: g, city: city.trim(), address: address.trim(), ...(force ? { force: true } : {}) });
      router.replace(`/party/${p.id}`);
    } catch (x) { setError(friendlyError(x)); } finally { setBusy(false); }
  }

  return (
    <>
      <Field label="Name" value={name} onChangeText={setName} autoCapitalize="words" />
      <Field label="Phone" value={phone} onChangeText={setPhone} keyboardType="phone-pad" autoComplete="tel" />
      <Field label="GSTIN" value={gstin} onChangeText={(v) => setGstin(v.toUpperCase())} autoCapitalize="characters" maxLength={15} />
      <Field label="City" value={city} onChangeText={setCity} autoCapitalize="words" />
      <Field label="Address" value={address} onChangeText={setAddress} autoCapitalize="sentences" multiline style={{ minHeight: 72, paddingTop: 12, textAlignVertical: "top" }} />
      {error ? <Note bad>{error}</Note> : null}
      {isDuplicateMsg(error) ? <Button kind="ghost" label="Save anyway" onPress={() => void save(true)} /> : null}
      <Button label="Save changes" onPress={() => void save()} busy={busy} disabled={!name.trim()} />
    </>
  );
}
