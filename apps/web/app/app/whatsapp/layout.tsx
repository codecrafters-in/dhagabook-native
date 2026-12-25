"use client";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { useEffect, useRef, type ReactNode } from "react";

const TABS = [["/app/whatsapp/chats", "Chats"], ["/app/whatsapp/share", "Send designs"], ["/app/whatsapp/broadcast", "Broadcasts"], ["/app/whatsapp/automation", "Automatic messages"], ["/app/whatsapp/messages", "Messages"], ["/app/whatsapp/templates", "Templates"], ["/app/whatsapp/connection", "Number and limits"]] as const;

/** One menu on every WhatsApp page, so you can go from any page to any other in one tap. */
export default function WhatsappLayout({ children }: { children: ReactNode }) {
  const path = usePathname();
  const bar = useRef<HTMLElement>(null);
  // On a phone the strip scrolls sideways: bring the current page into view.
  useEffect(() => { bar.current?.querySelector<HTMLElement>("[aria-current=page]")?.scrollIntoView({ inline: "center", block: "nearest" }); }, [path]);
  const on = (h: string) => (h === "/app/whatsapp" ? path === h : path === h || path.startsWith(`${h}/`));
  return (
    <>
      <nav ref={bar} className="tabsbar wa-subnav" aria-label="WhatsApp sections">
        {TABS.map(([h, t]) => <Link key={h} href={h} aria-current={on(h) ? "page" : undefined}>{t}</Link>)}
      </nav>
      {children}
    </>
  );
}
