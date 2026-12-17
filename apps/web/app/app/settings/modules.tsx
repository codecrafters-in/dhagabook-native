"use client";
import { Card, PageHead, SkelBlock } from "../../components/ds";
import { ToggleRow, usePref } from "./ui";

/** Switch parts of the menu on or off. Nothing is deleted: a hidden part keeps its data and comes back when switched on. */
export function Modules() {
  const p = usePref("modules");
  if (!p.v) return <Card><SkelBlock /></Card>;
  const v = p.v;
  const row = (k: keyof typeof v, title: string, sub: string) => <ToggleRow key={k} title={title} sub={sub} on={v[k]} disabled={!p.canEdit} onChange={(x) => void p.save({ ...v, [k]: x })} />;
  return (
    <>
      <PageHead title="Menu parts" sub="Show only what your business uses" crumbs={[{ href: "/app/settings", label: "Settings" }]} />
      {p.error && <p className="set-err" role="alert">{p.error}</p>}
      <Card title="Optional parts">
        {row("production", "Production", "Production plan, bill of materials and job work. For those who make or dye fabric.")}
        {row("staff", "Staff and payroll", "Employees, attendance, leave and salary.")}
        {row("crm", "Leads", "Keep track of people who may become customers.")}
        {row("eInvoice", "e-Invoice", "The e-Invoice page, for businesses that must raise e-invoices.")}
        <p className="sub" style={{ margin: 0 }}>Sales, purchase, stock, accounts and GST are always shown. Hiding a part does not delete anything.</p>
      </Card>
    </>
  );
}
