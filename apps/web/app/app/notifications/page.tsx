"use client";
import Link from "next/link";
import { useEffect, useMemo, useState } from "react";
import { parties, payments, stock } from "../../lib/api";
import { todayIso } from "../../lib/dates";
import { Btn, Card, Empty, PageHead, Pills, SkelBlock } from "../../components/ds";
import { rs } from "../../components/sales-bits";
import { useSession } from "../session";

type Cat = "tax" | "stock" | "pay" | "team";
interface Note { id: string; cat: Cat; tone: "red" | "yellow" | "blue"; title: string; text: string; href: string; cta: string }
const TABS = [{ id: "all", label: "All" }, { id: "pay", label: "Payments" }, { id: "stock", label: "Stock" }, { id: "tax", label: "Tax papers" }, { id: "team", label: "Team" }] as const;
const KEY = "dhagabook.notifications.read";
const readSet = (): Set<string> => { try { return new Set(JSON.parse(localStorage.getItem(KEY) ?? "[]") as string[]); } catch { return new Set(); } };

/** Built from the books as they are now: what is overdue, low, pending or unverified. Marking read hides an item until the situation changes. */
export default function Notifications() {
  const s = useSession();
  const [tab, setTab] = useState<"all" | Cat>("all");
  const [items, setItems] = useState<Note[] | null>(null), [read, setRead] = useState<Set<string>>(new Set());
  useEffect(() => {
    setRead(readSet());
    void (async () => {
      const out: Note[] = [];
      const today = todayIso();
      const overdue = await parties.ageing(s.team.id, "receivable", "gst", today).catch(() => null);
      if (overdue) {
        const rows = overdue.filter((r) => r.d1_30 + r.d31_60 + r.d61_90 + r.d90 > 0), sum = rows.reduce((a, r) => a + r.d1_30 + r.d31_60 + r.d61_90 + r.d90, 0);
        if (rows.length) out.push({ id: `overdue:${rows.length}:${Math.round(sum)}`, cat: "pay", tone: "red", title: `${rs(sum)} is overdue`, text: `${rows.length} customer${rows.length > 1 ? "s have" : " has"} not paid on time.`, href: "/app/followups", cta: "Chase payments" });
      }
      const from = new Date(); const f = `${from.getFullYear()}-${String(from.getMonth() + 1).padStart(2, "0")}-01`;
      const ps = await payments.summary(s.team.id, f, today).catch(() => null);
      if (ps && ps.chequesPendingCount > 0) out.push({ id: `cheques:${ps.chequesPendingCount}:${Math.round(ps.chequesPending)}`, cat: "pay", tone: "yellow", title: `${ps.chequesPendingCount} cheque${ps.chequesPendingCount > 1 ? "s" : ""} waiting to clear`, text: `${rs(ps.chequesPending)} is not in the bank yet.`, href: "/app/payments", cta: "See cheques" });
      const st = await stock.overview(s.team.id, { below: true }).catch(() => null);
      if (st && st.kpis.belowAlert > 0) out.push({ id: `low:${st.kpis.belowAlert}`, cat: "stock", tone: "yellow", title: `${st.kpis.belowAlert} design${st.kpis.belowAlert > 1 ? "s are" : " is"} below the alert level`, text: "Reorder before the shelf is empty.", href: "/app/stock", cta: "Open stock" });
      if (st && st.kpis.slowMoving > 0) out.push({ id: `slow:${st.kpis.slowMoving}`, cat: "stock", tone: "blue", title: `${st.kpis.slowMoving} design${st.kpis.slowMoving > 1 ? "s have" : " has"} not sold in 90 days`, text: "Money is sitting on the shelf.", href: "/app/stock?slow=1", cta: "See slow stock" });
      if (!s.emailVerified) out.push({ id: "verify", cat: "team", tone: "blue", title: "Verify your email", text: "You need it to accept team invites and reset your password.", href: `/verify-email?email=${encodeURIComponent(s.email)}`, cta: "Verify now" });
      setItems(out);
    })();
  }, [s.team.id, s.emailVerified, s.email]);
  const unread = useMemo(() => (items ?? []).filter((n) => !read.has(n.id)), [items, read]);
  const shown = unread.filter((n) => tab === "all" || n.cat === tab);
  const markAll = () => { const n = new Set([...read, ...(items ?? []).map((x) => x.id)]); setRead(n); try { localStorage.setItem(KEY, JSON.stringify([...n])); } catch { /* private mode */ } };
  return (
    <>
      <PageHead title="Notifications" sub="Everything that needs a look"><Btn kind="secondary" disabled={unread.length === 0} onClick={markAll}>Mark all as read</Btn></PageHead>
      <div style={{ marginBottom: 16 }}><Pills items={TABS.map((t) => ({ id: t.id, label: t.label }))} value={tab} onChange={(v) => setTab(v as "all" | Cat)} label="Filter" /></div>
      {items === null ? <SkelBlock lines={4} /> : shown.length === 0 ? <Card><Empty>You are all caught up.</Empty></Card> : (
        <ul className="nt-list">{shown.map((n) => (
          <li key={n.id} className={`nt ${n.tone}`}><div><b>{n.title}</b><span>{n.text}</span></div><Link className="btn secondary" href={n.href}>{n.cta}</Link></li>))}</ul>)}
    </>
  );
}
