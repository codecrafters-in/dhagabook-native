"use client";
import { useParams } from "next/navigation";
import type { ComponentType } from "react";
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

export default function Section() {
  const { section } = useParams<{ section: string }>();
  const Page = PAGES[section];
  return Page ? <Page /> : <p className="muted">Unknown section.</p>;
}
