"use client";
import { ArchiveRows, putAway, useArchive } from "../../components/archive-list";
import { useSort } from "../../components/use-sort";
import { usePager } from "../../components/pager";
import Link from "next/link";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useRowOpen } from "../../components/row-open";
import { DEDUCTION_KINDS, PAY_MODES, r2, type AccountBalance, type OpenBill, type PartyListItem, type PaymentItem, type PaymentSummary } from "@dhagabook/shared";
import { ApiError, parties, payments } from "../../lib/api";
import { Chip, Empty, Input, Kpi, ListToolbar, PageHead, exportItems, Sel, Seg, TabsBar, Tbl, SkelRows } from "../../components/ds";
import { Drop, Modal, ModalActions, PERIODS, Pick, RowMenu, dmy, downloadCsv, range, rs, today, type Period } from "../../components/acct-ui";
import { useDebounced } from "../../components/use-debounced";
import { useSession } from "../session";

const MODE_LABEL: Record<string, string> = { cash: "Cash", upi: "UPI", bank: "Bank transfer", cheque: "Cheque", card: "Card" };
const MODES = PAY_MODES.map((m) => ({ id: m, label: MODE_LABEL[m]! }));
const modeKey = (tid: string, kind: string) => `db.paymode.${tid}.${kind}`;
const remembered = (tid: string, kind: string) => { try { const m = localStorage.getItem(modeKey(tid, kind)); return PAY_MODES.find((x) => x === m); } catch { return undefined; } };

