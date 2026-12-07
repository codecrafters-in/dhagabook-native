"use client";
import { ROLE_MATRIX, ROLE_MATRIX_ROLES, type Access } from "@dhagabook/shared";
import { Btn, Card, Chip, PageHead, Tbl } from "../../components/ds";
import { ToggleRow, usePref } from "./ui";

const TONE: Record<Access, "green" | "yellow" | "blue" | "grey"> = { Full: "green", "Own only": "yellow", View: "blue", "No access": "grey" };

export function Roles() {
  const p = usePref("roles");
  const off = !p.canEdit || !p.v;
  const set = (k: "hidePurchasePrice" | "discountCap" | "approveOldEdits") => (x: boolean) => void p.save({ ...p.v!, [k]: x });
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
      <Card title="Extra limits">
        <ToggleRow title="Hide purchase price from salesmen" sub="They see only selling price" on={p.v?.hidePurchasePrice ?? false} disabled={off} onChange={set("hidePurchasePrice")} />
        <ToggleRow title="Salesmen cannot give discount above 5%" sub="Owner approves more" on={p.v?.discountCap ?? false} disabled={off} onChange={set("discountCap")} />
        <ToggleRow title="Ask owner to approve edits to old invoices" on={p.v?.approveOldEdits ?? false} disabled={off} onChange={set("approveOldEdits")} />
      </Card>
      {p.error && <p className="set-err" role="alert">{p.error}</p>}
    </>
  );
}
