"use client";
import { useCallback, useEffect, useState } from "react";
import type { AccountBalance, ExpenseReport } from "@dhagabook/shared";
import { PAY_MODES } from "@dhagabook/shared";
import { ApiError, payments } from "../../lib/api";
import { Area, Btn, Fab, Empty, Ico, Input, Kpi, PageHead, SearchBox, Sel, Tbl, SkelRows } from "../../components/ds";
import { StkBar, Drop, Modal, ModalActions, PERIODS, RowMenu, dmy, downloadCsv, range, rs, today, type Period } from "../../components/acct-ui";
import { useDebounced } from "../../components/use-debounced";
import { useSession } from "../session";

const MODE_LABEL: Record<string, string> = { cash: "Cash", upi: "UPI", bank: "Bank transfer", cheque: "Cheque", card: "Card" };
const DEFAULT_TYPES = ["Rent", "Wages", "Transport", "Electricity", "Tea and snacks", "Repairs", "Other"];

function AddExpense({ types, onClose, onDone }: { types: string[]; onClose: () => void; onDone: () => void }) {
  const s = useSession();
  const [accounts, setAccounts] = useState<AccountBalance[]>([]);
  const [f, setF] = useState({ date: today(), category: "", paidTo: "", mode: "cash", amount: "", note: "", accountId: "" });
  const [error, setError] = useState<string>(), [busy, setBusy] = useState(false);
  useEffect(() => { payments.balances(s.team.id).then(setAccounts, () => undefined); }, [s.team.id]);
  /** Main-book accounts come first so an expense is never booked to the optional second book by default. */
  const pool = accounts.filter((a) => a.book === "gst" || s.team.ch).sort((a, b) => Number(a.book === "ch") - Number(b.book === "ch"));
  useEffect(() => { const want = f.mode === "cash" ? "cash" : "bank"; setF((x) => (pool.some((a) => a.id === x.accountId && a.kind === want) ? x : { ...x, accountId: (pool.find((a) => a.kind === want) ?? pool[0])?.id ?? "" })); }, [f.mode, accounts]);
  const up = (k: keyof typeof f, v: string) => setF((x) => ({ ...x, [k]: v }));
  async function save() {
    if (!(Number(f.amount) > 0)) return setError("Enter an amount");
    if (!f.category.trim()) return setError("Choose or type what the money was spent on");
    setBusy(true); setError(undefined);
    try { await payments.addExpense(s.team.id, { accountId: f.accountId, category: f.category.trim(), amount: Number(f.amount), date: f.date, note: f.note, mode: f.mode, paidTo: f.paidTo }); onDone(); }
    catch (e) { setError(e instanceof ApiError ? e.message : "Could not save."); setBusy(false); }
  }
  return (
    <Modal title="Add expense" onClose={onClose} footer={<ModalActions onCancel={onClose} save="Save expense" busy={busy} onSave={save} />}>
      {error && <p className="err" role="alert">{error}</p>}
      <div className="fgrid">
        <Input label="Date" type="date" value={f.date} onChange={(e) => up("date", e.target.value)} />
        <div className="fld"><label htmlFor="exp-type">Type</label><span className="box"><input id="exp-type" list="exp-types" value={f.category} placeholder="Pick or type, like Rent" maxLength={60} onChange={(e) => up("category", e.target.value)} /></span><datalist id="exp-types">{types.map((t) => <option key={t} value={t} />)}</datalist></div>
        <Input label="Paid to" value={f.paidTo} maxLength={80} onChange={(e) => up("paidTo", e.target.value)} placeholder="Shree Roadlines" />
        <Input label="Amount" type="number" min={0} step="0.01" value={f.amount} onChange={(e) => up("amount", e.target.value)} placeholder="₹0" />
        <Sel label="Mode" value={f.mode} onChange={(e) => up("mode", e.target.value)}>{PAY_MODES.map((m) => <option key={m} value={m}>{MODE_LABEL[m]}</option>)}</Sel>
        <Sel label="Paid from" value={f.accountId} onChange={(e) => up("accountId", e.target.value)}>{pool.map((a) => <option key={a.id} value={a.id}>{a.last4 ? `${a.name} •••• ${a.last4}` : a.name}{a.book === "ch" ? " (second book)" : ""}</option>)}</Sel>
      </div>
      <Area label="Note" value={f.note} maxLength={300} onChange={(e) => up("note", e.target.value)} placeholder="Freight Surat to Mumbai" />
    </Modal>
  );
}

