"use client";
import { ROLE_MATRIX, ROLE_MATRIX_ROLES, type Access } from "@dhagabook/shared";
import { Btn, Card, Chip, PageHead, Tbl } from "../../components/ds";

const TONE: Record<Access, "green" | "yellow" | "blue" | "grey"> = { Full: "green", "Own only": "yellow", View: "blue", "No access": "grey" };

export function Roles() {
  return (
    <>
      <PageHead title="Roles and access" sub="Decide who can see and do what" crumbs={[{ href: "/app/settings", label: "Settings" }]}>
        <Btn kind="secondary" icon="plus" disabled title="Custom roles are not available yet">Add role</Btn>
      </PageHead>
      <Card>
        <Tbl head={[{ label: "Area" }, ...ROLE_MATRIX_ROLES.map((r) => ({ label: r }))]} min={640}>
          {ROLE_MATRIX.map((r) => (
            <tr key={r.area}><td className="b">{r.area}</td>{r.access.map((a, i) => <td key={i}><Chip tone={TONE[a]}>{a}</Chip></td>)}</tr>
          ))}
        </Tbl>
      </Card>
    </>
  );
}
