"use client";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { afterAuthPath, auth } from "../lib/api";
import { AuthLayout, Button, ErrorText, Field, Notice, Otp, TextLink } from "../components/ui";
import { useSubmit } from "../components/use-form";

export default function Login() {
  const r = useRouter();
  const [mode, setMode] = useState<"password" | "code">("password");
  const [f, setF] = useState({ email: "", password: "", code: "" });
  const [sent, setSent] = useState(false);
  const pw = useSubmit(async () => { await auth.logIn(f); r.push(afterAuthPath()); });
  const send = useSubmit(async () => { await auth.requestOtp(f.email); setSent(true); });
  const verify = useSubmit(async () => { await auth.otpLogIn({ email: f.email, code: f.code }); r.push(afterAuthPath()); });
  const footer = <>New to Dhagabook? <TextLink href="/signup">Create account</TextLink></>;
  if (mode === "code") {
    return (
      <AuthLayout title="Sign in with a code" subtitle="We send a 6-digit code instead of using a password." footer={footer}>
        {!sent ? (
          <form onSubmit={send.submit}>
            <Field label="Phone or email" type="email" autoComplete="email" required value={f.email} onChange={(e) => setF({ ...f, email: e.target.value })} />
            <p className="mnote">WhatsApp codes are not available yet. The code is sent to your email.</p>
            <ErrorText>{send.error}</ErrorText>
            <Button block busy={send.busy} type="submit">Send code</Button>
          </form>
        ) : (
          <form onSubmit={verify.submit}>
            <Notice>If that email has an account, a 6-digit code is on its way.</Notice>
            <Otp value={f.code} onChange={(code) => setF({ ...f, code })} />
            <ErrorText>{verify.error}</ErrorText>
            <Button block busy={verify.busy} type="submit" disabled={f.code.length < 6}>Sign in</Button>
          </form>
        )}
        <div className="or"><i />or<i /></div>
        <Button block variant="soft" type="button" onClick={() => { setMode("password"); setSent(false); }}>Sign in with password</Button>
      </AuthLayout>
    );
  }
  return (
    <AuthLayout title="Welcome back" subtitle="Sign in to your Dhagabook." footer={footer}>
      <form onSubmit={pw.submit}>
        <Field label="Phone or email" type="email" autoComplete="email" required value={f.email} onChange={(e) => setF({ ...f, email: e.target.value })} />
        <Field label="Password" type="password" autoComplete="current-password" required value={f.password} onChange={(e) => setF({ ...f, password: e.target.value })} />
        <div className="row2"><label className="chk"><input type="checkbox" defaultChecked disabled />Keep me signed in</label><TextLink href="/forgot">Forgot password?</TextLink></div>
        <ErrorText>{pw.error}</ErrorText>
        <Button block busy={pw.busy} type="submit">Sign in</Button>
      </form>
      <div className="or"><i />or<i /></div>
      <Button block variant="soft" type="button" onClick={() => setMode("code")}>Sign in with WhatsApp code</Button>
    </AuthLayout>
  );
}
