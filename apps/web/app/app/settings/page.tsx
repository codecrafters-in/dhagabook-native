"use client";
import Link from "next/link";
import { useState } from "react";
import { Ico, PageHead, SearchBox } from "../../components/ds";
import { useSession } from "../session";
import { itemHref, SET_GROUPS } from "./nav";

export default function SettingsHub() {
  const s = useSession();
  const [q, setQ] = useState("");
  const needle = q.trim().toLowerCase();
  const groups = SET_GROUPS.map((g) => ({ ...g, items: g.items.filter((i) => (!i.need || s.can(i.need, "view")) && (!needle || `${i.label} ${i.desc} ${g.title}`.toLowerCase().includes(needle))) })).filter((g) => g.items.length > 0);
  return (
    <>
      <PageHead title="Settings" sub="Set up once. Your Dhagabook team can help with anything here.">
        <a className="btn secondary" href="mailto:support@dhagabook.app"><Ico n="help" size={18} />Contact support</a>
      </PageHead>
      <div className="set-find"><SearchBox value={q} onChange={setQ} placeholder="Search settings, like GST, logo or users" width={420} /></div>
      <div className="set-hub2">
        {groups.map((g) => (
          <section key={g.title} className={`set-card t-${g.tone}`} aria-label={g.title}>
            <h2>{g.title}</h2>
            <div className="set-rows">
              {g.items.map((i) => (
                <Link key={i.k} href={itemHref(i)} className="set-row">
                  <span className="set-ic"><Ico n={i.icon} /></span>
                  <span className="set-tx"><b>{i.label}</b><small>{i.desc}</small></span>
                  <Ico n="chevron" size={18} />
                </Link>
              ))}
            </div>
          </section>
        ))}
        {groups.length === 0 && <p className="muted">Nothing matches "{q}".</p>}
      </div>
    </>
  );
}
