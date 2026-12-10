"use client";
import Link from "next/link";
import { useState } from "react";
import { Card, Ico, PageHead, SearchBox } from "../../components/ds";

const R = "/app/reports";
const GROUPS: { title: string; items: [string, string][] }[] = [
  { title: "Sales", items: [["Sales register", "/app/invoices"], ["Sales by party", `${R}/sales-by?kind=party`], ["Sales by agent", `${R}/sales-by?kind=agent`], ["Sales by design and color", `${R}/design`]] },
  { title: "Purchase", items: [["Purchase register", "/app/vendor-bills"], ["Purchase by vendor", `${R}/sales-by?kind=vendor`]] },
  { title: "Stock", items: [["Stock summary", `${R}/stock`], ["Stock ledger", "/app/stock"], ["Slow moving stock", "/app/stock?slow=1"], ["Low stock", "/app/stock"], ["Roll register", "/app/bundles"]] },
  { title: "Money", items: [["Party ledger", "/app/ledger"], ["Receivable ageing", `${R}/ageing`], ["Payable ageing", `${R}/ageing?type=payable`], ["Day book", "/app/day-book"], ["Cash and bank", "/app/cash-bank"], ["Profit and loss", `${R}/profit-loss`]] },
  { title: "GST", items: [["GSTR-1", "/app/gstr-1"], ["GSTR-3B", "/app/gstr-3b"], ["HSN summary", "/app/hsn-summary"], ["e-Invoice register", "/app/e-invoice"], ["e-Way bill register", "/app/e-way-bill"], ["Input tax credit", "/app/gstr-3b"]] },
  { title: "Staff and agents", items: [["Attendance sheet", "/app/attendance"], ["Salary register", "/app/payroll"], ["Agent commission", "/app/agents"]] },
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
