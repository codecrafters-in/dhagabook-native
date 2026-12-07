"use client";
import { useParams } from "next/navigation";
import type { ComponentType } from "react";
import { Attributes } from "../attributes";
import { Billing } from "../billing";
import { Branding } from "../branding";
import { Company } from "../company";
import { EInvoice } from "../einvoice";
import { Godowns } from "../godowns";
import { ImportBackup } from "../import-backup";
import { Language } from "../language";
import { Numbering } from "../numbering";
import { Printers } from "../printers";
import { Roles } from "../roles";
import { Taxes } from "../taxes";
import { Terms } from "../terms";
import { Units } from "../units";
import { Users } from "../users";
import { WhatsApp } from "../whatsapp";

const PAGES: Record<string, ComponentType> = {
  company: Company, branding: Branding, numbering: Numbering, godowns: Godowns, attributes: Attributes, units: Units, taxes: Taxes, terms: Terms,
  users: Users, roles: Roles, einvoice: EInvoice, whatsapp: WhatsApp, printers: Printers, language: Language, import: ImportBackup, billing: Billing,
};

export default function Section() {
  const { section } = useParams<{ section: string }>();
  const Page = PAGES[section];
  return Page ? <Page /> : <p className="muted">Unknown section.</p>;
}
