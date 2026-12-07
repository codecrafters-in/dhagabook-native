"use client";
import { useState } from "react";
import { devMailbox } from "../lib/api";
import { AuthLayout, Button, ErrorText, Field, TextLink } from "../components/ui";
import { useSubmit } from "../components/use-form";

/** Test-phase only: there is no mail provider yet, so codes and invite links are read here. */
export default function Mailbox() {
  const [email, setEmail] = useState("");
  const [mail, setMail] = useState<Awaited<ReturnType<typeof devMailbox>>>();
  const { busy, error, submit } = useSubmit(async () => { setMail(await devMailbox(email)); });
  return (
    <AuthLayout title="Test mailbox" subtitle="Test servers only: emails that would be sent to an address appear here." footer={<TextLink href="/login">Back to sign in</TextLink>}>
      <form onSubmit={submit}>
        <Field label="Email address" type="email" required value={email} onChange={(e) => setEmail(e.target.value)} />
        <ErrorText>{error}</ErrorText>
        <Button block busy={busy} type="submit">Show latest emails</Button>
      </form>
      {mail?.length === 0 && <p className="muted">Nothing yet for that address.</p>}
      {mail?.map((m) => <div key={m.created_at} style={{ marginTop: 14 }}><b>{m.subject}</b><div className="mail">{m.body}</div></div>)}
    </AuthLayout>
  );
}
