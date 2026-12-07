"use client";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { auth } from "../lib/api";
import { AuthCard, Button, ErrorText, Field, TextLink } from "../components/ui";
import { useSubmit } from "../components/use-form";

export default function SignUp() {
  const r = useRouter();
  const [f, setF] = useState({ name: "", email: "", password: "" });
  const { busy, error, submit } = useSubmit(async () => { await auth.signUp(f); r.push("/app"); });
  return (
    <AuthCard title="Create your account" subtitle="Then create a team for your business." footer={<>Already have an account? <TextLink href="/login">Sign in</TextLink></>}>
      <form onSubmit={submit}>
        <Field label="Your name" autoComplete="name" required value={f.name} onChange={(e) => setF({ ...f, name: e.target.value })} />
        <Field label="Email" type="email" autoComplete="email" required value={f.email} onChange={(e) => setF({ ...f, email: e.target.value })} />
        <Field label="Password" type="password" autoComplete="new-password" minLength={10} required value={f.password} onChange={(e) => setF({ ...f, password: e.target.value })} />
        <ErrorText>{error}</ErrorText>
        <Button busy={busy} type="submit">Create account</Button>
      </form>
    </AuthCard>
  );
}
