"use client";
import { useRouter } from "next/navigation";
import { useEffect } from "react";
import { useSession } from "../session";
import { itemHref, SET_GROUPS } from "./nav";

/** Settings has no start screen: it opens the first page this person can use, with the section list beside it. */
export default function SettingsHome() {
  const s = useSession(), r = useRouter();
  useEffect(() => {
    const first = SET_GROUPS.flatMap((g) => g.items).find((i) => !i.need || s.can(i.need, "view"));
    r.replace(first ? itemHref(first) : "/app");
  }, [s, r]);
  return null;
}
