"use client";
import Link from "next/link";
import { useEffect, useState } from "react";
import type { DayEntries } from "@dhagabook/shared";
import { ApiError, payments } from "../../lib/api";
import { Empty, PageHead, ListToolbar, Tbl, SkelRows, exportItems } from "../../components/ds";
import { Drop, RowMenu, downloadCsv, rs, today } from "../../components/acct-ui";
import { usePager } from "../../components/pager";
import { useRowOpen } from "../../components/row-open";
import { RSheet } from "../../components/rsheet";
import { longDate } from "../parties/_c/fmt";
import { useSession } from "../session";

const TYPES = ["Receipt", "Payment", "Expense", "Transfer"];
const LINK: Record<string, string> = { Receipt: "/app/payments", Payment: "/app/payments" };

export default function DayBook() {
  const s = useSession();
  const [from, setFrom] = useState(today()), [to, setTo] = useState(today()), [type, setType] = useState(""), [acc, setAcc] = useState(""), [q, setQ] = useState("");
  const [d, setD] = useState<DayEntries | null>(null), [error, setError] = useState<string>();
  useEffect(() => { setD(null); payments.dayEntries(s.team.id, from, to, "").then((r) => { setD(r); setError(undefined); }, (e) => setError(e instanceof ApiError ? e.message : "Could not load the day book.")); }, [s.team.id, from, to]);
  const t = q.trim().toLowerCase();
  const rows = (d?.rows ?? []).filter((r) => (!type || r.type === type) && (!acc || r.accountId === acc) && (!t || `${r.ref} ${r.party}`.toLowerCase().includes(t)));
  const accounts = [...new Map((d?.rows ?? []).map((r) => [r.accountId, { id: r.accountId, label: r.account }])).values()];
  const open = useRowOpen();
  const pg = usePager(rows, false, () => undefined);
  const range = from !== to, nm = (r: DayEntries["rows"][number]) => `${range ? `${longDate(r.date)} ` : ""}${r.time}`;
  const real = acc ? rows : rows.filter((r) => r.type !== "Transfer"), tin = real.reduce((a, r) => a + r.inAmt, 0), tout = real.reduce((a, r) => a + r.outAmt, 0);
  return (
    <>
      <PageHead title="Day book" sub="Money received, paid and moved, in time order. Sales and purchase bills are in their own lists." more={exportItems(() => downloadCsv(`day-book-${from}${range ? `-to-${to}` : ""}.csv`, [["Date", "Time", "Entry", "Party", "Type", "Account", "In", "Out"], ...rows.map((r) => [r.date, r.time, r.ref, r.party, r.type, r.account, r.inAmt || "", r.outAmt || ""])]))} />
      <ListToolbar search={{ value: q, onChange: setQ, placeholder: "Search entries" }} active={0}
        filters={<>
          <label className="datebtn"><span className="sr">From date</span><input type="date" aria-label="From date" value={from} max={to} onChange={(e) => { if (e.target.value) { setFrom(e.target.value); if (e.target.value > to) setTo(e.target.value); } }} /></label>
          <label className="datebtn"><span className="sr">To date</span><input type="date" aria-label="To date" value={to} min={from} onChange={(e) => e.target.value && setTo(e.target.value < from ? from : e.target.value)} /></label>
          <Drop label="All entry types" value={type} options={[{ id: "", label: "All entry types" }, ...TYPES.map((x) => ({ id: x, label: x }))]} onChange={setType} active={!!type} />
          <Drop label="All accounts" value={acc} options={[{ id: "", label: "All accounts" }, ...accounts]} onChange={setAcc} active={!!acc} />
        </>} />
      {error && <p className="err" role="alert">{error}</p>}
      <div className="kpis db-kpis"><div className="kpi"><span>Money in</span><b>{rs(tin)}</b></div><div className="kpi"><span>Money out</span><b>{rs(tout)}</b></div><div className="kpi"><span>Net</span><b>{rs(tin - tout)}</b></div></div>
      {d && rows.length > 0 && <div className="db-cards rs-hide">{rows.map((r, i) => { const href = LINK[r.type] && r.docId ? `${LINK[r.type]}/${r.docId}` : null;
        return <div key={i} {...open(href)} className={href ? "mrow rowlink" : "mrow"}><div className="two"><b>{href ? <Link href={href}>{r.ref}</Link> : r.ref}</b><small>{r.party || r.account}{range ? ` · ${longDate(r.date)}` : ""}</small></div><div className="two" style={{ textAlign: "right" }}><b style={{ color: r.inAmt ? "var(--green, #15803d)" : "var(--red, #b91c1c)" }}>{r.inAmt ? `+ ${rs(r.inAmt)}` : `- ${rs(r.outAmt)}`}</b><small>{r.type}</small></div></div>; })}</div>}
      <div className="rs-hide db-table"><Tbl min={720} head={[{ label: range ? "Date and time" : "Time" }, { label: "Entry" }, { label: "Party" }, { label: "Type" }, { label: "Account" }, { label: "In", right: true }, { label: "Out", right: true }, { label: "", w: 56 }]}
        foot={rows.length ? <tfoot><tr><td /><td className="b">{`Total of all ${real.length} ${real.length === 1 ? "entry" : "entries"}`}</td><td /><td /><td /><td className="r">{rs(tin)}</td><td className="r">{rs(tout)}</td><td /></tr></tfoot> : undefined}>
        {!d ? <SkelRows cols={8} /> : rows.length === 0 ? <tr><td colSpan={8}><Empty>{range ? "No entries in this period." : "No entries for this day."}</Empty></td></tr> : pg.view.map((r, i) => {
          const href = LINK[r.type] && r.docId ? `${LINK[r.type]}/${r.docId}` : null;
          return <tr key={i} {...open(href)}><td>{nm(r)}</td><td className="b">{href ? <Link href={href}>{r.ref}</Link> : r.ref}</td><td>{r.party}</td><td>{r.type}</td><td>{r.account}</td><td className="r">{r.inAmt ? rs(r.inAmt) : ""}</td><td className="r">{r.outAmt ? rs(r.outAmt) : ""}</td><td className="act">{href && <RowMenu items={[{ label: "Open", href }]} />}</td></tr>;
        })}
      </Tbl>
      {pg.node}</div>
      {rows.length > 0 && <RSheet company={s.team.name} title="Day book" period={`${range ? `${longDate(from)} to ${longDate(to)}` : longDate(from)}${type ? ` · ${type}` : ""}${acc ? ` · ${accounts.find((a) => a.id === acc)?.label ?? ""}` : ""}${q.trim() ? ` · Search: ${q.trim()}` : ""} · ${rows.length} ${rows.length === 1 ? "entry" : "entries"}`} head={[{ label: range ? "Date and time" : "Time" }, { label: "Entry" }, { label: "Party" }, { label: "Type" }, { label: "Account" }, { label: "In", right: true }, { label: "Out", right: true }]}
        rows={rows.map((r) => [nm(r), r.ref, r.party, r.type, r.account, r.inAmt ? rs(r.inAmt) : "", r.outAmt ? rs(r.outAmt) : ""])} foot={[`Total of all ${real.length} ${real.length === 1 ? "entry" : "entries"}`, "", "", "", "", rs(tin), rs(tout)]} />}
    </>
  );
}
