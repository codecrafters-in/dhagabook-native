"use client";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { auth } from "../lib/api";
import { AuthCard, Button, ErrorText, Field, TextLink } from "../components/ui";
import { useSubmit } from "../components/use-form";

export default function Login() {
  const r = useRouter();
  const [f, setF] = useState({ email: "", password: "" });
  const { busy, error, submit } = useSubmit(async () => { await auth.logIn(f); r.push("/app"); });
  return (
    <AuthCard title="Sign in" footer={<><TextLink href="/forgot">Forgot password?</TextLink> · <TextLink href="/signup">Create account</TextLink></>}>
      <form onSubmit={submit}>
        <Field label="Email" type="email" autoComplete="email" required value={f.email} onChange={(e) => setF({ ...f, email: e.target.value })} />
        <Field label="Password" type="password" autoComplete="current-password" required value={f.password} onChange={(e) => setF({ ...f, password: e.target.value })} />
        <ErrorText>{error}</ErrorText>
        <Button busy={busy} type="submit">Sign in</Button>
      </form>
    </AuthCard>
  );
}
