"use client";
import { useParams } from "next/navigation";
import { MASTER_KINDS, type MasterKind } from "@dhagabook/shared";
import { CompanyForm } from "./company";
import { MastersEditor } from "./masters";
import { NumberingEditor } from "./numbering";

export default function Section() {
  const { section } = useParams<{ section: string }>();
  if (section === "company") return <CompanyForm />;
  if (section === "numbering") return <NumberingEditor />;
  if ((MASTER_KINDS as readonly string[]).includes(section)) return <MastersEditor key={section} kind={section as MasterKind} />;
  return <p className="muted">Unknown section.</p>;
}
