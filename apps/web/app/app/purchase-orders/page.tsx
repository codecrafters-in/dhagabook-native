"use client";
import { usePager } from "../../components/pager";
import Link from "next/link";
import { useCallback, useEffect, useState } from "react";
import type { PurchaseOrderItem } from "@dhagabook/shared";
import { ApiError } from "../../lib/api";
import { purchaseOrders } from "../../lib/api-purchase";
import { downloadCsv } from "../../lib/csv";
import { Btn, Empty, Ico, LinkBtn, PageHead, SearchBox, TabsBar, Tbl } from "../../components/ds";
import { useDebounced } from "../../components/use-debounced";
import { useSession } from "../session";
import { FilterMenu, PERIODS, RowMenu, StatusChip, fmtDay, periodRange, useVendors, type Period, rupee } from "./bits";

const TABS = [{ id: "all", label: "All" }, { id: "sent", label: "Ordered" }, { id: "part_received", label: "Part received" }, { id: "received", label: "Received" }];

export default function PurchaseOrders() {
  const s = useSession();
  const [tab, setTab] = useState("all");
  const [q, setQ] = useState(""); const dq = useDebounced(q, 250);
  const [period, setPeriod] = useState<Period>("month");
  const [vendor, setVendor] = useState("all");
  const vendors = useVendors();
  const [items, setItems] = useState<PurchaseOrderItem[] | null>(null);
  const [next, setNext] = useState<string | null>(null);
  const [error, setError] = useState<string>();
  const [sel, setSel] = useState<Set<string>>(new Set());
  const load = useCallback((cursor?: string) => {
    const r = periodRange(period);
    return purchaseOrders.list(s.team.id, { status: tab === "all" ? undefined : tab, q: dq.trim(), partyId: vendor === "all" ? undefined : vendor, ...r, cursor }).then(
      (p) => { setItems((c) => (cursor && c ? [...c, ...p.items] : p.items)); setNext(p.nextCursor); setError(undefined); },
      (e) => setError(e instanceof ApiError ? e.message : "Could not load the orders."));
  }, [s.team.id, tab, dq, period, vendor]);
  useEffect(() => { setItems(null); setSel(new Set()); void load(); }, [load]);

  const rows = items ?? [];
  const pg = usePager(rows, !!next, () => (next ? load(next) : undefined));
  const allOn = rows.length > 0 && rows.every((r) => sel.has(r.id));
  const exportCsv = () => {
    const pick = sel.size ? rows.filter((r) => sel.has(r.id)) : rows;
    downloadCsv("purchase-orders.csv", [["Order", "Date", "Vendor", "Expected", "Qty (m)", "Amount", "Status"], ...pick.map((r) => [r.number, r.date, r.partyName, r.expectedDate ?? "", r.qty, r.total, r.status])]);
  };
  const canEdit = s.can("purchase", "edit");

  return (
    <>
      <PageHead title="Purchase orders" sub="Orders placed with vendors">
        {s.can("purchase", "create") && <LinkBtn href="/app/purchase-orders/new" icon="plus">New order</LinkBtn>}
      </PageHead>
      <TabsBar items={TABS} value={tab} onChange={setTab} />
      <div className="po-tools">
        <div className="grp">
          <SearchBox value={q} onChange={setQ} placeholder="Search order or vendor" width={300} />
          <FilterMenu label="Period" value={period} options={PERIODS} onChange={(v) => setPeriod(v as Period)} />
          <FilterMenu label="All vendors" value={vendor} options={[{ id: "all", label: "All vendors" }, ...vendors.map((v) => ({ id: v.id, label: v.name }))]} onChange={setVendor} />
        </div>
        <div className="grp">
          <Btn kind="secondary" icon="download" onClick={exportCsv} disabled={rows.length === 0}>Export</Btn>
          <button type="button" className="tbtn icon" aria-label="Print" onClick={() => window.print()}><Ico n="print" size={20} /></button>
        </div>
      </div>
      {error && <p className="err" role="alert">{error}</p>}
      <Tbl min={640} head={[{ label: <input type="checkbox" aria-label="Select all" checked={allOn} onChange={(e) => setSel(e.target.checked ? new Set(rows.map((r) => r.id)) : new Set())} />, w: 44 }, { label: "Order" }, { label: "Date" }, { label: "Vendor" }, { label: "Expected" }, { label: "Qty (m)", right: true }, { label: "Amount", right: true }, { label: "Status" }, { label: "", w: 56 }]}>
        {items === null && !error ? <tr><td colSpan={9}><Empty>Loading…</Empty></td></tr>
          : rows.length === 0 ? <tr><td colSpan={9}><Empty>No purchase orders yet. Use New order to place one with a vendor.</Empty></td></tr>
          : pg.view.map((r) => (
            <tr key={r.id}>
              <td className="chkc"><input type="checkbox" aria-label="Select row" checked={sel.has(r.id)} onChange={(e) => setSel((c) => { const n = new Set(c); if (e.target.checked) n.add(r.id); else n.delete(r.id); return n; })} /></td>
              <td><Link className="num" href={`/app/purchase-orders/${r.id}`}>{r.number}</Link></td>
              <td>{fmtDay(r.date)}</td><td>{r.partyName}</td><td>{fmtDay(r.expectedDate)}</td>
              <td className="r">{r.qty.toLocaleString("en-IN")}</td><td className="r">{rupee(r.total)}</td><td><StatusChip status={r.status} /></td>
              <RowMenu items={[{ label: "Open", href: `/app/purchase-orders/${r.id}` }, canEdit && (r.status === "draft" || r.status === "sent") && { label: "Edit", href: `/app/purchase-orders/${r.id}/edit` }]} />
            </tr>))}
      </Tbl>
      {pg.node}
    </>
  );
}
