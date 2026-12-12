"use client";
import { ROLE_LABEL, ROLE_MATRIX, ROLE_MATRIX_ROLES, type Access } from "@dhagabook/shared";
import { Card, Chip, PageHead, Tbl } from "../../components/ds";

const TONE: Record<Access, "green" | "yellow" | "blue" | "grey"> = { Full: "green", "Add and edit": "green", "Add only": "yellow", View: "blue", "No access": "grey" };

export function Roles() {
  return (
    <>
      <PageHead title="Roles and access" sub="What each role can do. Pick a role when you add someone to your team." crumbs={[{ href: "/app/settings", label: "Settings" }]} />
      <Card>
        <Tbl head={[{ label: "Area" }, ...ROLE_MATRIX_ROLES.map((r) => ({ label: ROLE_LABEL[r] }))]} min={820}>
          {ROLE_MATRIX.map((r) => (
            <tr key={r.area}><td className="b">{r.area}</td>{r.access.map((a, i) => <td key={i}><Chip tone={TONE[a]}>{a}</Chip></td>)}</tr>
          ))}
        </Tbl>
      </Card>
    </>
  );
}
