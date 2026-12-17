import { useState } from "react";
import { router, useLocalSearchParams } from "expo-router";
import { api } from "../lib/client";
import { friendlyError } from "../lib/errors";
import { Button, Field, Note, PasswordField, Screen, Txt, t } from "../lib/ui";

/** Reset a forgotten password: the API emails a 6 digit code, then the code plus a new password signs you in again. */
export default function Forgot() {
  const params = useLocalSearchParams<{ email?: string }>();
  const [email, setEmail] = useState(params.email ?? "");
  const [sent, setSent] = useState(false);
  const [code, setCode] = useState("");
  const [password, setPassword] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [done, setDone] = useState(false);
  const e = email.trim().toLowerCase();

  async function send() {
    if (!/^\S+@\S+\.\S+$/.test(e)) return setError("Enter the email you signed up with.");
    setBusy(true); setError("");
    try { await api.forgotPassword(e); setSent(true); } catch (x) { setError(friendlyError(x)); } finally { setBusy(false); }
  }
  async function reset() {
    if (password.length < 10) return setError("Use at least 10 characters for the new password.");
    setBusy(true); setError("");
    try { await api.resetPassword(e, code, password); setDone(true); } catch (x) { setError(friendlyError(x)); } finally { setBusy(false); }
  }

  if (done) {
    return (
      <Screen title="Password changed" back="/login">
        <Txt tone={t.muted}>Your password was changed. Sign in with the new one.</Txt>
        <Button label="Go to sign in" onPress={() => router.replace("/login")} />
      </Screen>
    );
  }
  return (
    <Screen title="Forgot password" back="/login">
      {!sent ? (
        <>
          <Txt tone={t.muted}>We will email you a 6 digit code to set a new password.</Txt>
          <Field label="Email" value={email} onChangeText={setEmail} keyboardType="email-address" autoComplete="email" autoCorrect={false} />
          {error ? <Note bad>{error}</Note> : null}
          <Button label="Send code" onPress={() => void send()} busy={busy} disabled={!email.includes("@")} />
        </>
      ) : (
        <>
          <Txt tone={t.muted}>We sent a code to {e}. It works for a few minutes.</Txt>
          <Field label="6 digit code" value={code} onChangeText={(v) => setCode(v.replace(/\D/g, "").slice(0, 6))} keyboardType="number-pad" textContentType="oneTimeCode" maxLength={6} autoFocus />
          <PasswordField label="New password" value={password} onChangeText={setPassword} autoComplete="new-password" textContentType="newPassword" />
          {error ? <Note bad>{error}</Note> : null}
          <Button label="Change password" onPress={() => void reset()} busy={busy} disabled={code.length !== 6 || !password} />
          <Button kind="ghost" label="Send the code again" onPress={() => void send()} disabled={busy} />
        </>
      )}
    </Screen>
  );
}
