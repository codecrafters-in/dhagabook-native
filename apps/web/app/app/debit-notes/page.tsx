"use client";
import { ArchiveRows, putAway, useArchive } from "../../components/archive-list";
import { usePager } from "../../components/pager";
import Link from "next/link";
import { useCallback, useEffect, useState } from "react";
import type { SalesDocItem } from "@dhagabook/shared";
import { ApiError } from "../../lib/api";
import { debitNotes } from "../../lib/api-purchase";
import { downloadCsv } from "../../lib/csv";
import { BuyTabs, Empty, ListToolbar, PageHead, exportItems, Tbl, SkelRows } from "../../components/ds";
import { useDebounced } from "../../components/use-debounced";
import { useSession } from "../session";
import { CancelDialog } from "../../components/cancel-dialog";
import { MultiFilter } from "../../components/sales-bits";
import { FilterMenu, PERIODS, RowMenu, fmtDay, periodRange, useVendors, type Period, rupee } from "../purchase-orders/bits";

export default function DebitNotes() {
  const s = useSession();
  const [q, setQ] = useState(""); const dq = useDebounced(q, 250);
  const [period, setPeriod] = useState<Period>("month");
  const [vendor, setVendor] = useState("all");
  const vendors = useVendors();
  const [items, setItems] = useState<SalesDocItem[] | null>(null);
  const [next, setNext] = useState<string | null>(null);
  const [error, setError] = useState<string>();
  const [sel, setSel] = useState<Set<string>>(new Set());
  const [cancel, setCancel] = useState<SalesDocItem | null>(null);
  const load = useCallback((cursor?: string) =>
    debitNotes.list(s.team.id, { archived: "0", q: dq.trim(), partyId: vendor === "all" ? undefined : vendor, ...periodRange(period), cursor }).then(
      (p) => { setItems((c) => (cursor && c ? [...c, ...p.items] : p.items)); setNext(p.nextCursor); setError(undefined); },
      (e) => setError(e instanceof ApiError ? e.message : "Could not load the purchase returns.")), [s.team.id, dq, period, vendor]);
  useEffect(() => { setItems(null); setSel(new Set()); void load(); }, [load]);

  const rows = items ?? [];
  const pg = usePager(rows, !!next, () => (next ? load(next) : undefined));
  const allOn = rows.length > 0 && rows.every((r) => sel.has(r.id));
  const exportCsv = () => {
    const pick = sel.size ? rows.filter((r) => sel.has(r.id)) : rows;
    downloadCsv("debit-notes.csv", [["Purchase return", "Date", "Supplier", "Against", "Reason", "Amount"], ...pick.map((r) => [r.number, r.date, r.partyName, r.against ?? "", r.note, r.total])]);
  };
  const arc = useArchive("debit_note", () => load());
  return (
    <>
      <BuyTabs current="dn" />
      <PageHead title="Purchase returns" sub="Purchase returns and claims on suppliers" primary={{ label: "New purchase return", href: "/app/debit-notes/new", hidden: !(s.can("sales", "create") && s.can("purchase", "create")) }} more={exportItems(rows.length ? exportCsv : undefined)} />
      <ListToolbar archive={arc} search={{ value: q, onChange: setQ, placeholder: "Search purchase return" }} active={0}
        filters={<>
          <FilterMenu label="Period" value={period} options={PERIODS} onChange={(v) => setPeriod(v as Period)} />
          <MultiFilter label="All suppliers" value={vendor} options={vendors.map((v) => ({ id: v.id, label: v.name }))} onChange={setVendor} />
        </>} />
      {error && <p className="err" role="alert">{error}</p>}
      {arc.on ? <ArchiveRows a={arc} q={q} /> : <>
      <Tbl cards compact={{ t: "Supplier", a: "Amount", s: "Purchase return", d: "Date", u: "Against" }} min={640} head={[{ label: <input type="checkbox" aria-label="Select all" checked={allOn} onChange={(e) => setSel(e.target.checked ? new Set(rows.map((r) => r.id)) : new Set())} />, w: 44 }, { label: "Purchase return" }, { label: "Date" }, { label: "Supplier" }, { label: "Against" }, { label: "Reason" }, { label: "Amount", right: true }, { label: "", w: 56 }]}>
        {items === null && !error ? <SkelRows cols={8} />
          : rows.length === 0 ? <tr><td colSpan={8}><Empty icon="receipt" add={{ label: "Make a purchase return", href: "/app/debit-notes/new", hidden: !!q || vendor !== "all" || !(s.can("sales", "create") && s.can("purchase", "create")) }}>{q || vendor !== "all" ? "Nothing matches these filters." : "No purchase returns here yet. Make one to return goods or claim from a supplier."}</Empty></td></tr>
          : pg.view.map((r) => (
            <tr key={r.id}>
              <td className="chkc"><input type="checkbox" aria-label="Select row" checked={sel.has(r.id)} onChange={(e) => setSel((c) => { const n = new Set(c); if (e.target.checked) n.add(r.id); else n.delete(r.id); return n; })} /></td>
              <td><Link className="num" href={`/app/debit-notes/${r.id}`}>{r.number}</Link>{r.status === "cancelled" && <> <span className="pill red">Cancelled</span></>}</td>
              <td>{fmtDay(r.date)}</td><td><Link href={`/app/parties/${r.partyId}`}>{r.partyName}</Link></td><td>{r.againstId ? <Link href={`/app/vendor-bills/${r.againstId}`}>{r.against}</Link> : r.against ?? ""}</td><td>{r.note}</td><td className="r">{rupee(r.total)}</td>
              <RowMenu items={[{ label: "Open", href: `/app/debit-notes/${r.id}` }, { label: "Print", href: `/app/debit-notes/${r.id}?print=1` }, s.can("purchase", "delete") && { label: "Archive", onClick: () => putAway(s.team.id, "debit_note", r.id, () => load()) }, r.status !== "cancelled" && s.can("purchase", "delete") && "-", r.status !== "cancelled" && s.can("purchase", "delete") && { label: "Cancel purchase return", danger: true, onClick: () => setCancel(r) }]} />
            </tr>))}
      </Tbl>
      </>}
      {cancel && <CancelDialog doc={cancel} label="purchase return" onClose={() => setCancel(null)} onDone={() => { setItems(null); void load(); }} />}
      {!arc.on && pg.node}
    </>
  );
}
