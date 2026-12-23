"use client";
import { useEffect, useState } from "react";
import { Card, Empty, PageHead } from "../../../components/ds";
import { production } from "../../../lib/ext-api";
import { useSession } from "../../session";
import { useLoad } from "../../_ext/ui";
import { BomForm } from "../bom-form";

export default function NewBom() {
  const s = useSession();
  const boms = useLoad(() => production.boms(s.team.id), [s.team.id]);
  // From a production order or a job that has no bill yet: the product is filled in, and saving goes back to it.
  const [seed, setSeed] = useState<{ id: string; label: string; back: boolean } | null | undefined>(undefined);
  useEffect(() => { const q = new URLSearchParams(window.location.search), id = q.get("variant"); setSeed(id ? { id, label: q.get("label") ?? "", back: q.get("back") === "1" } : null); }, []);
  if (!s.can("production", "create")) return <><PageHead title="New bill of materials" /><Card><Empty>You cannot make bills of materials.</Empty></Card></>;
  if (seed === undefined) return null;
  return <BomForm key={seed?.id ?? "new"} seed={seed ?? undefined} back={!!seed?.back} others={boms.data ?? []} />;
}
