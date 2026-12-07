"use client";
import { useRouter, useSearchParams } from "next/navigation";
import { Suspense, useState } from "react";
import { api } from "../lib/api";
import { AuthLayout, Button, ErrorText, Field, TextLink } from "../components/ui";
import { useSubmit } from "../components/use-form";

function ResetForm() {
  const r = useRouter();
  const email = useSearchParams().get("email") ?? "";
  const [f, setF] = useState({ code: "", newPassword: "" });
  const { busy, error, submit } = useSubmit(async () => { await api("/auth/reset-password", { body: { email, ...f } }); r.push("/login"); });
  return (
    <AuthLayout title="Enter the code" subtitle={`Sent to ${email}. Choose a new password.`} footer={<TextLink href="/login">Back to sign in</TextLink>}>
      <form onSubmit={submit}>
        <Field label="6-digit code" inputMode="numeric" pattern="\d{6}" maxLength={6} autoComplete="one-time-code" required value={f.code} onChange={(e) => setF({ ...f, code: e.target.value })} />
        <Field label="New password" type="password" autoComplete="new-password" minLength={10} required value={f.newPassword} onChange={(e) => setF({ ...f, newPassword: e.target.value })} />
        <ErrorText>{error}</ErrorText>
        <Button block busy={busy} type="submit">Set new password</Button>
      </form>
    </AuthLayout>
  );
}
export default function Verify() { return <Suspense><ResetForm /></Suspense>; }
