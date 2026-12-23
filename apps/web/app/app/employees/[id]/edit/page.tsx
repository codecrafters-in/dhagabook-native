"use client";
import { useParams } from "next/navigation";
import { Card, Empty, PageHead, SkelBlock } from "../../../../components/ds";
import { hr } from "../../../../lib/ext-api";
import { useSession } from "../../../session";
import { useLoad } from "../../../_ext/ui";
import { EmployeeForm } from "../../employee-form";

export default function EditEmployee() {
  const s = useSession(), { id } = useParams<{ id: string }>();
  const { data, error } = useLoad(() => hr.employees(s.team.id), [s.team.id]);
  const row = data?.rows.find((x) => x.id === id);
  if (!s.can("hr", "edit")) return <><PageHead title="Edit employee" /><Card><Empty>You cannot change employees.</Empty></Card></>;
  if (!data) return error ? <p className="err" role="alert">{error}</p> : <SkelBlock />;
  if (!row) return <><PageHead title="Edit employee" crumbs={[{ label: "Employees", href: "/app/employees" }, { label: "Edit" }]} /><Card><Empty>This employee was not found.</Empty></Card></>;
  return <EmployeeForm row={row} />;
}
