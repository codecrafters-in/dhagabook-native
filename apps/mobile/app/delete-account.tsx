import { useState } from "react";
import { router } from "expo-router";
import { api } from "../lib/client";
import { friendlyError } from "../lib/errors";
import { useLoad } from "../lib/hooks";
import { Async, Button, Card, Field, Note, PasswordField, Row, Screen, Txt, t } from "../lib/ui";

/** Delete my account for good: says what goes with it, then asks for the password and the word DELETE. */
export default function DeleteAccount() {
  const load = useLoad(() => api.deletionPlan());
  const [password, setPassword] = useState(""), [confirm, setConfirm] = useState(""), [busy, setBusy] = useState(false), [error, setError] = useState("");
  const run = async () => { setBusy(true); setError(""); try { await api.deleteAccount({ password, confirm }); router.replace("/login"); } catch (x) { setError(friendlyError(x)); } finally { setBusy(false); } };
  return (
    <Screen title="Delete account" back="/profile">
      <Async load={load}>{(plan) => (
        <>
          <Note bad>This cannot be undone.</Note>
          <Card title="What is deleted">
            <Txt tone={t.muted}>Your name, email, mobile number, photo and logins.</Txt>
            {plan.owned.map((x) => <Row key={x.id} title={x.name} sub={`The whole company: bills, stock, parties, payments and staff${x.others ? `. ${x.others} other ${x.others === 1 ? "person loses" : "people lose"} access` : ""}`} />)}
          </Card>
          {plan.joined.length ? (
            <Card title="Companies you will leave">
              <Txt tone={t.muted}>These belong to someone else, so they keep their own records.</Txt>
              {plan.joined.map((x) => <Row key={x.id} title={x.name} />)}
            </Card>
          ) : null}
          <Card title="Confirm">
            <PasswordField label="Your password" value={password} onChangeText={setPassword} autoComplete="current-password" textContentType="password" />
            <Field label="Type DELETE to confirm" value={confirm} onChangeText={setConfirm} autoCapitalize="characters" autoCorrect={false} />
            {error ? <Note bad>{error}</Note> : null}
            <Button kind="danger" label="Delete my account for good" busy={busy} disabled={!password || confirm.trim().toUpperCase() !== "DELETE"} onPress={() => void run()} />
            <Button kind="ghost" label="Keep my account" disabled={busy} onPress={() => router.back()} />
          </Card>
        </>
      )}</Async>
    </Screen>
  );
}
