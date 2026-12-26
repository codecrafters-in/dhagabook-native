"use client";
import Link from "next/link";
import { useState } from "react";
import { Empty, Ico, ListToolbar, PageHead } from "../../components/ds";
import type { IconName } from "../../components/icons";

const R = "/app/reports";
type Item = { name: string; desc: string; href: string; icon: IconName };
const GROUPS: { title: string; items: Item[] }[] = [
  { title: "Sales", items: [
    { name: "Sales register", desc: "Every bill with GSTIN, taxable value and GST", href: `${R}/register?side=sales`, icon: "receipt" },
    { name: "Sales by party", desc: "Who bought the most, before GST", href: `${R}/sales-by?kind=party`, icon: "users" },
    { name: "Sales by agent", desc: "What each agent brought in", href: `${R}/sales-by?kind=agent`, icon: "staff" },
    { name: "Sales by design and color", desc: "Which designs and colors sell best", href: `${R}/design`, icon: "chart" },
  ] },
  { title: "Purchase", items: [{ name: "Purchase register", desc: "Every purchase bill with GSTIN, taxable value and input GST", href: `${R}/register?side=purchase`, icon: "receipt" }, { name: "Purchase by supplier", desc: "Who you bought from, before GST", href: `${R}/sales-by?kind=vendor`, icon: "cart" }] },
  { title: "GST returns", items: [
    { name: "GSTR-1", desc: "Sales for the month, ready to upload", href: "/app/gstr-1", icon: "receipt" },
    { name: "GSTR-3B", desc: "Tax to pay and input credit", href: "/app/gstr-3b", icon: "receipt" },
    { name: "HSN summary", desc: "Goods sold by HSN code", href: "/app/hsn-summary", icon: "receipt" },
  ] },
  { title: "Stock", items: [
    { name: "Stock summary", desc: "What is on hand, by category", href: `${R}/stock`, icon: "box" },
    { name: "Low stock", desc: "Items that need re-ordering", href: "/app/stock?low=1", icon: "layers" },
  ] },
  { title: "Money", items: [
    { name: "Party ledger", desc: "Every entry for a customer or supplier", href: "/app/ledger", icon: "receipt" },
    { name: "Receivable ageing", desc: "Who owes you, and for how long", href: `${R}/ageing`, icon: "wallet" },
    { name: "Payable ageing", desc: "What you owe, and for how long", href: `${R}/ageing?type=payable`, icon: "cart" },
    { name: "GST input credit check (GSTR-2B)", desc: "Match supplier bills on the portal with your purchase bills", href: `${R}/gstr2b`, icon: "chart" },
    { name: "Trial balance and balance sheet", desc: "Where the books stand today", href: `${R}/trial-balance`, icon: "chart" },
    { name: "Profit and loss", desc: "Sales less cost and expenses", href: `${R}/profit-loss`, icon: "chart" },
    { name: "Cash flow", desc: "Cash and bank in and out: operating, investing and financing", href: `${R}/cash-flow`, icon: "chart" },
  ] },
  { title: "Staff and agents", items: [
    { name: "Attendance sheet", desc: "Who came in, day by day", href: "/app/attendance", icon: "calendar" },
    { name: "Salary register", desc: "Pay for the month", href: "/app/payroll", icon: "wallet" },
    { name: "Agent commission", desc: "Paid and due, per agent", href: "/app/agents", icon: "tag" },
  ] },
];

export default function Reports() {
  const [q, setQ] = useState("");
  const f = q.trim().toLowerCase();
  const g = GROUPS.map((x) => ({ ...x, items: x.items.filter((i) => !f || `${i.name} ${i.desc}`.toLowerCase().includes(f)) })).filter((x) => x.items.length);
  return (
    <>
      <PageHead title="Reports" sub="Every report you need, nothing extra" />
      <ListToolbar search={{ value: q, onChange: setQ, placeholder: "Search reports", label: "Search reports" }} />
      {g.length === 0 && <div className="card"><Empty>No report matches “{q}”.</Empty></div>}
      {g.map((x) => (
        <section key={x.title} className="rp-sec" aria-label={x.title}>
          <h2>{x.title}</h2>
          <div className="rp-grid">
            {x.items.map((i) => (
              <Link key={i.name} href={i.href} className="rp-tile">
                <span className="rp-ic"><Ico n={i.icon} size={22} /></span>
                <span className="rp-tx"><b>{i.name}</b><small>{i.desc}</small></span>
                <Ico n="chevron" size={18} />
              </Link>
            ))}
          </div>
        </section>
      ))}
    </>
  );
}
