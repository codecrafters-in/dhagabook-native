"use client";
import { useRouter, useSearchParams } from "next/navigation";
import { Suspense, useState } from "react";
import { auth } from "../lib/api";
import { AuthLayout, Button, ErrorText, Field, Notice, TextLink } from "../components/ui";
import { useSubmit } from "../components/use-form";

function Form() {
  const r = useRouter();
  const q = useSearchParams();
  const email = q.get("email") ?? "";
  const next = q.get("next") ?? "/app";
  const [code, setCode] = useState("");
  const [resent, setResent] = useState(false);
  const verify = useSubmit(async () => { await auth.verifyEmail({ email, code }); r.push(next); });
  const resend = useSubmit(async () => { await auth.resendVerification(); setResent(true); });
  return (
    <AuthLayout title="Verify your email" subtitle={`Enter the 6-digit code sent to ${email}.`} footer={<TextLink href="/app">Skip for now</TextLink>}>
      <form onSubmit={verify.submit}>
        {resent && <Notice>A new code is on its way.</Notice>}
        <Field label="6-digit code" inputMode="numeric" pattern="\d{6}" maxLength={6} autoComplete="one-time-code" required value={code} onChange={(e) => setCode(e.target.value)} />
        <ErrorText>{verify.error ?? resend.error}</ErrorText>
        <Button block busy={verify.busy} type="submit">Verify</Button>
      </form>
      <p className="foot"><button type="button" className="btn ghost sm" onClick={() => void resend.submit()} disabled={resend.busy}>Send a new code</button></p>
    </AuthLayout>
  );
}
export default function VerifyEmail() { return <Suspense><Form /></Suspense>; }
