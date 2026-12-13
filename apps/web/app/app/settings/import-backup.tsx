"use client";
import { useState } from "react";
import { Btn, Card, LinkBtn, PageHead } from "../../components/ds";
import { api, payments } from "../../lib/api";
import { downloadCsv } from "../../lib/csv";
import { useSession } from "../session";
import { errText } from "./ui";

type Page<T> = { items: T[]; nextCursor: string | null };
async function all<T>(path: string): Promise<T[]> {
  const out: T[] = []; let cursor: string | null = null;
  do {
    const r: Page<T> = await api<Page<T>>(`${path}${path.includes("?") ? "&" : "?"}limit=100${cursor ? `&cursor=${encodeURIComponent(cursor)}` : ""}`, { auth: true });
    out.push(...r.items); cursor = r.nextCursor;
  } while (cursor && out.length < 20000);
  return out;
}

export function ImportBackup() {
  const s = useSession();
  const [msg, setMsg] = useState<string>();
  const run = async (fn: () => Promise<void>) => { setMsg(undefined); try { await fn(); } catch (e) { setMsg(errText(e)); } };
  const exportInvoices = () => run(async () => {
    const rows = await all<{ number: string; date: string; partyName: string; total: number; status: string; paid: number; outstanding: number }>(`/teams/${s.team.id}/sales/docs?kind=invoice`);
    downloadCsv("invoices.csv", [["Number", "Date", "Party", "Total", "Paid", "Outstanding", "Status"], ...rows.map((r) => [r.number, r.date, r.partyName, r.total, r.paid, r.outstanding, r.status])]);
  });
  const exportParties = () => run(async () => {
    const rows = await all<{ name: string; kinds: string[]; phone: string; city: string; gstin: string }>(`/teams/${s.team.id}/parties`);
    downloadCsv("parties.csv", [["Name", "Type", "Phone", "City", "GSTIN"], ...rows.map((r) => [r.name, r.kinds.join(" / "), r.phone, r.city, r.gstin])]);
  });
  const exportProducts = () => run(async () => {
    const rows = await all<{ designNo: string; name: string; categoryName: string | null; mrp: number; priceWholesale: number; stock: number; unitName: string | null }>(`/teams/${s.team.id}/products`);
    downloadCsv("products.csv", [["Design no", "Name", "Category", "MRP", "Wholesale price", "Stock", "Unit"], ...rows.map((r) => [r.designNo, r.name, r.categoryName ?? "", r.mrp, r.priceWholesale, r.stock, r.unitName ?? ""])]);
  });
  const exportBills = () => run(async () => {
    const rows = await all<{ number: string; vendorBillNo: string; date: string; partyName: string; total: number; status: string; paid: number; outstanding: number }>(`/teams/${s.team.id}/purchase/docs?kind=bill`);
    downloadCsv("vendor-bills.csv", [["Number", "Vendor bill no", "Date", "Vendor", "Total", "Paid", "Outstanding", "Status"], ...rows.map((r) => [r.number, r.vendorBillNo, r.date, r.partyName, r.total, r.paid, r.outstanding, r.status])]);
  });
  const exportPayments = () => run(async () => {
    const rows = await all<{ number: string; kind: string; date: string; partyName: string; amount: number; mode: string; reference: string; status: string }>(`/teams/${s.team.id}/payments`);
    downloadCsv("payments.csv", [["Number", "Type", "Date", "Party", "Amount", "How", "Reference", "Status"], ...rows.map((r) => [r.number, r.kind === "receipt" ? "Received" : "Paid", r.date, r.partyName, r.amount, r.mode, r.reference, r.status])]);
  });
  const exportExpenses = () => run(async () => {
    const r = await payments.expenseReport(s.team.id, {});
    downloadCsv("expenses.csv", [["Date", "Type", "Paid to", "How", "Account", "Note", "Amount"], ...r.items.map((x) => [x.date, x.category, x.paidTo, x.mode, x.accountName, x.note, x.amount])]);
  });
  const exportAll = () => run(async () => { await exportInvoices(); await exportBills(); await exportPayments(); await exportExpenses(); await exportParties(); await exportProducts(); });
  return (
    <>
      <PageHead title="Import and backup" sub="Bring your old data in, or download a copy of your records" crumbs={[{ href: "/app/settings", label: "Settings" }]} />
      {msg && <p className="set-err" role="alert">{msg}</p>}
      <Card title="Import from Excel">
        <p className="sub" style={{ margin: 0 }}>In Excel choose File, Save As, CSV, then upload it on the page below. Each page has a sample sheet to start from.</p>
        <div className="set-g3">
          <div className="set-drop" style={{ minHeight: 0 }}><b style={{ color: "var(--ink)" }}>Products and stock</b><LinkBtn kind="secondary" icon="upload" href="/app/products/import">Import products</LinkBtn></div>
          <div className="set-drop" style={{ minHeight: 0 }}><b style={{ color: "var(--ink)" }}>Customers, vendors and opening balances</b><LinkBtn kind="secondary" icon="upload" href="/app/parties/import">Import parties</LinkBtn></div>
        </div>
      </Card>
      <Card title="Download your records" sub="These files open in Excel. Keep a copy somewhere safe.">
        <div style={{ display: "flex", gap: 10, flexWrap: "wrap" }}>
          <Btn icon="download" onClick={() => void exportAll()}>Download everything</Btn>
          <Btn kind="secondary" icon="download" onClick={() => void exportInvoices()}>Export all invoices</Btn>
          <Btn kind="secondary" icon="download" onClick={() => void exportBills()}>Export vendor bills</Btn>
          <Btn kind="secondary" icon="download" onClick={() => void exportPayments()}>Export receipts and payments</Btn>
          <Btn kind="secondary" icon="download" onClick={() => void exportExpenses()}>Export expenses</Btn>
          <Btn kind="secondary" icon="download" onClick={() => void exportProducts()}>Export products</Btn>
          <Btn kind="secondary" icon="download" onClick={() => void exportParties()}>Export all parties</Btn>
        </div>
      </Card>
    </>
  );
}
