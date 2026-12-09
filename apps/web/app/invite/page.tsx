"use client";
import { useRouter, useSearchParams } from "next/navigation";
import { SkelBlock } from "../components/ds";
import { Suspense, useEffect, useState } from "react";
import { auth, teams, tokens } from "../lib/api";
import { AuthLayout, Button, ErrorText, TextLink } from "../components/ui";
import { useSubmit } from "../components/use-form";
import { api } from "../lib/api";

function Accept() {
  const r = useRouter();
  const token = useSearchParams().get("token") ?? "";
  const [me, setMe] = useState<{ email: string; emailVerified: boolean } | null | undefined>(undefined);
  useEffect(() => { if (!tokens.get()) setMe(null); else auth.me().then(setMe, () => setMe(null)); }, []);
  const accept = useSubmit(async () => { await teams.acceptInvite(token); r.push("/app"); });
  const here = `/invite?token=${encodeURIComponent(token)}`;
  if (me === undefined) return <AuthLayout title="Team invite"><SkelBlock /></AuthLayout>;
  if (me === null) return <AuthLayout title="You are invited" subtitle="Sign in (or create an account) with the email address that was invited." footer={<TextLink href="/signup">Create account</TextLink>}><Button block onClick={() => { sessionStorage.setItem("dhagabook.next", here); r.push("/login"); }}>Sign in to continue</Button></AuthLayout>;
  if (!me.emailVerified) return <AuthLayout title="Verify your email first" subtitle="Invites can only be accepted by the verified owner of the invited email."><Button block onClick={() => void api("/auth/resend-verification", { method: "POST", auth: true }).then(() => r.push(`/verify-email?email=${encodeURIComponent(me.email)}&next=${encodeURIComponent(here)}`))}>Send me a code</Button></AuthLayout>;
  return <AuthLayout title="Join the team" subtitle={`Signed in as ${me.email}.`}><ErrorText>{accept.error}</ErrorText><Button block busy={accept.busy} onClick={() => void accept.submit()}>Accept invite</Button></AuthLayout>;
}
export default function Invite() { return <Suspense><Accept /></Suspense>; }
