"use client";
import { useState } from "react";
import { Btn, Card, Ico, PageHead } from "../../components/ds";
import { api } from "../../lib/api";
import { downloadCsv } from "../../lib/csv";
import { useSession } from "../session";
import { errText, NotConnected, ToggleRow, usePref } from "./ui";

const SAMPLES: Record<string, (string | number)[][]> = {
  "Products and stock": [["Design no", "Name", "Category", "Size", "Colour", "Unit", "Cost", "Selling price", "Opening stock", "Godown"], ["D-101", "Cotton print 44 inch", "Cotton", "44 inch", "Indigo", "Meter", 120, 180, 500, "Surat godown"]],
  "Customers and vendors": [["Name", "Type", "Phone", "GSTIN", "City", "Credit days"], ["Raj Textiles", "Customer", "9800000000", "", "Surat", 30]],
  "Opening balances": [["Party", "Bill no", "Date", "Amount", "Type"], ["Raj Textiles", "OB-1", "2026-03-31", 25000, "Receivable"]],
};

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
  const p = usePref("backup");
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
  return (
    <>
      <PageHead title="Import and backup" sub="Bring your old data in. Keep your data safe." crumbs={[{ href: "/app/settings", label: "Settings" }]} />
      {msg && <p className="set-err" role="alert">{msg}</p>}
      <Card title="Import from Excel">
        <NotConnected>Excel import is not connected yet. Download a sample sheet to prepare your data now; the Dhagabook team can load it for you.</NotConnected>
        <div className="set-drop"><Ico n="upload" /><span>Drop Excel file here</span></div>
        <div className="set-g3">
          {Object.entries(SAMPLES).map(([name, rows]) => (
            <div key={name} className="set-drop" style={{ minHeight: 0 }}><b style={{ color: "var(--ink)" }}>{name}</b><Btn kind="secondary" icon="download" onClick={() => downloadCsv(`${name.toLowerCase().replace(/ /g, "-")}-sample.csv`, rows)}>Download sample</Btn></div>
          ))}
        </div>
      </Card>
      <Card title="Backup">
        <p className="sub" style={{ margin: 0 }}>Your data is saved automatically every night.</p>
        <div><Btn kind="secondary" icon="download" disabled title="Full backup download is not connected yet">Download full backup</Btn></div>
        <ToggleRow title="Email weekly backup to owner" on={p.v?.weeklyEmail ?? false} disabled={!p.canEdit || !p.v} onChange={(x) => void p.save({ weeklyEmail: x })} />
      </Card>
      <Card title="Export">
        <div style={{ display: "flex", gap: 10, flexWrap: "wrap" }}>
          <Btn kind="secondary" icon="download" onClick={() => void exportInvoices()}>Export all invoices</Btn>
          <Btn kind="secondary" icon="download" onClick={() => void exportParties()}>Export all parties</Btn>
        </div>
      </Card>
    </>
  );
}
