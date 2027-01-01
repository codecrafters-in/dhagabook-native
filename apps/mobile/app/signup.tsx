import { useState } from "react";
import { View } from "react-native";
import { router, useLocalSearchParams } from "expo-router";
import { ApiError } from "../lib/api";
import { api } from "../lib/client";
import { friendlyError } from "../lib/errors";
import { accountProblem } from "../lib/setup-logic";
import { Button, Field, Note, PasswordField, Screen, Txt, t } from "../lib/ui";

/** Create an account: name, email and a password. The business comes next, on its own screen. */
export default function SignUp() {
  const params = useLocalSearchParams<{ email?: string }>();
  const [f, setF] = useState({ name: "", email: params.email ?? "", password: "" });
  const [busy, setBusy] = useState(false), [error, setError] = useState(""), [taken, setTaken] = useState(false);
  const set = (k: keyof typeof f) => (v: string) => { setF((p) => ({ ...p, [k]: v })); setError(""); setTaken(false); };
  const signIn = () => router.dismissTo({ pathname: "/login", params: { email: f.email.trim().toLowerCase() } });

  async function submit() {
    if (busy) return;
    const bad = accountProblem(f);
    if (bad) return setError(bad);
    setBusy(true); setError(""); setTaken(false);
    try { await api.signUp(f.name.trim(), f.email.trim().toLowerCase(), f.password); router.replace("/setup"); }
    catch (x) { const had = x instanceof ApiError && x.status === 409; setTaken(had); setError(had ? "This email already has an account. Sign in instead." : friendlyError(x)); } finally { setBusy(false); }
  }

  return (
    <Screen title="Create account" back="/login">
      <Txt tone={t.muted}>It is free. You will add your business next.</Txt>
      <Field label="Your name" value={f.name} onChangeText={set("name")} autoCapitalize="words" autoComplete="name" textContentType="name" maxLength={100} />
      <Field label="Email" value={f.email} onChangeText={set("email")} keyboardType="email-address" autoComplete="email" textContentType="emailAddress" autoCorrect={false} />
      <View style={{ gap: 6 }}>
        <PasswordField label="Make a password" value={f.password} onChangeText={set("password")} autoComplete="new-password" textContentType="newPassword" maxLength={128} returnKeyType="go" onSubmitEditing={() => void submit()} />
        <Note>At least 10 letters or numbers. Remember it: you sign in with it.</Note>
      </View>
      {error ? <Note bad>{error}</Note> : null}
      <Button label="Create account" onPress={() => void submit()} busy={busy} />
      <Button kind="ghost" label={taken ? "Sign in with this email" : "I already have an account"} onPress={signIn} />
    </Screen>
  );
}
