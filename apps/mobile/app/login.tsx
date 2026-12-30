import { useState } from "react";
import { Pressable, View } from "react-native";
import { router, useLocalSearchParams } from "expo-router";
import { api } from "../lib/client";
import { loginError } from "../lib/errors";
import { Button, Field, Note, PasswordField, Screen, Txt, t } from "../lib/ui";

export default function Login() {
  const params = useLocalSearchParams<{ email?: string }>();
  const [email, setEmail] = useState(params.email ?? "");
  const [password, setPassword] = useState("");
  const [usePassword, setUsePassword] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const e = email.trim().toLowerCase();
  const emailOk = /^\S+@\S+\.\S+$/.test(e);

  async function submit() {
    if (!emailOk) return setError("Enter a full email address, like name@shop.com.");
    setBusy(true); setError("");
    try {
      if (usePassword) { const me = await api.login(e, password); router.replace(me.teamId ? "/home" : "/setup"); }
      else { await api.requestOtp(e); router.push({ pathname: "/otp", params: { email: e } }); }
    } catch (x) { setError(loginError(x)); } finally { setBusy(false); }
  }

  return (
    <Screen>
      <View style={{ gap: 6, paddingTop: 48 }}>
        <Txt size={26} weight="700">Welcome to Dhagabook</Txt>
        <Txt tone={t.muted}>Sign in to open your business</Txt>
      </View>
      <Field label="Email" value={email} onChangeText={setEmail} keyboardType="email-address" autoComplete="email" textContentType="emailAddress" autoCorrect={false} returnKeyType={usePassword ? "next" : "go"} onSubmitEditing={usePassword ? undefined : () => void submit()} />
      {usePassword ? <PasswordField value={password} onChangeText={setPassword} autoComplete="current-password" textContentType="password" returnKeyType="go" onSubmitEditing={() => void submit()} /> : null}
      {error ? <Note bad>{error}</Note> : null}
      <Button label={usePassword ? "Sign in" : "Get OTP"} onPress={() => void submit()} busy={busy} disabled={!email.includes("@") || (usePassword && !password)} />
      {usePassword ? (
        <Pressable accessibilityRole="button" onPress={() => router.push({ pathname: "/forgot", params: { email: e } })} style={{ alignItems: "center", minHeight: 44, justifyContent: "center" }}>
          <Txt weight="600" tone={t.primary}>Forgot password?</Txt>
        </Pressable>
      ) : null}
      <Txt tone={t.muted} style={{ textAlign: "center" }}>or</Txt>
      <Pressable onPress={() => { setUsePassword(!usePassword); setError(""); }} style={{ alignItems: "center", minHeight: 44, justifyContent: "center" }}>
        <Txt weight="600" tone={t.primary}>{usePassword ? "Use a code instead" : "Use email and password"}</Txt>
      </Pressable>
      <View style={{ gap: 10, borderTopWidth: 1, borderTopColor: t.line, paddingTop: 16 }}>
        <Txt weight="600" style={{ textAlign: "center" }}>New to Dhagabook?</Txt>
        <Button kind="ghost" label="Create account" onPress={() => router.push({ pathname: "/signup", params: { email: e } })} />
      </View>
      <Note>You stay signed in on this phone until you sign out.</Note>
      <Note>Need help? Call your Dhagabook contact.</Note>
    </Screen>
  );
}
