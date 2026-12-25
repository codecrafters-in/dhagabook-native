"use client";
import { useParams } from "next/navigation";
import { Card, Empty, PageHead, SkelBlock } from "../../../../components/ds";
import { production } from "../../../../lib/ext-api";
import { useSession } from "../../../session";
import { useLoad } from "../../../_ext/ui";
import { BomForm } from "../../bom-form";

export default function EditBom() {
  const s = useSession(), { id } = useParams<{ id: string }>();
  const { data, error } = useLoad(() => production.boms(s.team.id), [s.team.id]);
  const row = data?.find((x) => x.id === id);
  if (!s.can("production", "edit")) return <><PageHead title="Edit bill of materials" /><Card><Empty>You cannot change bills of materials.</Empty></Card></>;
  if (!data) return error ? <p className="err" role="alert">{error}</p> : <SkelBlock />;
  if (!row) return <><PageHead title="Edit bill of materials" crumbs={[{ label: "Bill of materials", href: "/app/bom" }, { label: "Edit" }]} /><Card><Empty>This bill of materials was not found.</Empty></Card></>;
  return <BomForm key={row.id} row={row} others={data} />;
}
