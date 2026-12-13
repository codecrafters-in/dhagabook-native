"use client";
import Link from "next/link";
import { useEffect, useMemo, useState } from "react";
import { buildAlerts, offCats, readSet, READ_KEY, setOffCats, snooze, unseen, type AlertCat, type Note } from "../../lib/alerts";
import { Btn, Card, Empty, PageHead, Pills, SkelBlock } from "../../components/ds";
import { useSession } from "../session";

type Cat = AlertCat;
const TABS = [{ id: "all", label: "All" }, { id: "pay", label: "Payments" }, { id: "stock", label: "Stock" }, { id: "tax", label: "Tax papers" }, { id: "team", label: "Team" }] as const;
const KEY = READ_KEY;

/** Built from the books as they are now: what is overdue, low, pending or unverified. Marking read hides an item until the situation changes. */
export default function Notifications() {
  const s = useSession();
  const [tab, setTab] = useState<"all" | Cat>("all");
  const [items, setItems] = useState<Note[] | null>(null), [read, setRead] = useState<Set<string>>(new Set()), [off, setOff] = useState<AlertCat[]>([]), [tick, setTick] = useState(0), [prefs, setPrefs] = useState(false), [asOf, setAsOf] = useState(new Date());
  useEffect(() => {
    setRead(readSet()); setOff(offCats());
    void buildAlerts(s.team.id, { email: s.email, emailVerified: s.emailVerified }).then((x) => { setItems(x); setAsOf(new Date()); });
  }, [s.team.id, s.emailVerified, s.email]);
  const unread = useMemo(() => unseen(items ?? []), [items, read, off, tick]);
  const shown = unread.filter((n) => tab === "all" || n.cat === tab);
  const markAll = () => { const n = new Set([...read, ...(items ?? []).map((x) => x.id)]); setRead(n); try { localStorage.setItem(KEY, JSON.stringify([...n])); } catch { /* private mode */ } };
  return (
    <>
      <PageHead title="Notifications" sub="Everything that needs a look"><Btn kind="secondary" onClick={() => setPrefs(!prefs)}>What I get alerted about</Btn><Btn kind="secondary" disabled={unread.length === 0} onClick={markAll}>Mark all as read</Btn></PageHead>
      {prefs && <Card title="What I get alerted about" sub="Saved on this device. Switched-off kinds do not show in the bell or here."><div style={{ display: "flex", gap: 16, flexWrap: "wrap" }}>{TABS.filter((t) => t.id !== "all").map((t) => <label key={t.id} className="chk"><input type="checkbox" checked={!off.includes(t.id as Cat)} onChange={(e) => { const n = e.target.checked ? off.filter((x) => x !== t.id) : [...off, t.id as Cat]; setOff(n); setOffCats(n); }} />{t.label}</label>)}</div></Card>}
      <div style={{ marginBottom: 16 }}><Pills items={TABS.map((t) => ({ id: t.id, label: t.label }))} value={tab} onChange={(v) => setTab(v as "all" | Cat)} label="Filter" /></div>
      {items === null ? <SkelBlock lines={4} /> : shown.length === 0 ? <Card><Empty>You are all caught up.</Empty></Card> : (
        <ul className="nt-list">{shown.map((n) => (
          <li key={n.id} className={`nt ${n.tone}`}><div><b>{n.title}</b><span>{n.text}</span></div><span style={{ display: "flex", gap: 8, flexWrap: "wrap" }}><Link className="btn secondary" href={n.href}>{n.cta}</Link><Btn kind="secondary" onClick={() => { snooze(n.id); setTick((t) => t + 1); }}>Snooze 1 day</Btn><Btn kind="secondary" onClick={() => { const nx = new Set([...read, n.id]); setRead(nx); try { localStorage.setItem(KEY, JSON.stringify([...nx])); } catch { /* private mode */ } }}>Dismiss</Btn></span></li>))}</ul>)}
      {items !== null && <p className="hint">Checked at {asOf.toLocaleTimeString("en-IN", { hour: "numeric", minute: "2-digit" })}. These are worked out from your books each time you open this page.</p>}
    </>
  );
}
