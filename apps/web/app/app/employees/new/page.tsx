"use client";
import { PageHead, Card, Empty } from "../../../components/ds";
import { useSession } from "../../session";
import { EmployeeForm } from "../employee-form";

export default function NewEmployee() {
  const s = useSession();
  if (!s.can("hr", "create")) return <><PageHead title="Add employee" /><Card><Empty>You cannot add employees.</Empty></Card></>;
  return <EmployeeForm />;
}
