"use client";
import Link from "next/link";
import { useEffect, useMemo, useState } from "react";
import { buildAlerts, readSet, READ_KEY, type AlertCat, type Note } from "../../lib/alerts";
import { Btn, Card, Empty, PageHead, Pills, SkelBlock } from "../../components/ds";
import { useSession } from "../session";

type Cat = AlertCat;
const TABS = [{ id: "all", label: "All" }, { id: "pay", label: "Payments" }, { id: "stock", label: "Stock" }, { id: "tax", label: "Tax papers" }, { id: "team", label: "Team" }] as const;
const KEY = READ_KEY;

/** Built from the books as they are now: what is overdue, low, pending or unverified. Marking read hides an item until the situation changes. */
export default function Notifications() {
  const s = useSession();
  const [tab, setTab] = useState<"all" | Cat>("all");
  const [items, setItems] = useState<Note[] | null>(null), [read, setRead] = useState<Set<string>>(new Set());
  useEffect(() => {
    setRead(readSet());
    void buildAlerts(s.team.id, { email: s.email, emailVerified: s.emailVerified }).then(setItems);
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