function PaymentModal({ kind, presetParty, onClose, onDone, onRefresh }: { kind: "receipt" | "payment"; presetParty?: string; onClose: () => void; onDone: () => void; onRefresh?: () => void }) {
  const s = useSession();
  const [party, setParty] = useState<PartyListItem | null>(null), [book, setBook] = useState<"gst" | "ch">("gst");
  const [accounts, setAccounts] = useState<AccountBalance[]>([]), [accountId, setAccount] = useState("");
  const [amount, setAmount] = useState(""), [mode, setMode] = useState<string>(() => remembered(s.team.id, kind) ?? "cash"), [date, setDate] = useState(today()), [ref, setRef] = useState("");
  const [roundUp, setRoundUp] = useState(false), [ded, setDed] = useState(false), [deduction, setDeduction] = useState(""), [dkind, setDkind] = useState("kasar");
  const [bills, setBills] = useState<OpenBill[]>([]), [loadingBills, setLoadingBills] = useState(false), typed = useRef(false), modeSet = useRef(!!remembered(s.team.id, kind));
  const [error, setError] = useState<string>(), [busy, setBusy] = useState(false), [okAdvance, setOkAdvance] = useState(false);
  const key = useRef(crypto.randomUUID()), [again, setAgain] = useState(0), [saved, setSaved] = useState<string>();
  const receipt = kind === "receipt";
  useEffect(() => { if (presetParty) void parties.get(s.team.id, presetParty).then((d) => setParty({ id: d.id, name: d.name, kinds: d.kinds, phone: d.phone, city: d.city, gstin: d.gstin, archived: d.archived }), () => undefined); }, [presetParty, s.team.id]);
  useEffect(() => { void payments.balances(s.team.id).then(setAccounts, () => undefined); }, [s.team.id]);
  // With no remembered choice, default to the mode this team uses most (not always Bank transfer).
  useEffect(() => { if (modeSet.current) return; void payments.list(s.team.id, { kind }).then((p) => { if (modeSet.current) return; const n: Record<string, number> = {}; for (const r of p.items) if (r.status === "confirmed") n[r.mode] = (n[r.mode] ?? 0) + 1; const top = Object.entries(n).sort((a, b) => b[1] - a[1])[0]?.[0]; if (top) setMode(top); }, () => undefined); }, [s.team.id, kind]);
  const mine = accounts.filter((a) => a.book === book);
  useEffect(() => { const want = mode === "cash" ? "cash" : "bank"; setAccount((cur) => (mine.some((a) => a.id === cur && a.kind === want) ? cur : (mine.find((a) => a.kind === want) ?? mine[0])?.id ?? "")); }, [mode, book, accounts]);
  useEffect(() => {
    if (!party) { setBills([]); return; }
    setLoadingBills(true);
    void payments.openBills(s.team.id, party.id, book, kind).then((b) => { setBills(b); setLoadingBills(false); }, () => { setBills([]); setLoadingBills(false); });
  }, [party, book, kind, s.team.id, again]);
  const owes = r2(bills.reduce((a, b) => a + b.outstanding, 0));
  // The amount starts as what the party owes (the oldest bill is settled first); typing replaces it.
  useEffect(() => { if (party && !loadingBills && !typed.current) setAmount(owes > 0 ? String(owes) : ""); }, [party, loadingBills, owes]);
  // Round off: paise in the amount are rounded up to the next rupee; the few paise extra stay with the party as advance.
  const typedAmt = Number(amount) || 0, hasPaise = typedAmt > 0 && r2(typedAmt % 1) > 0, amt = roundUp && hasPaise ? Math.ceil(typedAmt) : typedAmt, roundExtra = r2(amt - typedAmt);
  const settle = r2(amt + (ded ? Number(deduction) || 0 : 0));
  const plan = useMemo(() => { let left = settle; const rows = bills.map((b) => { const a = Math.min(left, b.outstanding); left = r2(left - a); return { ...b, pay: r2(a) }; }); return { rows, advance: left > 0 ? left : 0 }; }, [bills, settle]);
  // A message about the last Save goes away as soon as the person changes what it was about.
  useEffect(() => { setError(undefined); }, [party, amount, date, deduction, okAdvance, accountId]);
  const acc = (a: AccountBalance) => (a.last4 ? `${a.name} •••• ${a.last4}` : a.name);
  async function save(more = false) {
    if (!party) return setError(`Choose ${receipt ? "a customer" : "a supplier"}`);
    if (settle <= 0) return setError("Enter an amount");
    if (plan.advance > 0 && owes > 0 && !okAdvance && !(roundExtra > 0 && plan.advance <= roundExtra)) return setError(`This is ${rs(plan.advance)} more than ${receipt ? "the customer owes" : "you owe"}. Tick the box to keep the extra as an advance, or lower the amount.`);
    setBusy(true); setError(undefined);
    try {
      try { localStorage.setItem(modeKey(s.team.id, kind), mode); } catch { /* private mode: nothing to remember */ }
      await payments.create(s.team.id, { kind, partyId: party.id, accountId, book, mode, reference: ref, amount: amt, deduction: ded ? Number(deduction) || 0 : 0, deductionKind: ded && Number(deduction) > 0 ? dkind : undefined, date, note: "" }, key.current);
      if (more) { setSaved(`${rs(amt)} saved for ${party.name}. Add the next one.`); key.current = crypto.randomUUID(); typed.current = false; setAmount(""); setRef(""); setDeduction(""); setDed(false); setRoundUp(false); setOkAdvance(false); setAgain((n) => n + 1); setBusy(false); onRefresh?.(); return; }
      onDone();
    } catch (x) { setError(x instanceof ApiError ? x.message : "Could not reach the server. Press Save again: it will not record the payment twice."); setBusy(false); }
  }
  return (
    <Modal title={receipt ? "Receive payment" : "Pay supplier"} onClose={onClose} wide footer={<ModalActions onCancel={onClose} save="Save payment" busy={busy} disabled={loadingBills} onSave={() => void save()} onSaveAgain={() => void save(true)} />}>
      {error && <p className="err" role="alert">{error}</p>}
      {saved && !error && <p className="ok" role="status">{saved}</p>}
      {s.team.ch && <Seg label="Book" items={[{ id: "gst", label: "GST" }, { id: "ch", label: "CH" }]} value={book} onChange={(b) => { setBook(b); setParty(null); }} />}
      <div className="fgrid">
        <Pick key={book} label="Party" value={party?.name ?? ""} placeholder={receipt ? "Search a customer" : "Search a supplier"} load={(q, sig) => parties.search(s.team.id, q.trim(), receipt ? "customer" : "vendor", sig)} text={(p) => <><span>{p.name}</span><span className="muted">{p.city}</span></>} onPick={setParty} hint={party ? (loadingBills ? "Loading bills…" : `${receipt ? "Owes" : "You owe"} ${rs(owes)}`) : undefined} />
        <Input label="Amount" type="number" min={0} step="0.01" value={amount} onChange={(e) => { typed.current = true; setAmount(e.target.value); }} placeholder="₹0" />
        <Sel label="Mode" value={mode} onChange={(e) => { modeSet.current = true; setMode(e.target.value); }} hint={MODES.map((m) => m.label).join(", ")}>{MODES.map((m) => <option key={m.id} value={m.id}>{m.label}</option>)}</Sel>
        <Input label="Date" type="date" value={date} onChange={(e) => setDate(e.target.value)} />
        <Input label="Reference" value={ref} maxLength={60} onChange={(e) => setRef(e.target.value)} placeholder={mode === "cheque" ? "Cheque number" : "UTR 4021XXXXXXXX"} />
        <Sel label={receipt ? "Deposit to" : "Pay from"} value={accountId} onChange={(e) => setAccount(e.target.value)}>{mine.map((a) => <option key={a.id} value={a.id}>{acc(a)}</option>)}</Sel>
      </div>
      {hasPaise && <label className="chk"><input type="checkbox" checked={roundUp} onChange={(e) => setRoundUp(e.target.checked)} />Round off: take {rs(Math.ceil(typedAmt))} instead of {rs(typedAmt)}{roundUp && roundExtra > 0 ? ` (${rs(roundExtra)} extra is kept as advance)` : ""}</label>}
      <label className="chk"><input type="checkbox" checked={ded} onChange={(e) => setDed(e.target.checked)} />Add a deduction (kasar, vatav or discount)</label>
      {ded && <div className="fgrid"><Input label="Deduction" type="number" min={0} step="0.01" value={deduction} onChange={(e) => setDeduction(e.target.value)} /><Sel label="Kind" value={dkind} onChange={(e) => setDkind(e.target.value)}>{DEDUCTION_KINDS.map((k) => <option key={k} value={k}>{k}</option>)}</Sel></div>}
      {party && (
        <>
          <b style={{ fontSize: 14 }}>Settle against</b>
          <Tbl min={420} head={[{ label: receipt ? "Bill" : "Bill" }, { label: "Due", right: true }, { label: "Settle", right: true }]}>
            {plan.rows.length === 0 && !plan.advance ? <tr><td colSpan={3}><Empty>No open bills. The amount will be kept as an advance.</Empty></td></tr> : null}
            {plan.rows.map((b) => <tr key={b.id}><td className="b">{b.ref}</td><td className="r">{rs(b.outstanding)}</td><td className="r">{b.pay ? rs(b.pay) : ""}</td></tr>)}
            {plan.advance > 0 && <tr><td className="b">Advance (kept for later)</td><td className="r" /><td className="r">{rs(plan.advance)}</td></tr>}
          </Tbl>
          <p className="sub" style={{ margin: 0 }}>The money settles the oldest bills first.</p>
          {plan.advance > 0 && owes > 0 && <label className="chk"><input type="checkbox" checked={okAdvance} onChange={(e) => setOkAdvance(e.target.checked)} />{rs(plan.advance)} is more than {receipt ? "the customer owes" : "you owe"} ({rs(owes)}). Keep the extra as an advance.</label>}
        </>
      )}
    </Modal>
  );
}

