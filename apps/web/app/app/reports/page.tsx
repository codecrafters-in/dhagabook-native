"use client";
import Link from "next/link";
import { useState } from "react";
import { Card, Ico, PageHead, SearchBox } from "../../components/ds";

const R = "/app/reports";
const GROUPS: { title: string; items: [string, string][] }[] = [
  { title: "Sales", items: [["Sales by party", `${R}/sales-by?kind=party`], ["Sales by agent", `${R}/sales-by?kind=agent`], ["Sales by design and color", `${R}/design`]] },
  { title: "Purchase", items: [["Purchase by vendor", `${R}/sales-by?kind=vendor`]] },
  { title: "Stock", items: [["Stock summary", `${R}/stock`], ["Low stock", "/app/stock?low=1"]] },
  { title: "Money", items: [["Party ledger", "/app/ledger"], ["Receivable ageing", `${R}/ageing`], ["Payable ageing", `${R}/ageing?type=payable`], ["Profit and loss", `${R}/profit-loss`]] },
  { title: "Staff and agents", items: [["Attendance sheet", "/app/attendance"], ["Salary register", "/app/payroll"], ["Agent commission: paid and due", "/app/agents"]] },
];

export default function Reports() {
  const [q, setQ] = useState("");
  const g = GROUPS.map((x) => ({ ...x, items: x.items.filter(([n]) => n.toLowerCase().includes(q.trim().toLowerCase())) })).filter((x) => x.items.length);
  return (
    <>
      <PageHead title="Reports" sub="Every report you need, nothing extra"><SearchBox value={q} onChange={setQ} placeholder="Search reports" label="Search reports" /></PageHead>
      {g.length === 0 && <Card><p className="empty">No report matches “{q}”.</p></Card>}
      <div className="pr-rl">{g.map((x) => <Card key={x.title} title={x.title}><div className="pr-rl1">{x.items.map(([n, h]) => <Link key={n} href={h}>{n}<Ico n="chevron" size={16} /></Link>)}</div></Card>)}</div>
    </>
  );
}
