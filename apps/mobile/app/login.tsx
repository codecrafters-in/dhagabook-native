import { useState } from "react";
import { Pressable, View } from "react-native";
import { router } from "expo-router";
import { api } from "../lib/client";
import { Button, Field, Note, Screen, Txt, t } from "../lib/ui";

export default function Login() {
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [usePassword, setUsePassword] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  async function submit() {
    setBusy(true); setError("");
    try {
      const e = email.trim().toLowerCase();
      if (usePassword) { await api.login(e, password); router.replace("/home"); }
      else { await api.requestOtp(e); router.push({ pathname: "/otp", params: { email: e } }); }
    } catch (x) { setError((x as Error).message); } finally { setBusy(false); }
  }

  return (
    <Screen>
      <View style={{ gap: 6, paddingTop: 48 }}>
        <Txt size={26} weight="700">Welcome to Dhagabook</Txt>
        <Txt tone={t.muted}>Sign in to open your business</Txt>
      </View>
      <Field label="Email" value={email} onChangeText={setEmail} keyboardType="email-address" autoComplete="email" />
      {usePassword ? <Field label="Password" value={password} onChangeText={setPassword} secureTextEntry autoComplete="current-password" /> : null}
      {error ? <Note bad>{error}</Note> : null}
      <Button label={usePassword ? "Sign in" : "Get OTP"} onPress={submit} busy={busy} disabled={!email.includes("@") || (usePassword && !password)} />
      <Txt tone={t.muted} style={{ textAlign: "center" }}>or</Txt>
      <Pressable onPress={() => setUsePassword(!usePassword)} style={{ alignItems: "center", minHeight: 44, justifyContent: "center" }}>
        <Txt weight="600" tone={t.primary}>{usePassword ? "Use a code instead" : "Use email and password"}</Txt>
      </Pressable>
      <Note>Your company opens right after sign in.</Note>
      <Note>Need help? Call your Dhagabook contact.</Note>
    </Screen>
  );
}