export function PaymentsView({ openNew, presetParty }: { openNew?: "receipt" | "payment"; presetParty?: string }) {
  const s = useSession();
  const [tab, setTab] = useState<"receipt" | "payment" | "cheques">("receipt");
  const [q, setQ] = useState(""), [period, setPeriod] = useState<Period>("month"), [mode, setMode] = useState(""), [partyId, setPartyId] = useState("");
  const dq = useDebounced(q, 300);
  const [rows, setRows] = useState<PaymentItem[] | null>(null), [next, setNext] = useState<string | null>(null), [sum, setSum] = useState<PaymentSummary | null>(null);
  const [error, setError] = useState<string>(), [sel, setSel] = useState<Set<string>>(new Set());
  const [modal, setModal] = useState<"receipt" | "payment" | null>(openNew ?? null);
  const ac = useRef<AbortController | null>(null);
  const load = useCallback(async (cursor?: string) => {
    ac.current?.abort();
    const c = (ac.current = new AbortController());
    const r = range(period);
    try {
      const p = await payments.list(s.team.id, { kind: tab === "cheques" ? "" : tab, cheques: tab === "cheques", archived: "0", mode, partyId, q: dq, from: period === "all" ? "" : r.from, to: period === "all" ? "" : r.to, cursor }, c.signal);
      setRows((cur) => (cursor && cur ? [...cur, ...p.items] : p.items)); setNext(p.nextCursor); setError(undefined);
    } catch (e) { if (!c.signal.aborted) setError(e instanceof ApiError ? e.message : "Could not load payments."); }
  }, [s.team.id, tab, mode, partyId, dq, period]);
  useEffect(() => { setSel(new Set()); void load(); return () => ac.current?.abort(); }, [load]);
  const loadSum = useCallback(() => { const m = range("month"); payments.summary(s.team.id, m.from, m.to).then(setSum, () => undefined); }, [s.team.id]);
  useEffect(loadSum, [loadSum]);
  const people = useMemo(() => [...new Map((rows ?? []).map((r) => [r.partyId, r.partyName])).entries()], [rows]);
  const open = useRowOpen();
  const pg = usePager(rows ?? [], !!next, () => (next ? load(next) : undefined));
  const create = s.can("payments", "create"), edit = s.can("payments", "edit");
  const first = tab === "receipt" ? "Receipt" : tab === "payment" ? "Payment" : "Voucher";
  const srt = useSort(pg.view, { number: (r) => r.number, date: (r) => r.date, party: (r) => r.partyName, mode: (r) => r.mode, against: (r) => r.against, status: (r) => r.chequeStatus ?? "", amount: (r) => r.amount });
  const head = [{ label: <input type="checkbox" className="chk2" aria-label="Select all" checked={!!rows?.length && sel.size === rows.length} onChange={(e) => (e.target.checked ? pg.selectAll((all) => setSel(new Set(all.map((r) => r.id)))) : setSel(new Set()))} />, w: 44 }, { label: first, sortKey: "number" }, { label: "Date", sortKey: "date" }, { label: "Party", sortKey: "party" }, { label: "Mode", sortKey: "mode" }, { label: "Against", sortKey: "against" }, ...(tab === "cheques" ? [{ label: "Status", sortKey: "status" }] : []), { label: "Amount", right: true, sortKey: "amount" }, { label: "", w: 56 }];
  const exportCsv = () => downloadCsv("payments.csv", [[first, "Date", "Party", "Mode", "Reference", "Against", "Amount", "Status"], ...(rows ?? []).filter((r) => !sel.size || sel.has(r.id)).map((r) => [r.number, r.date, r.partyName, MODE_LABEL[r.mode] ?? r.mode, r.reference, r.against, r.amount, r.status === "cancelled" ? "Cancelled" : "Confirmed"])]);
  const chequeTone = (st: string | null, status: string) => (status === "cancelled" ? "red" : st === "cleared" ? "green" : "yellow") as "red" | "green" | "yellow";
  const cols = head.length;
  const arc = useArchive(tab === "receipt" ? "receipt" : tab === "payment" ? "payout" : "receipt,payout", () => load());
  return (
    <>
      <PageHead title="Payments" sub="Money received from customers and paid to suppliers"
        primary={{ label: "Receive payment", onClick: () => setModal("receipt"), hidden: !create }}
        more={[{ label: "Pay supplier", icon: "cart", onClick: () => setModal("payment"), keep: true, hidden: !create }, ...exportItems(exportCsv)]} />
      <div className="kpis">
        <Kpi tone="green" label="Received this month" value={sum ? rs(sum.received) : "…"} note={sum ? `${sum.receivedCount} receipt${sum.receivedCount === 1 ? "" : "s"}` : ""} />
        <Kpi tone="blue" label="Paid this month" value={sum ? rs(sum.paid) : "…"} note={sum ? `${sum.paidCount} payment${sum.paidCount === 1 ? "" : "s"}` : ""} />
        <Kpi tone="yellow" label="Cheques pending" value={sum ? rs(sum.chequesPending) : "…"} note={sum ? `${sum.chequesPendingCount} cheque${sum.chequesPendingCount === 1 ? "" : "s"}` : ""} />
      </div>
      <TabsBar items={[{ id: "receipt", label: "Received" }, { id: "payment", label: "Paid" }, { id: "cheques", label: "Cheques" }]} value={tab} onChange={(v) => setTab(v as typeof tab)} />
      <ListToolbar archive={arc} search={{ value: q, onChange: setQ, placeholder: `Search ${first.toLowerCase()}s`, label: `Search ${first.toLowerCase()}` }} active={[period !== "month", !!mode, !!partyId].filter(Boolean).length} onClear={() => { setPeriod("month"); setMode(""); setPartyId(""); }}
        filters={<>
          <Drop label="Period" value={period} options={PERIODS} onChange={setPeriod} />
          <Drop label="All modes" value={mode} options={[{ id: "", label: "All modes" }, ...MODES]} onChange={setMode} active={!!mode} />
          <Drop label="All parties" value={partyId} options={[{ id: "", label: "All parties" }, ...people.map(([id, n]) => ({ id, label: n }))]} onChange={setPartyId} active={!!partyId} />
        </>} />
      {error && <p className="err" role="alert">{error}</p>}
      {arc.on ? <ArchiveRows a={arc} q={q} /> : <>
      <Tbl cards sort={srt.sort} onSort={srt.onSort} compact={{ t: "Party", a: "Amount", s: first, d: "Date", p: tab === "cheques" ? "Status" : "Mode" }} min={760} head={head}>
        {!rows ? <SkelRows cols={cols} /> : rows.length === 0 ? <tr><td colSpan={cols}><Empty icon="wallet" add={{ label: tab === "payment" ? "Pay a supplier" : "Receive money", onClick: () => setModal(tab === "payment" ? "payment" : "receipt"), hidden: tab === "cheques" || !!(q || mode || partyId) || !create }}>{q || mode || partyId ? "Nothing matches these filters." : tab === "cheques" ? "No cheques." : "No payments here yet."}</Empty></td></tr> : srt.rows.map((r) => (
          <tr key={r.id} style={r.status === "cancelled" ? { opacity: 0.6 } : undefined} {...open(`/app/payments/${r.id}`)}>
            <td className="ck"><input type="checkbox" className="chk2" aria-label={`Select ${r.number}`} checked={sel.has(r.id)} onChange={(e) => setSel((o) => { const n = new Set(o); if (e.target.checked) n.add(r.id); else n.delete(r.id); return n; })} /></td>
            <td className="b"><Link href={`/app/payments/${r.id}`}>{r.number}</Link>{r.status === "cancelled" && tab !== "cheques" && <> <Chip tone="red">Cancelled</Chip></>}{r.book === "ch" && <> <Chip tone="purple">CH</Chip></>}</td><td>{dmy(r.date)}</td><td><Link href={`/app/parties/${r.partyId}`}>{r.partyName}</Link></td><td>{MODE_LABEL[r.mode] ?? r.mode}</td><td>{r.againstDocs?.length ? <>{r.againstDocs.map((d, i) => <span key={d.id}>{i > 0 && ", "}<Link href={`/app/invoices/${d.id}`}>{d.ref}</Link></span>)}{r.against.endsWith("+ Advance") ? " + Advance" : ""}</> : r.against || "Advance"}</td>
            {tab === "cheques" && <td><Chip tone={chequeTone(r.chequeStatus, r.status)}>{r.status === "cancelled" ? "Bounced" : r.chequeStatus === "cleared" ? "Cleared" : "Pending"}</Chip></td>}
            <td className="r" style={r.status === "cancelled" ? { textDecoration: "line-through" } : undefined}>{rs(r.amount)}</td>
            <td className="act"><RowMenu items={[{ label: "View", href: `/app/payments/${r.id}` }, ...(r.status === "confirmed" && edit && r.chequeStatus === null ? [{ label: "Edit details", href: `/app/payments/${r.id}?edit=1` }] : []), { label: "Print", href: `/app/payments/${r.id}?print=1` }, { label: "Share on WhatsApp", href: `/app/payments/${r.id}?share=1` }, ...(s.can("payments", "delete") ? [{ label: "Archive", onClick: () => putAway(s.team.id, r.kind === "receipt" ? "receipt" : "payout", r.id, () => load()) }] : []), ...(r.status === "confirmed" && s.can("payments", "delete") ? [{ label: r.kind === "receipt" ? "Cancel receipt" : "Cancel payment", danger: true, href: `/app/payments/${r.id}?cancel=1` }] : []), ...(r.chequeStatus === "pending" && edit ? [{ label: "Mark cheque cleared", onClick: () => void payments.cheque(s.team.id, r.id, "cleared").then(() => { void load(); loadSum(); }, (e) => setError(e instanceof ApiError ? e.message : "Could not update.")) }, { label: "Mark cheque bounced", danger: true, onClick: () => void payments.cheque(s.team.id, r.id, "bounced").then(() => { void load(); loadSum(); }, (e) => setError(e instanceof ApiError ? e.message : "Could not update.")) }] : [])]} /></td>
          </tr>
        ))}
      </Tbl>
      {pg.node}
      </>}
      {modal && <PaymentModal kind={modal} presetParty={presetParty} onClose={() => setModal(null)} onDone={() => { setModal(null); void load(); loadSum(); }} onRefresh={() => { void load(); loadSum(); }} />}
    </>
  );
}
