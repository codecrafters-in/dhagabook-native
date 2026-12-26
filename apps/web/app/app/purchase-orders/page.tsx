"use client";
import { ArchiveRows, putAway, useArchive } from "../../components/archive-list";
import { usePager } from "../../components/pager";
import Link from "next/link";
import { useCallback, useEffect, useState } from "react";
import type { PurchaseOrderItem } from "@dhagabook/shared";
import { ApiError } from "../../lib/api";
import { purchaseOrders } from "../../lib/api-purchase";
import { downloadCsv } from "../../lib/csv";
import { Btn, BuyTabs, Empty, ListToolbar, PageHead, exportItems, TabsBar, Tbl, SkelRows } from "../../components/ds";
import { useDebounced } from "../../components/use-debounced";
import { useSession } from "../session";
import { BulkDelete } from "../../components/delete-flow";
import { MultiFilter } from "../../components/sales-bits";
import { FilterMenu, PERIODS, RowMenu, StatusChip, fmtDay, periodRange, useVendors, type Period, rupee } from "./bits";

const TABS = [{ id: "all", label: "All" }, { id: "sent", label: "Ordered" }, { id: "part_received", label: "Part received" }, { id: "received", label: "Received" }, { id: "draft", label: "Drafts" }, { id: "cancelled", label: "Cancelled" }];

/** Days past the expected date for an order that is still waiting for goods; 0 otherwise. */
const lateDays = (r: PurchaseOrderItem) => (r.expectedDate && (r.status === "sent" || r.status === "part_received") ? Math.max(0, Math.floor((Date.now() - Date.parse(r.expectedDate)) / 86400000)) : 0);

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
    return purchaseOrders.list(s.team.id, { archived: "0", status: tab === "all" ? undefined : tab, q: dq.trim(), partyId: vendor === "all" ? undefined : vendor, ...r, cursor }).then(
      (p) => { setItems((c) => (cursor && c ? [...c, ...p.items] : p.items)); setNext(p.nextCursor); setError(undefined); },
      (e) => setError(e instanceof ApiError ? e.message : "Could not load the orders."));
  }, [s.team.id, tab, dq, period, vendor]);
  useEffect(() => { setItems(null); setSel(new Set()); void load(); }, [load]);

  const rows = items ?? [];
  const pg = usePager(rows, !!next, () => (next ? load(next) : undefined));
  const allOn = rows.length > 0 && rows.every((r) => sel.has(r.id));
  const exportCsv = () => {
    const pick = sel.size ? rows.filter((r) => sel.has(r.id)) : rows;
    downloadCsv("purchase-orders.csv", [["Order", "Date", "Supplier", "Expected", "Qty", "Amount", "Status"], ...pick.map((r) => [r.number, r.date, r.partyName, r.expectedDate ?? "", r.qty, r.total, r.status])]);
  };
  const canEdit = s.can("purchase", "edit"), canDel = s.can("purchase", "delete");
  const [bulk, setBulk] = useState(false);
  const pickedPo = rows.filter((r) => sel.has(r.id) && r.status !== "cancelled");

  const arc = useArchive("po,purchase_order", () => load());
  return (
    <>
      <BuyTabs current="po" />
      <PageHead title="Purchase orders" sub="Orders placed with suppliers" primary={{ label: "New order", href: "/app/purchase-orders/new", hidden: !s.can("purchase", "create") }} more={exportItems(rows.length ? exportCsv : undefined)} />
      <TabsBar items={TABS} value={tab} onChange={setTab} />
      <ListToolbar archive={arc} search={{ value: q, onChange: setQ, placeholder: "Search order or supplier" }} active={0}
        filters={<>
          <FilterMenu label="Period" value={period} options={PERIODS} onChange={(v) => setPeriod(v as Period)} />
          <MultiFilter label="All suppliers" value={vendor} options={vendors.map((v) => ({ id: v.id, label: v.name }))} onChange={setVendor} />
        </>} />
                {canDel && pickedPo.length > 0 && <Btn kind="secondary" onClick={() => setBulk(true)}>Cancel {pickedPo.length} selected</Btn>}
      {error && <p className="err" role="alert">{error}</p>}
      {arc.on ? <ArchiveRows a={arc} q={q} /> : <>
      <Tbl cards compact={{ t: "Supplier", a: "Amount", s: "Order", d: "Date", p: "Status" }} min={640} head={[{ label: <input type="checkbox" aria-label="Select all" checked={allOn} onChange={(e) => setSel(e.target.checked ? new Set(rows.map((r) => r.id)) : new Set())} />, w: 44 }, { label: "Order" }, { label: "Date" }, { label: "Supplier" }, { label: "Expected" }, { label: "Qty", right: true }, { label: "Amount", right: true }, { label: "Status" }, { label: "", w: 56 }]}>
        {items === null && !error ? <SkelRows cols={9} />
          : rows.length === 0 ? <tr><td colSpan={9}><Empty icon="cart" add={{ label: "Order from a supplier", href: "/app/purchase-orders/new", hidden: !!q || vendor !== "all" || !s.can("purchase", "create") }}>{q || vendor !== "all" ? "Nothing matches these filters." : "No purchase orders here yet."}</Empty></td></tr>
          : pg.view.map((r) => (
            <tr key={r.id}>
              <td className="chkc"><input type="checkbox" aria-label="Select row" checked={sel.has(r.id)} onChange={(e) => setSel((c) => { const n = new Set(c); if (e.target.checked) n.add(r.id); else n.delete(r.id); return n; })} /></td>
              <td><Link className="num" href={`/app/purchase-orders/${r.id}`}>{r.number}</Link></td>
              <td>{fmtDay(r.date)}</td><td><Link href={`/app/parties/${r.partyId}`}>{r.partyName}</Link></td><td>{lateDays(r) > 0 ? <span style={{ color: "#C0392B", fontWeight: 600 }}>{fmtDay(r.expectedDate)} · Late {lateDays(r)}d</span> : fmtDay(r.expectedDate) || "–"}</td>
              <td className="r">{r.qty.toLocaleString("en-IN")}</td><td className="r">{rupee(r.total)}</td><td><StatusChip status={r.status} /></td>
              <RowMenu items={[{ label: "Open", href: `/app/purchase-orders/${r.id}` }, s.can("purchase", "create") && { label: "Duplicate", href: `/app/purchase-orders/new?copy=${r.id}` }, canEdit && (r.status === "draft" || r.status === "sent") && { label: "Edit", href: `/app/purchase-orders/${r.id}/edit` }, canDel && { label: "Archive", onClick: () => putAway(s.team.id, "po", r.id, () => load()) }, canDel && r.status !== "cancelled" && { label: "Cancel order", href: `/app/purchase-orders/${r.id}?cancel=1` }]} />
            </tr>))}
      </Tbl>
      </>}
      {!arc.on && pg.node}
      {bulk && <BulkDelete title={`Cancel ${pickedPo.length} purchase ${pickedPo.length === 1 ? "order" : "orders"}?`} noun="order" needReason hint="Orders with goods received or a purchase bill are left alone."
        items={pickedPo.map((o) => ({ id: o.id, name: o.number }))} check={async (id) => (await purchaseOrders.deleteCheck(s.team.id, id)).blockers}
        remove={async (id, reason) => { await purchaseOrders.cancel(s.team.id, id, reason); }} onClose={() => setBulk(false)} onDone={() => { setSel(new Set()); setItems(null); void load(); }} />}
    </>
  );
}
