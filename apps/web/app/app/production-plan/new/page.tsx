"use client";
import { useEffect, useState } from "react";
import { Card, Empty, PageHead, SkelBlock } from "../../../components/ds";
import { production } from "../../../lib/ext-api";
import { useSession } from "../../session";
import { Err, useLoad } from "../../_ext/ui";
import { PlanForm, type Seed } from "../plan-form";

export default function NewProduction() {
  const s = useSession(), boms = useLoad(() => production.boms(s.team.id), [s.team.id]);
  // Arriving from "Suggested to make" or a bill of materials: the product (and how many) are filled in.
  const [seed, setSeed] = useState<Seed>();
  useEffect(() => { const q = new URLSearchParams(window.location.search); setSeed({ variantId: q.get("variant") ?? "", label: q.get("label") ?? "", bomId: q.get("bom") ?? "", qty: q.get("qty") ?? "" }); }, []);
  if (!s.can("production", "create")) return <><PageHead title="New production" crumbs={[{ href: "/app/production-plan", label: "Production" }, { label: "New" }]} /><Card><Empty>You cannot make production orders.</Empty></Card></>;
  if (!seed || !boms.data) return boms.error ? <Err>{boms.error}</Err> : <SkelBlock />;
  return <PlanForm seed={seed} boms={boms.data} />;
}
