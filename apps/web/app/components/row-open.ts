"use client";
import { useRouter } from "next/navigation";
import type { MouseEvent } from "react";

/** Make a whole table row open its page on click, without hijacking clicks on the checkbox, links, buttons or menus inside it. The row's own link stays for keyboard and screen-reader users. */
export function useRowOpen() {
  const r = useRouter();
  return (href: string | null | undefined) => (href ? { className: "rowlink", onClick: (e: MouseEvent) => { if ((e.target as HTMLElement).closest("a,button,input,select,textarea,label,[role=menu],[role=menuitem]")) return; r.push(href); } } : {});
}
