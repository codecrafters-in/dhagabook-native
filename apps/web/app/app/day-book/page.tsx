"use client";
import Link from "next/link";
import { useEffect, useState } from "react";
import type { DayEntries } from "@dhagabook/shared";
import { ApiError, payments } from "../../lib/api";
import { Btn, Empty, PageHead, SearchBox, Tbl, SkelRows } from "../../components/ds";
import { Drop, RowMenu, downloadCsv, rs, today } from "../../components/acct-ui";
import { usePager } from "../../components/pager";
import { useRowOpen } from "../../components/row-open";
import { useSession } from "../session";

const TYPES = ["Sale", "Receipt", "Purchase", "Payment", "Expense", "Sales return", "Purchase return", "Transfer"];
const LINK: Record<string, string> = { Receipt: "/app/payments", Payment: "/app/payments", Sale: "/app/invoices", "Sales return": "/app/credit-notes", Purchase: "/app/vendor-bills", "Purchase return": "/app/debit-notes" };

export default function DayBook() {
  const s = useSession();
  const [day, setDay] = useState(today()), [type, setType] = useState(""), [q, setQ] = useState("");
  const [d, setD] = useState<DayEntries | null>(null), [error, setError] = useState<string>();
  useEffect(() => { setD(null); payments.dayEntries(s.team.id, day, day, "").then((r) => { setD(r); setError(undefined); }, (e) => setError(e instanceof ApiError ? e.message : "Could not load the day book.")); }, [s.team.id, day]);
  const t = q.trim().toLowerCase();
  const rows = (d?.rows ?? []).filter((r) => (!type || r.type === type) && (!t || `${r.ref} ${r.party}`.toLowerCase().includes(t)));
  const open = useRowOpen();
  const pg = usePager(rows, false, () => undefined);
  const tin = rows.reduce((a, r) => a + r.inAmt, 0), tout = rows.reduce((a, r) => a + r.outAmt, 0);
  return (
    <>
      <PageHead title="Day book" sub="All entries for the day, in time order"><Btn kind="secondary" icon="print" onClick={() => window.print()}>Print</Btn></PageHead>
      <div className="stk-bar">
        <div>
          <SearchBox value={q} onChange={setQ} placeholder="Search entries" />
          <label className="datebtn"><span className="sr">Date</span><input type="date" aria-label="Date" value={day} onChange={(e) => e.target.value && setDay(e.target.value)} /></label>
          <Drop label="All entry types" value={type} options={[{ id: "", label: "All entry types" }, ...TYPES.map((x) => ({ id: x, label: x }))]} onChange={setType} active={!!type} />
        </div>
        <Btn kind="secondary" icon="download" onClick={() => downloadCsv(`day-book-${day}.csv`, [["Time", "Entry", "Party", "Type", "In", "Out"], ...rows.map((r) => [r.time, r.ref, r.party, r.type, r.inAmt || "", r.outAmt || ""])])}>Export</Btn>
      </div>
      {error && <p className="err" role="alert">{error}</p>}
      <Tbl min={720} head={[{ label: "Time" }, { label: "Entry" }, { label: "Party" }, { label: "Type" }, { label: "In", right: true }, { label: "Out", right: true }, { label: "", w: 56 }]}
        foot={rows.length ? <tfoot><tr><td /><td className="b">Totals</td><td /><td /><td className="r">{rs(tin)}</td><td className="r">{rs(tout)}</td><td /></tr></tfoot> : undefined}>
        {!d ? <SkelRows cols={7} /> : rows.length === 0 ? <tr><td colSpan={7}><Empty>No entries for this day.</Empty></td></tr> : pg.view.map((r, i) => {
          const href = LINK[r.type] && r.docId ? `${LINK[r.type]}/${r.docId}` : null;
          return <tr key={i} {...open(href)}><td>{r.time}</td><td className="b">{href ? <Link href={href}>{r.ref}</Link> : r.ref}</td><td>{r.party}</td><td>{r.type}</td><td className="r">{r.inAmt ? rs(r.inAmt) : ""}</td><td className="r">{r.outAmt ? rs(r.outAmt) : ""}</td><td className="act">{href && <RowMenu items={[{ label: "Open", href }]} />}</td></tr>;
        })}
      </Tbl>
      {pg.node}
    </>
  );
}
