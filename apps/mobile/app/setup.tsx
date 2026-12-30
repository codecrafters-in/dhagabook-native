import { useEffect, useState } from "react";
import { View } from "react-native";
import { router } from "expo-router";
import { api } from "../lib/client";
import { friendlyError } from "../lib/errors";
import { gstinError } from "../lib/party-logic";
import { HOME_STATES, blankBusiness, businessBody, businessProblem, withGstin, type BusinessForm } from "../lib/setup-logic";
import { useSignOut } from "../lib/signout";
import { Button, Field, Note, Screen, Txt, t } from "../lib/ui";
import { Select } from "../lib/ui-forms";

/** The one step after signing up: the business. Someone who left before finishing comes back here when they open the app or sign in. */
export default function Setup() {
  const [f, setF] = useState(blankBusiness), [busy, setBusy] = useState(false), [error, setError] = useState(""), out = useSignOut();
  const set = (k: keyof BusinessForm) => (v: string) => { setF((p) => ({ ...p, [k]: v })); setError(""); };
  // Opened by mistake: a signed-out person signs in first, and someone who has a business goes to it.
  useEffect(() => { void api.restore().then((me) => { if (!me) router.replace("/login"); else if (me.teamId) router.replace("/home"); }); }, []);

  async function submit() {
    if (busy) return;
    const bad = businessProblem(f);
    if (bad) return setError(bad);
    setBusy(true); setError("");
    try { await api.createBusiness(businessBody(f)); router.replace("/home"); } catch (x) { setError(friendlyError(x)); } finally { setBusy(false); }
  }

  const gst = f.gstin.length === 15 ? gstinError(f.gstin) : "";
  return (
    <Screen title="Set up your business">
      <Txt tone={t.muted}>This prints on your bills. You can change it later in Settings.</Txt>
      <Field label="Business name" value={f.name} onChangeText={set("name")} placeholder="Like Asha Stores" autoCapitalize="words" autoComplete="organization" maxLength={100} />
      <Field label="Phone" value={f.phone} onChangeText={set("phone")} keyboardType="phone-pad" autoComplete="tel" textContentType="telephoneNumber" maxLength={30} />
      <View style={{ gap: 6 }}>
        <Field label="GST number (GSTIN)" value={f.gstin} onChangeText={(v) => { setF((p) => withGstin(p, v)); setError(""); }} placeholder="Leave empty if you have none" autoCapitalize="characters" autoCorrect={false} />
        {gst ? <Note bad>{gst}</Note> : null}
      </View>
      <Select<string> label="State" value={f.state} options={HOME_STATES} onChange={set("state")} placeholder="Choose your state" />
      <Field label="City" value={f.city} onChangeText={set("city")} autoCapitalize="words" maxLength={80} />
      {error ? <Note bad>{error}</Note> : null}
      <Button label="Start" onPress={() => void submit()} busy={busy} />
      <Note>Did someone invite you to their business? Do not fill this in. Open the invite link in your email instead, then sign in here again.</Note>
      <Button kind="ghost" label="Sign out" onPress={out.ask} />
      {out.sheet}
    </Screen>
  );
}
