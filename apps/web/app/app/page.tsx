"use client";
import Link from "next/link";
import { useEffect, useState } from "react";
import { auth, reports } from "../lib/api";
import { inr } from "../lib/money";
import type { DashboardData } from "@dhagabook/shared";
import { Button, Icon, Notice, Skeleton } from "../components/ui";
import { useSubmit } from "../components/use-form";
import { useI18n } from "../lib/i18n";
import { useSession } from "./session";

const SOON = [
  { icon: "box", title: "Products and stock", text: "Designs, sizes, colours, godowns and barcodes." },
  { icon: "receipt", title: "Invoices and payments", text: "GST invoices, CH bills, receipts and ledgers." },
  { icon: "users", title: "Parties", text: "Customers, vendors, agents and balances." },
] as const;

function Trend({ points }: { points: { date: string; total: number }[] }) {
  const max = Math.max(1, ...points.map((p) => p.total));
  return (
    <svg viewBox="0 0 300 60" role="img" aria-label="Sales in the last 30 days" style={{ width: "100%", height: 60 }}>
      <polyline fill="none" stroke="var(--color-primary)" strokeWidth="2" points={points.map((p, i) => `${(i / (points.length - 1)) * 300},${58 - (Math.max(0, p.total) / max) * 54}`).join(" ")} />
    </svg>
  );
}

function Figures() {
  const s = useSession();
  const [book, setBook] = useState<"gst" | "ch" | "both">("gst");
  const [d, setD] = useState<DashboardData | null>(null);
  useEffect(() => { setD(null); reports.dashboard(s.team.id, book).then(setD, () => setD(null)); }, [s.team.id, book]);
  const tile = (label: string, v: number, id: string) => <div className="card" key={id}><p className="muted" style={{ margin: 0 }}>{label}</p><p style={{ margin: "4px 0 0", fontSize: 24, fontWeight: 600 }} data-testid={id}>{inr(v)}</p></div>;
  return (
    <section aria-label="Business figures" style={{ marginBottom: 16 }}>
      {s.team.ch && <div className="seg" role="group" aria-label="Books">{(["gst", "ch", "both"] as const).map((b) => <button key={b} type="button" className="chip" aria-pressed={book === b} onClick={() => setBook(b)}>{b === "both" ? "Both" : b.toUpperCase()}</button>)}</div>}
      {!d ? <div className="grid c3" aria-busy="true">{[0, 1, 2].map((i) => <div key={i} className="card"><Skeleton h={48} /></div>)}</div> : (
        <>
          <div className="grid c3">{tile("Sales today", d.salesToday, "sales-today")}{tile("Sales this month", d.salesMonth, "sales-month")}{tile("To receive", d.receivable, "receivable")}{tile("To pay", d.payable, "payable")}{tile("Cash and bank", d.cashAndBank, "cash")}
            <div className="card"><p className="muted" style={{ margin: 0 }}>Last 30 days</p><Trend points={d.trend} /></div></div>
          {d.negativeStock > 0 && <p className="err" role="status">{d.negativeStock} item(s) have negative stock. <Link href="/app/stock">Check stock</Link></p>}
          {d.topDesigns.length > 0 && <div className="card" style={{ marginTop: 16 }}><h2 style={{ fontSize: 17, marginTop: 0 }}>Best sellers this month</h2><ol style={{ margin: 0, paddingInlineStart: 18 }}>{d.topDesigns.map((t) => <li key={t.designNo}>{t.designNo} {t.name} · {t.qty} pcs · {inr(t.amount)}</li>)}</ol></div>}
          <p style={{ margin: "12px 0 0" }}><Link href="/app/reports">More reports</Link></p>
        </>
      )}
    </section>
  );
}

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
      {s.can("reports", "view") && <Figures />}
      <div className="card" style={{ marginBottom: 16 }}>
        <h2 style={{ fontSize: 17 }}>{t("home.ready")}</h2>
        <p className="muted" style={{ margin: "6px 0 14px" }}>Invite your people. Everything you add here is visible to your team only.</p>
        <Link href="/app/team" className="btn">{t("home.invite")}</Link>
      </div>
      {!s.can("reports", "view") && <div className="grid c3">
        {SOON.map((c) => (
          <div key={c.title} className="card tile">
            <span className="i"><Icon name={c.icon} /></span>
            <div><h3>{c.title}<span className="soon">{t("home.soon")}</span></h3><p className="muted">{c.text}</p></div>
          </div>
        ))}
      </div>}
    </>
  );
}
