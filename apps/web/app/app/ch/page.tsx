"use client";
import { useEffect, useState } from "react";
import type { NumberingSeries } from "@dhagabook/shared";
import { settings } from "../../lib/api";
import { useI18n } from "../../lib/i18n";
import { Skeleton } from "../../components/ui";
import { useSession } from "../session";

/** Cash book (CH). Only reachable with the CH right: the menu is hidden and the API answers 404 without it. */
export default function Ch() {
  const s = useSession();
  const { t } = useI18n();
  const [list, setList] = useState<NumberingSeries[] | null>(null);
  const [denied, setDenied] = useState(false);
  useEffect(() => { settings.chNumbering(s.team.id).then(setList, () => setDenied(true)); }, [s.team.id]);
  if (denied) return <div className="page-h"><h1>404</h1><p className="muted">This page does not exist.</p></div>;
  return (
    <>
      <div className="page-h"><h1>{t("nav.ch")}</h1></div>
      <section className="card">
        <h2 style={{ fontSize: 17, marginBottom: 8 }}>{t("settings.numbering")}</h2>
        {!list ? <Skeleton h={60} /> : <ul className="list">{list.map((n) => <li key={n.id} className="row"><span>{n.docType} · <code>{n.pattern}</code></span><span className="badge">{n.preview}</span></li>)}</ul>}
        <p className="muted" style={{ marginBottom: 0 }}>CH bills, receipts and the day book arrive in later sprints.</p>
      </section>
    </>
  );
}
