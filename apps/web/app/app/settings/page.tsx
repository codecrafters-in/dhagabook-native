"use client";
import Link from "next/link";
import { Ico, PageHead } from "../../components/ds";
import { useSession } from "../session";
import { itemHref, SET_GROUPS } from "./nav";

export default function SettingsHub() {
  const s = useSession();
  return (
    <>
      <PageHead title="Settings" sub="Set up once. Your Dhagabook team can help with anything here.">
        <a className="btn secondary" href="mailto:support@dhagabook.app"><Ico n="help" size={18} />Contact support</a>
      </PageHead>
      <div className="set-hub">
        {SET_GROUPS.map((g) => (
          <div key={g.title} style={{ display: "contents" }}>
            <h2>{g.title}</h2>
            <div className="set-tiles">
              {g.items.filter((i) => (!i.need || s.can(i.need, "view")) && (i.k !== "books" || s.team.ch)).map((i) => (
                <Link key={i.k} href={itemHref(i)} className="set-tile"><span className="set-ic"><Ico n={i.icon} /></span>{i.label}</Link>
              ))}
            </div>
          </div>
        ))}
      </div>
    </>
  );
}
