"use client";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { afterAuthPath, auth } from "../lib/api";
import { AuthLayout, Button, ErrorText, Field, TextLink } from "../components/ui";
import { useSubmit } from "../components/use-form";

export default function SignUp() {
  const r = useRouter();
  const [f, setF] = useState({ name: "", email: "", password: "" });
  const { busy, error, submit } = useSubmit(async () => { await auth.signUp(f); r.push(afterAuthPath()); });
  return (
    <AuthLayout title="Create your account" subtitle="Free to try. You will create your team next." footer={<>Already have an account? <TextLink href="/login">Sign in</TextLink></>}>
      <form onSubmit={submit}>
        <Field label="Your name" autoComplete="name" required value={f.name} onChange={(e) => setF({ ...f, name: e.target.value })} />
        <Field label="Email" type="email" autoComplete="email" required value={f.email} onChange={(e) => setF({ ...f, email: e.target.value })} />
        <Field label="Password" type="password" autoComplete="new-password" minLength={10} required value={f.password} onChange={(e) => setF({ ...f, password: e.target.value })} />
        <ErrorText>{error}</ErrorText>
        <Button block busy={busy} type="submit">Create account</Button>
      </form>
    </AuthLayout>
  );
}
