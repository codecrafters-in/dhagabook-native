"use client";
import { useState } from "react";
import { Btn, Card, LinkBtn, PageHead } from "../../components/ds";
import { api } from "../../lib/api";
import { downloadCsv } from "../../lib/csv";
import { useSession } from "../session";
import { errText, ToggleRow, usePref } from "./ui";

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
        <p className="sub" style={{ margin: 0 }}>In Excel choose File, Save As, CSV, then upload it on the page below. Each page has a sample sheet to start from.</p>
        <div className="set-g3">
          <div className="set-drop" style={{ minHeight: 0 }}><b style={{ color: "var(--ink)" }}>Products and stock</b><LinkBtn kind="secondary" icon="upload" href="/app/products/import">Import products</LinkBtn></div>
          <div className="set-drop" style={{ minHeight: 0 }}><b style={{ color: "var(--ink)" }}>Customers, vendors and opening balances</b><LinkBtn kind="secondary" icon="upload" href="/app/parties/import">Import parties</LinkBtn></div>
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
