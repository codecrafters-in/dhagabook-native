"use client";
import Link from "next/link";
import { useParams } from "next/navigation";
import { useEffect, useState } from "react";
import type { SalesDoc } from "@dhagabook/shared";
import { sales } from "../../../../lib/api";
import { SalesForm } from "../../../../components/sales-form";
import { Skeleton } from "../../../../components/ui";
import { useSession } from "../../../session";

export default function EditSale() {
  const { id } = useParams<{ id: string }>();
  const s = useSession();
  const [d, setD] = useState<SalesDoc | null>(null);
  useEffect(() => { void sales.get(s.team.id, id).then(setD); }, [s.team.id, id]);
  if (!d) return <div className="card" aria-busy="true"><Skeleton h={120} /></div>;
  return (
    <>
      <div className="page-h"><div><p className="muted" style={{ margin: 0 }}><Link href={`/app/sales/${id}`}>{d.number}</Link></p><h1>Edit {d.kind}</h1></div></div>
      <SalesForm kind={d.kind === "order" ? "order" : "quotation"} edit={d} />
    </>
  );
}
