"use client";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { api } from "../lib/api";
import { AuthLayout, Button, ErrorText, Field, TextLink } from "../components/ui";
import { useSubmit } from "../components/use-form";

export default function Forgot() {
  const r = useRouter();
  const [email, setEmail] = useState("");
  const { busy, error, submit } = useSubmit(async () => { await api("/auth/forgot-password", { body: { email } }); r.push(`/verify?email=${encodeURIComponent(email)}`); });
  return (
    <AuthLayout title="Forgot password?" subtitle="Enter your email and we send a 6-digit code to reset it." footer={<TextLink href="/login">Back to sign in</TextLink>}>
      <form onSubmit={submit}>
        <Field label="Phone or email" type="email" autoComplete="email" required value={email} onChange={(e) => setEmail(e.target.value)} />
        <ErrorText>{error}</ErrorText>
        <Button block busy={busy} type="submit">Send code</Button>
      </form>
    </AuthLayout>
  );
}
