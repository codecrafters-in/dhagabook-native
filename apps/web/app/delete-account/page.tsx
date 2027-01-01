"use client";
import { useEffect, useState } from "react";
import type { DeletionPlan } from "@dhagabook/shared";
import { ApiError, auth, tokens } from "../lib/api";
import { AuthLayout, Button, ErrorText, Field, Notice, Skeleton, TextLink } from "../components/ui";
import { useSubmit } from "../components/use-form";

/** Open to everyone, because the app stores link to it: what is deleted, and the form itself once signed in. */
export default function DeleteAccount() {
  const [state, setState] = useState<"loading" | "out" | "in" | "done">("loading");
  const [plan, setPlan] = useState<DeletionPlan | null>(null), [failed, setFailed] = useState(""), [f, setF] = useState({ password: "", confirm: "" });
  const load = async () => {
    if (!tokens.get()) return setState("out");
    setFailed("");
    try { setPlan(await auth.deletionPlan()); setState("in"); }
    catch (x) { if (x instanceof ApiError && x.status === 401) setState("out"); else { setFailed("Could not load your account. Check your connection and try again."); setState("in"); } }
  };
  useEffect(() => { void load(); }, []);
  const del = useSubmit(async () => { await auth.deleteAccount(f); setState("done"); });
  if (state === "done") return <AuthLayout title="Account deleted" footer={<TextLink href="/signup">Create a new account</TextLink>}><Notice>Your account and its data are deleted.</Notice></AuthLayout>;
  return (
    <AuthLayout title="Delete your Dhagabook account" subtitle="This cannot be undone." footer={state === "in" ? <TextLink href="/app/profile">Keep my account</TextLink> : undefined}>
      <ul style={{ margin: "0 0 16px", paddingLeft: 20, display: "grid", gap: 8 }}>
        <li>Your name, email, mobile number, photo and logins are deleted.</li>
        <li>Each company you own is deleted with its bills, stock, parties, payments and staff records, for everyone in it.</li>
        <li>In a company owned by someone else, you are only removed. That company keeps its own records.</li>
      </ul>
      {state === "loading" ? <Skeleton h={120} /> : state === "out" ? (
        <>
          <p>Sign in first, then open My account and choose Delete my account. In the phone app: My profile, then Delete my account.</p>
          <TextLink href="/login">Sign in to delete your account</TextLink>
        </>
      ) : !plan ? <><ErrorText>{failed}</ErrorText><Button block type="button" onClick={() => void load()}>Try again</Button></> : (
        <form onSubmit={del.submit}>
          {plan.owned.length > 0 && <><strong>Companies that will be deleted</strong><ul style={{ margin: "6px 0 16px", paddingLeft: 20 }}>{plan.owned.map((t) => <li key={t.id}>{t.name}{t.others > 0 && ` (${t.others} other ${t.others === 1 ? "person loses" : "people lose"} access)`}</li>)}</ul></>}
          {plan.joined.length > 0 && <><strong>Companies you will leave</strong><ul style={{ margin: "6px 0 16px", paddingLeft: 20 }}>{plan.joined.map((t) => <li key={t.id}>{t.name}</li>)}</ul></>}
          <Field label="Your password" type="password" autoComplete="current-password" required value={f.password} onChange={(e) => setF({ ...f, password: e.target.value })} />
          <Field label="Type DELETE to confirm" autoComplete="off" required value={f.confirm} onChange={(e) => setF({ ...f, confirm: e.target.value })} />
          <div className="row2"><span /><TextLink href="/forgot">Forgot password?</TextLink></div>
          <ErrorText>{del.error}</ErrorText>
          <Button block variant="danger" busy={del.busy} type="submit" disabled={!f.password || f.confirm.trim().toUpperCase() !== "DELETE"}>Delete my account for good</Button>
        </form>
      )}
    </AuthLayout>
  );
}
