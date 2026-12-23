"use client";
import Link from "next/link";
import { useParams } from "next/navigation";
import { Card, Empty, PageHead, SkelBlock } from "../../../../components/ds";
import { production } from "../../../../lib/ext-api";
import { useSession } from "../../../session";
import { Err, useLoad } from "../../../_ext/ui";
import { PlanForm } from "../../plan-form";

export default function ChangeProduction() {
  const s = useSession(), { id } = useParams<{ id: string }>();
  const boms = useLoad(() => production.boms(s.team.id), [s.team.id]), d = useLoad(() => production.plan(s.team.id, id), [s.team.id, id]);
  const no = (text: string) => <><PageHead title="Change production" crumbs={[{ href: "/app/production-plan", label: "Production" }, { label: "Change" }]} /><Card><Empty>{text} <Link href={`/app/production-plan/${id}`} className="lnk">Back to the order</Link></Empty></Card></>;
  if (!s.can("production", "edit")) return no("You cannot change production orders.");
  if (!boms.data || !d.data) return boms.error || d.error ? <Err>{boms.error ?? d.error}</Err> : <SkelBlock />;
  if (d.data.plan.status !== "planned") return no("Only an order that has not started can be changed. Move it back to Planned first.");
  return <PlanForm key={id} d={d.data} boms={boms.data} />;
}
