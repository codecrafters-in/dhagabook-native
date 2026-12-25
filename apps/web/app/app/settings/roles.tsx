"use client";
import { useState } from "react";
import { ROLE_LABEL, ROLE_MATRIX, ROLE_MATRIX_ROLES, type Access } from "@dhagabook/shared";
import { Card, Chip, PageHead, Sel, Tbl } from "../../components/ds";

const TONE: Record<Access, "green" | "yellow" | "blue" | "grey"> = { Full: "green", "Add and edit": "green", "Add only": "yellow", View: "blue", "No access": "grey" };

export function Roles() {
  // On a phone the full matrix is too wide: one role at a time, picked on top. On a desktop the whole table shows.
  const [role, setRole] = useState<(typeof ROLE_MATRIX_ROLES)[number]>(ROLE_MATRIX_ROLES[0]!);
  const idx = Math.max(0, ROLE_MATRIX_ROLES.indexOf(role));
  return (
    <>
      <PageHead title="Roles and access" sub="What each role can do. Pick a role when you add someone to your team." crumbs={[{ href: "/app/settings", label: "Settings" }]} />
      <Card>
        <div className="roles-desk">
          <Tbl head={[{ label: "Area" }, ...ROLE_MATRIX_ROLES.map((r) => ({ label: ROLE_LABEL[r] }))]} min={700}>
            {ROLE_MATRIX.map((r) => (
              <tr key={r.area}><td className="b">{r.area}</td>{r.access.map((a, i) => <td key={i}><Chip tone={TONE[a]}>{a}</Chip></td>)}</tr>
            ))}
          </Tbl>
        </div>
        <div className="roles-phone">
          <Sel label="Role" value={role} onChange={(e) => setRole(e.target.value as typeof role)}>{ROLE_MATRIX_ROLES.map((r) => <option key={r} value={r}>{ROLE_LABEL[r]}</option>)}</Sel>
          <ul className="roles-list">
            {ROLE_MATRIX.map((r) => <li key={r.area}><span>{r.area}</span><Chip tone={TONE[r.access[idx] ?? "No access"]}>{r.access[idx] ?? "No access"}</Chip></li>)}
          </ul>
        </div>
      </Card>
    </>
  );
}
