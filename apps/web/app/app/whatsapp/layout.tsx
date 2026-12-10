"use client";
import Link from "next/link";
import { usePathname } from "next/navigation";
import type { ReactNode } from "react";

const TABS = [["/app/whatsapp", "Overview"], ["/app/whatsapp/templates", "Templates"], ["/app/whatsapp/log", "Message log"], ["/app/whatsapp/broadcast", "Broadcasts"], ["/app/whatsapp/automation", "Automatic messages"]] as const;

/** One menu on every WhatsApp page, so you can go from any page to any other in one tap. */
export default function WhatsappLayout({ children }: { children: ReactNode }) {
  const path = usePathname();
  const on = (h: string) => (h === "/app/whatsapp" ? path === h : path === h || path.startsWith(`${h}/`));
  return (
    <>
      <nav className="tabsbar wa-subnav" aria-label="WhatsApp sections">
        {TABS.map(([h, t]) => <Link key={h} href={h} aria-current={on(h) ? "page" : undefined}>{t}</Link>)}
      </nav>
      {children}
    </>
  );
}