export function ExpensesView({ openNew = false }: { openNew?: boolean }) {
  const s = useSession();
  const [q, setQ] = useState(""), [period, setPeriod] = useState<Period>("month"), [cat, setCat] = useState(""), [mode, setMode] = useState("");
  const dq = useDebounced(q, 300);
  const [data, setData] = useState<ExpenseReport | null>(null), [types, setTypes] = useState<string[]>(DEFAULT_TYPES), [error, setError] = useState<string>(), [drop, setDrop] = useState<{ id: string; text: string } | null>(null), [adding, setAdding] = useState(openNew), [sel, setSel] = useState<Set<string>>(new Set());
  const load = useCallback(() => {
    const r = range(period);
    payments.expenseReport(s.team.id, { from: period === "all" ? "" : r.from, to: period === "all" ? "" : r.to, category: cat, mode, q: dq }).then((d) => { setData(d); setSel(new Set()); setTypes([...new Set([...DEFAULT_TYPES, ...d.categories])]); setError(undefined); }, (e) => setError(e instanceof ApiError ? e.message : "Could not load expenses."));
  }, [s.team.id, period, cat, mode, dq]);
  useEffect(load, [load]);
  const rows = data?.items ?? [];
  const create = s.can("payments", "create"), del = s.can("payments", "delete");
  return (
    <>
      <PageHead title="Expenses" sub="Rent, wages, transport and other costs">{create && <Btn icon="plus" className="hide-sm" onClick={() => setAdding(true)}>Add expense</Btn>}</PageHead>
      {create && <Fab label="Add expense" onClick={() => setAdding(true)} />}
      <div className="kpis">
        <Kpi tone="green" label="This month" value={data ? rs(data.total) : "…"} note={data ? `${data.count} entr${data.count === 1 ? "y" : "ies"}` : ""} />
        <Kpi tone="orange" label="Biggest" value={data?.biggest ? data.biggest.category : "None"} note={data?.biggest ? rs(data.biggest.amount) : ""} />
      </div>
      <StkBar active={[period !== "month", !!cat, !!mode].filter(Boolean).length}>
        <div>
          <SearchBox value={q} onChange={setQ} placeholder="Search expenses" />
          <Drop label="Period" value={period} options={PERIODS} onChange={setPeriod} />
          <Drop label="All types" value={cat} options={[{ id: "", label: "All types" }, ...types.map((t) => ({ id: t, label: t }))]} onChange={setCat} active={!!cat} />
          <Drop label="All modes" value={mode} options={[{ id: "", label: "All modes" }, ...PAY_MODES.map((m) => ({ id: m as string, label: MODE_LABEL[m]! }))]} onChange={setMode} active={!!mode} />
        </div>
        <div><Btn kind="secondary" icon="download" onClick={() => downloadCsv("expenses.csv", [["Date", "Type", "Paid to", "Mode", "Paid from", "Note", "Amount"], ...rows.filter((r) => !sel.size || sel.has(r.id)).map((r) => [r.date, r.category, r.paidTo, MODE_LABEL[r.mode] ?? r.mode, r.accountName, r.note, r.amount])])}>Export</Btn><button type="button" className="tbtn icon" aria-label="Print" onClick={() => window.print()}><Ico n="print" size={20} /></button></div>
      </StkBar>
      {error && <p className="err" role="alert">{error}</p>}
      <Tbl cards compact={{ t: "Paid to", a: "Amount", s: "Type", d: "Date", p: "Mode" }} min={760} head={[{ label: <input type="checkbox" className="chk2" aria-label="Select all" checked={rows.length > 0 && sel.size === rows.length} onChange={(e) => setSel(e.target.checked ? new Set(rows.map((r) => r.id)) : new Set())} />, w: 44 }, { label: "Date" }, { label: "Type" }, { label: "Paid to" }, { label: "Mode" }, { label: "Paid from" }, { label: "Note" }, { label: "Amount", right: true }, { label: "", w: 56 }]}>
        {!data ? <SkelRows cols={9} /> : rows.length === 0 ? <tr><td colSpan={9}><Empty>No expenses here yet.</Empty></td></tr> : rows.map((r) => (
          <tr key={r.id}><td className="ck"><input type="checkbox" className="chk2" aria-label={`Select ${r.category} ${r.date}`} checked={sel.has(r.id)} onChange={(e) => setSel((o) => { const n = new Set(o); if (e.target.checked) n.add(r.id); else n.delete(r.id); return n; })} /></td>
            <td>{dmy(r.date)}</td><td className="b">{r.category}</td><td>{r.paidTo}</td><td>{MODE_LABEL[r.mode] ?? r.mode}</td><td>{r.accountName}</td><td>{r.note}</td><td className="r">{rs(r.amount)}</td>
            <td className="act">{del ? <RowMenu items={[{ label: "Delete expense", danger: true, onClick: () => setDrop({ id: r.id, text: `${r.category} expense of ${rs(r.amount)}` }) }]} /> : null}</td></tr>
        ))}
      </Tbl>
      {drop && <Modal title="Delete this expense?" onClose={() => setDrop(null)} footer={<><Btn kind="secondary" onClick={() => setDrop(null)}>Keep it</Btn><Btn kind="danger" onClick={() => { const d = drop; setDrop(null); void payments.deleteExpense(s.team.id, d.id).then(load, (e) => setError(e instanceof ApiError ? e.message : "Could not delete.")); }}>Delete</Btn></>}><p style={{ margin: 0 }}>{drop.text}. The money goes back to the account.</p></Modal>}
      {adding && <AddExpense types={types} onClose={() => setAdding(false)} onDone={() => { setAdding(false); load(); }} />}
    </>
  );
}
