import { useState } from "react";
import { router, useLocalSearchParams } from "expo-router";
import { gstinProblem, GSTIN_MESSAGES } from "@dhagabook/shared";
import { api } from "../../lib/client";
import { isDuplicateMsg, phoneOk } from "../../lib/forms";
import { Button, Chips, Field, Note, Screen } from "../../lib/ui";

type Kind = "customer" | "vendor";

export default function NewParty() {
  const params = useLocalSearchParams<{ kind?: string }>();
  const [kind, setKind] = useState<Kind>(params.kind === "vendor" ? "vendor" : "customer");
  const [name, setName] = useState("");
  const [phone, setPhone] = useState("");
  const [gstin, setGstin] = useState("");
  const [city, setCity] = useState("");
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
      const p = await api.post<{ id: string }>("/parties", { name: name.trim(), kinds: [kind], phone: phone.trim(), gstin: g, city: city.trim(), ...(force ? { force: true } : {}) });
      router.replace(`/party/${p.id}`);
    } catch (x) { setError((x as Error).message); } finally { setBusy(false); }
  }

  return (
    <Screen title="Add party" back="/parties">
      <Chips value={kind} onChange={setKind} items={[{ value: "customer", label: "Customer" }, { value: "vendor", label: "Vendor" }]} />
      <Field label="Name" value={name} onChangeText={setName} autoCapitalize="words" autoFocus />
      <Field label="Phone (optional)" value={phone} onChangeText={setPhone} keyboardType="phone-pad" autoComplete="tel" />
      <Field label="GSTIN (optional)" value={gstin} onChangeText={(v) => setGstin(v.toUpperCase())} autoCapitalize="characters" maxLength={15} />
      <Field label="City (optional)" value={city} onChangeText={setCity} autoCapitalize="words" />
      {error ? <Note bad>{error}</Note> : null}
      {isDuplicateMsg(error) ? <Button kind="ghost" label="Save anyway" onPress={() => void save(true)} /> : null}
      <Button label="Save party" onPress={() => void save()} busy={busy} disabled={!name.trim()} />
    </Screen>
  );
}
