"use client";
import Link from "next/link";
import { useState } from "react";
import { auth } from "../lib/api";
import { Button, Icon, Notice } from "../components/ui";
import { useSubmit } from "../components/use-form";
import { useI18n } from "../lib/i18n";
import { useSession } from "./session";

const SOON = [
  { icon: "box", title: "Products and stock", text: "Designs, sizes, colours, godowns and barcodes." },
  { icon: "receipt", title: "Invoices and payments", text: "GST invoices, CH bills, receipts and ledgers." },
  { icon: "users", title: "Parties", text: "Customers, vendors, agents and balances." },
] as const;

export default function Dashboard() {
  const s = useSession();
  const { t } = useI18n();
  const [sent, setSent] = useState(false);
  const resend = useSubmit(async () => { await auth.resendVerification(); setSent(true); });
  return (
    <>
      <div className="page-h">
        <div><p className="muted" style={{ margin: 0 }}>{t("home.welcome")}</p><h1>{s.team.name}</h1></div>
        <span className="badge">{s.team.role}</span>
      </div>
      {!s.emailVerified && (
        <div className="card" style={{ marginBottom: 16 }}>
          <b>Verify your email</b>
          <p className="muted" style={{ margin: "4px 0 12px" }}>You need a verified email to accept team invites and reset your password.</p>
          {sent ? <Notice>Code sent. <Link href={`/verify-email?email=${encodeURIComponent(s.email)}`}>Enter it now</Link></Notice> : <Button size="sm" busy={resend.busy} onClick={() => void resend.submit()}>Send code</Button>}
        </div>
      )}
      <div className="card" style={{ marginBottom: 16 }}>
        <h2 style={{ fontSize: 17 }}>{t("home.ready")}</h2>
        <p className="muted" style={{ margin: "6px 0 14px" }}>Invite your people. Everything you add here is visible to your team only.</p>
        <Link href="/app/team" className="btn">{t("home.invite")}</Link>
      </div>
      <div className="grid c3">
        {SOON.map((c) => (
          <div key={c.title} className="card tile">
            <span className="i"><Icon name={c.icon} /></span>
            <div><h3>{c.title}<span className="soon">{t("home.soon")}</span></h3><p className="muted">{c.text}</p></div>
          </div>
        ))}
      </div>
    </>
  );
}
