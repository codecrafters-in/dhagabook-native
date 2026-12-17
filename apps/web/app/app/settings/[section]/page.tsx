"use client";
import Link from "next/link";
import { useParams, useRouter } from "next/navigation";
import { useEffect, type ComponentType } from "react";
import { SET_GROUPS, itemHref } from "../nav";
import { Activity } from "../activity";
import { Attributes } from "../attributes";
import { Books } from "../books";
import { Branding } from "../branding";
import { Company } from "../company";
import { EInvoice } from "../einvoice";
import { Godowns } from "../godowns";
import { ImportBackup } from "../import-backup";
import { Modules } from "../modules";
import { Numbering } from "../numbering";
import { Roles } from "../roles";
import { Taxes } from "../taxes";
import { Terms } from "../terms";
import { Units } from "../units";
import { Users } from "../users";
import { WhatsApp } from "../whatsapp";

const PAGES: Record<string, ComponentType> = {
  company: Company, books: Books, branding: Branding, numbering: Numbering, godowns: Godowns, attributes: Attributes, units: Units, taxes: Taxes, terms: Terms,
  users: Users, modules: Modules, roles: Roles, einvoice: EInvoice, whatsapp: WhatsApp, import: ImportBackup, activity: Activity,
};

/** Settings entries that live on their own page: typing the settings address for them goes to the real page. */
const MOVED = new Map(SET_GROUPS.flatMap((g) => g.items).filter((i) => i.href).map((i) => [i.k, itemHref(i)] as const));

export default function Section() {
  const { section } = useParams<{ section: string }>();
  const r = useRouter();
  const Page = PAGES[section], moved = MOVED.get(section);
  useEffect(() => { if (!Page && moved) r.replace(moved); }, [Page, moved, r]);
  if (Page) return <Page />;
  if (moved) return <p className="muted">Opening...</p>;
  return <div><h2 style={{ margin: "0 0 6px" }}>Page not found</h2><p className="muted">There is no settings page called &quot;{section}&quot;.</p><Link href="/app/settings">Back to Settings</Link></div>;
}
