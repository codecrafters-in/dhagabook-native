"use client";
import Link from "next/link";
import { usePathname } from "next/navigation";
import type { ReactNode } from "react";
import { MASTER_KINDS } from "@dhagabook/shared";
import { useI18n } from "../../lib/i18n";
import { useSession } from "../session";

export default function SettingsLayout({ children }: { children: ReactNode }) {
  const s = useSession();
  const { t } = useI18n();
  const path = usePathname();
  if (!s.can("settings", "view") && !s.can("masters", "edit")) {
    return <div className="page-h"><h1>{t("settings.title")}</h1><p className="muted" role="alert">You do not have access to settings.</p></div>;
  }
  const tabs = [
    ...(s.can("settings", "view") ? [{ k: "company", label: t("settings.company") }, { k: "numbering", label: t("settings.numbering") }] : []),
    ...MASTER_KINDS.map((k) => ({ k, label: t(`kind.${k}`) })),
  ];
  return (
    <>
      <div className="page-h"><h1>{t("settings.title")}</h1></div>
      <nav className="seg" aria-label="Settings sections">
        {tabs.map((x) => <Link key={x.k} href={`/app/settings/${x.k}`} aria-current={path === `/app/settings/${x.k}` ? "page" : undefined}>{x.label}</Link>)}
      </nav>
      {children}
    </>
  );
}
