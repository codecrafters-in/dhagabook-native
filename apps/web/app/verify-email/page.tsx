"use client";
import { useRouter, useSearchParams } from "next/navigation";
import { Suspense, useState } from "react";
import { auth } from "../lib/api";
import { AuthLayout, Button, ErrorText, Notice, Otp, TextLink } from "../components/ui";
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
        <Otp value={code} onChange={setCode} />
        <ErrorText>{verify.error ?? resend.error}</ErrorText>
        <Button block busy={verify.busy} type="submit" disabled={code.length < 6}>Verify</Button>
      </form>
      <Button block variant="soft" type="button" onClick={() => void resend.submit()} busy={resend.busy}>Send a new code</Button>
    </AuthLayout>
  );
}
export default function VerifyEmail() { return <Suspense><Form /></Suspense>; }
