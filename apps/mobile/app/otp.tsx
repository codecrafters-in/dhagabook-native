import { useEffect, useRef, useState, type ComponentRef } from "react";
import { Pressable, TextInput, View } from "react-native";
import { router, useLocalSearchParams } from "expo-router";
import { api } from "../lib/client";
import { otpError, loginError } from "../lib/errors";
import { Button, Note, Screen, Txt, t } from "../lib/ui";

export default function Otp() {
  const { email = "" } = useLocalSearchParams<{ email: string }>();
  const [code, setCode] = useState("");
  const [left, setLeft] = useState(30);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const input = useRef<ComponentRef<typeof TextInput>>(null);

  useEffect(() => {
    if (left <= 0) return;
    const id = setTimeout(() => setLeft(left - 1), 1000);
    return () => clearTimeout(id);
  }, [left]);

  async function verify() {
    setBusy(true); setError("");
    try { const me = await api.verifyOtp(email, code); router.replace(me.teamId ? "/home" : "/setup"); } catch (x) { setError(otpError(x)); } finally { setBusy(false); }
  }
  async function resend() {
    try { await api.requestOtp(email); setLeft(30); } catch (x) { setError(loginError(x)); }
  }

  return (
    <Screen title="Enter OTP" back="/login">
      <Txt tone={t.muted}>If {email} has an account, we have sent it a 6 digit code.</Txt>
      <Pressable onPress={() => input.current?.focus()} style={{ flexDirection: "row", gap: 8, justifyContent: "center" }}>
        {Array.from({ length: 6 }, (_, i) => (
          <View key={i} style={{ width: 46, height: 56, borderRadius: 12, borderWidth: 1, borderColor: i === code.length ? t.primary : t.line, backgroundColor: t.surface, alignItems: "center", justifyContent: "center" }}>
            <Txt size={22} weight="700">{code[i] ?? ""}</Txt>
          </View>
        ))}
        <TextInput ref={input} value={code} onChangeText={(v) => setCode(v.replace(/\D/g, "").slice(0, 6))} keyboardType="number-pad" autoFocus textContentType="oneTimeCode" style={{ position: "absolute", opacity: 0, width: "100%", height: "100%" }} />
      </Pressable>
      {error ? <Note bad>{error}</Note> : null}
      <Button label="Verify and open" onPress={verify} busy={busy} disabled={code.length !== 6} />
      {left > 0 ? <Note>Resend code in 0:{String(left).padStart(2, "0")}</Note> : <Pressable onPress={resend}><Txt weight="600" tone={t.primary}>Resend code</Txt></Pressable>}
      <View style={{ gap: 10, borderTopWidth: 1, borderTopColor: t.line, paddingTop: 16 }}>
        <Note>No code? Look in your spam folder. If you are new, create an account first.</Note>
        <Button kind="ghost" label="Create account" onPress={() => router.replace({ pathname: "/signup", params: { email } })} />
      </View>
    </Screen>
  );
}
