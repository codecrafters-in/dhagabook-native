"use client";
import { useCallback, useEffect, useState } from "react";
import type { AccountBalance, AccountInfo, BankEntry, PartyListItem, TransferItem } from "@dhagabook/shared";
import { ApiError, parties, payments } from "../../lib/api";
import { parseCsv } from "../../lib/csv";
import { Btn, Card, Empty, Input, Kpi, ListSkel, PageHead, Sel, TabsBar, Tbl } from "../../components/ds";
import { Modal, ModalActions, Pick, RowMenu, dmy, rs, today } from "../../components/acct-ui";
import { useSession } from "../session";

const TONES = ["green", "blue", "purple", "orange", "yellow"] as const;
const fail = (e: unknown, d = "Something went wrong.") => (e instanceof ApiError ? e.message : d);
const name = (a: AccountBalance) => (a.last4 ? `${a.name} •••• ${a.last4}` : a.name);

function AddAccount({ onClose, onDone }: { onClose: () => void; onDone: () => void }) {
  const s = useSession();
  const [f, setF] = useState({ name: "", kind: "bank", book: "gst", opening: "0", last4: "", note: "" });
  const [error, setError] = useState<string>(), [busy, setBusy] = useState(false);
  const up = (k: keyof typeof f, v: string) => setF((x) => ({ ...x, [k]: v }));
  async function save() {
    if (!f.name.trim()) return setError("Enter a name");
    setBusy(true); setError(undefined);
    try {
      const list = await parties.createAccount(s.team.id, { name: f.name.trim(), kind: f.kind, book: f.book, openingAmount: Number(f.opening) || 0 });
      const made = list.find((a) => a.name.toLowerCase() === f.name.trim().toLowerCase());
      if (made && (f.last4 || f.note)) await payments.setMeta(s.team.id, made.id, { last4: f.last4, note: f.note });
      onDone();
    } catch (e) { setError(fail(e, "Could not save.")); setBusy(false); }
  }
  return (
    <Modal title="Add account" onClose={onClose} footer={<ModalActions onCancel={onClose} save="Save account" busy={busy} onSave={save} />}>
      <div className="fgrid">
        <Input label="Name" value={f.name} maxLength={80} onChange={(e) => up("name", e.target.value)} placeholder="State Bank" />
        <Sel label="Type" value={f.kind} onChange={(e) => up("kind", e.target.value)}><option value="bank">Bank</option><option value="cash">Cash</option></Sel>
        {s.team.ch && <Sel label="Book" value={f.book} onChange={(e) => up("book", e.target.value)}><option value="gst">GST</option><option value="ch">CH</option></Sel>}
        <Input label="Opening balance" type="number" step="0.01" value={f.opening} onChange={(e) => up("opening", e.target.value)} />
        <Input label="Last 4 digits" value={f.last4} maxLength={4} inputMode="numeric" onChange={(e) => up("last4", e.target.value.replace(/\D/g, ""))} />
        <Input label="Note" value={f.note} maxLength={60} onChange={(e) => up("note", e.target.value)} placeholder="Shop counter" />
      </div>
      {error && <p className="err" role="alert">{error}</p>}
    </Modal>
  );
}

function Rename({ a, onClose, onDone }: { a: AccountBalance; onClose: () => void; onDone: () => void }) {
  const s = useSession();
  const [v, setV] = useState(a.name), [error, setError] = useState<string>(), [busy, setBusy] = useState(false);
  async function save() { if (!v.trim()) return setError("Enter a name"); setBusy(true); try { await parties.updateAccount(s.team.id, a.id, { name: v.trim() }); onDone(); } catch (e) { setError(fail(e, "Could not save.")); setBusy(false); } }
  return (
    <Modal title={`Rename ${a.name}`} onClose={onClose} footer={<ModalActions onCancel={onClose} save="Save" busy={busy} onSave={save} />}>
      <Input label="Name" value={v} maxLength={80} onChange={(e) => setV(e.target.value)} />
      {error && <p className="err" role="alert">{error}</p>}
    </Modal>
  );
}

function BankDetails({ a, onClose, onDone }: { a: AccountBalance; onClose: () => void; onDone: () => void }) {
  const s = useSession();
  const [f, setF] = useState({ bankName: "", accountNo: "", ifsc: "", upiId: "", isDefaultBank: false }), [error, setError] = useState<string>(), [busy, setBusy] = useState(false);
  useEffect(() => { void parties.accounts(s.team.id).then((l) => { const x = l.find((y: AccountInfo) => y.id === a.id); if (x) setF({ bankName: x.bankName, accountNo: x.accountNo, ifsc: x.ifsc, upiId: x.upiId, isDefaultBank: x.isDefaultBank }); }, () => undefined); }, [s.team.id, a.id]);
  async function save() { setBusy(true); setError(undefined); try { await parties.updateAccount(s.team.id, a.id, { ...f, ifsc: f.ifsc.toUpperCase() }); onDone(); } catch (e) { setError(fail(e, "Could not save.")); setBusy(false); } }
  return (
    <Modal title={`Bank details, ${a.name}`} onClose={onClose} footer={<ModalActions onCancel={onClose} save="Save" busy={busy} onSave={save} />}>
      <div className="fgrid">
        <Input label="Bank name" value={f.bankName} maxLength={80} onChange={(e) => setF({ ...f, bankName: e.target.value })} />
        <Input label="Account number" value={f.accountNo} maxLength={30} inputMode="numeric" onChange={(e) => setF({ ...f, accountNo: e.target.value.replace(/\D/g, "") })} />
        <Input label="IFSC" value={f.ifsc} maxLength={11} onChange={(e) => setF({ ...f, ifsc: e.target.value.toUpperCase() })} />
        <Input label="UPI id" value={f.upiId} maxLength={80} onChange={(e) => setF({ ...f, upiId: e.target.value })} />
      </div>
      {a.kind === "bank" && <label style={{ display: "flex", gap: 8, alignItems: "center" }}><input type="checkbox" checked={f.isDefaultBank} onChange={(e) => setF({ ...f, isDefaultBank: e.target.checked })} /> Print these details on invoices (default bank)</label>}
      {error && <p className="err" role="alert">{error}</p>}
    </Modal>
  );
}

function DeleteAccount({ a, onClose, onDone }: { a: AccountBalance; onClose: () => void; onDone: () => void }) {
  const s = useSession();
  const [error, setError] = useState<string>(), [busy, setBusy] = useState(false);
  async function go() { setBusy(true); try { await parties.removeAccount(s.team.id, a.id); onDone(); } catch (e) { setError(fail(e, "Could not delete.")); setBusy(false); } }
  return (
    <Modal title={`Delete ${a.name}?`} onClose={onClose} footer={<><Btn kind="secondary" onClick={onClose}>Keep it</Btn><Btn kind="danger" busy={busy} onClick={() => void go()}>Delete</Btn></>}>
      <p style={{ margin: 0 }}>An account with no entries is removed. If it has entries you can archive it instead (it stops showing in lists, the history stays).</p>
      {error && <p className="err" role="alert">{error}</p>}
    </Modal>
  );
}

function Transfer({ accounts, onClose, onDone, editing }: { accounts: AccountBalance[]; onClose: () => void; onDone: () => void; editing?: TransferItem }) {
  const s = useSession();
  const [from, setFrom] = useState(editing?.fromAccountId ?? accounts[0]?.id ?? ""), [to, setTo] = useState(editing?.toAccountId ?? accounts[1]?.id ?? ""), [amount, setAmount] = useState(editing ? String(editing.amount) : ""), [date, setDate] = useState(editing?.date ?? today()), [note, setNote] = useState(editing?.note ?? "");
  const [error, setError] = useState<string>(), [busy, setBusy] = useState(false);
  async function save() {
    if (from === to) return setError("Choose two different accounts");
    if (!(Number(amount) > 0)) return setError("Enter an amount");
    const a = accounts.find((x) => x.id === from), b = accounts.find((x) => x.id === to);
    if (a && Number(amount) > a.balance) {
      if (a.kind === "cash") return setError(`${a.name} has only ${rs(a.balance)}. A cash account cannot go below zero.`);
      if (!window.confirm(`${a.name} has ${rs(a.balance)}, so this would leave it at ${rs(a.balance - Number(amount))}. Transfer anyway?`)) return;
    }
    if (a && b && a.book !== b.book && !window.confirm(`This moves money between the GST book and the CH book (${a.name} to ${b.name}). Both books change. Continue?`)) return;
    setBusy(true); setError(undefined);
    try { const body = { fromAccountId: from, toAccountId: to, amount: Number(amount), date, note }; if (editing) await payments.editTransfer(s.team.id, editing.id, body); else await payments.transfer(s.team.id, body); onDone(); } catch (e) { setError(fail(e, "Could not save.")); setBusy(false); }
  }
  return (
    <Modal title={editing ? "Edit transfer" : "Transfer money"} onClose={onClose} footer={<ModalActions onCancel={onClose} save="Transfer" busy={busy} onSave={save} />}>
      <div className="fgrid">
        <Sel label="From" value={from} onChange={(e) => { setFrom(e.target.value); if (e.target.value === to) setTo(accounts.find((x) => x.id !== e.target.value)?.id ?? ""); }}>{accounts.map((a) => <option key={a.id} value={a.id}>{name(a)} ({rs(a.balance)})</option>)}</Sel>
        <Sel label="To" value={to} onChange={(e) => setTo(e.target.value)}>{accounts.filter((a) => a.id !== from).map((a) => <option key={a.id} value={a.id}>{name(a)}{a.book === "ch" ? " (CH)" : ""}</option>)}</Sel>
        <Input label="Amount" type="number" min={0} step="0.01" value={amount} onChange={(e) => setAmount(e.target.value)} />
        <Input label="Date" type="date" value={date} onChange={(e) => setDate(e.target.value)} />
      </div>
      <Input label="Note" value={note} maxLength={300} onChange={(e) => setNote(e.target.value)} />
      {error && <p className="err" role="alert">{error}</p>}
    </Modal>
  );
}

/** Statement lines as CSV: date, text, amount (negative for money out). Dates as YYYY-MM-DD or DD/MM/YYYY. */
function parseStatement(text: string) {
  const out: { date: string; text: string; amount: number }[] = [];
  for (const r of parseCsv(text)) {
    const [d = "", t = "", a = ""] = r.map((x) => x.trim());
    const m = d.match(/^(\d{1,2})[/-](\d{1,2})[/-](\d{4})$/);
    const date = m ? `${m[3]}-${m[2]!.padStart(2, "0")}-${m[1]!.padStart(2, "0")}` : d;
    const amount = Number(a.replace(/,/g, ""));
    if (/^\d{4}-\d{2}-\d{2}$/.test(date) && Number.isFinite(amount) && amount !== 0) out.push({ date, text: t, amount });
  }
  return out;
}

function Import({ accounts, onClose, onDone }: { accounts: AccountBalance[]; onClose: () => void; onDone: () => void }) {
  const s = useSession();
  const [acc, setAcc] = useState(accounts[0]?.id ?? ""), [text, setText] = useState(""), [error, setError] = useState<string>(), [busy, setBusy] = useState(false);
  const rows = parseStatement(text);
  async function save() {
    if (!rows.length) return setError("No lines found. Use: date, text, amount");
    setBusy(true);
    try { await payments.importBank(s.team.id, { accountId: acc, rows }); onDone(); } catch (e) { setError(fail(e, "Could not import.")); setBusy(false); }
  }
  return (
    <Modal title="Import statement" onClose={onClose} footer={<ModalActions onCancel={onClose} save={`Import ${rows.length} lines`} busy={busy} onSave={save} />}>
      <Sel label="Bank account" value={acc} onChange={(e) => setAcc(e.target.value)}>{accounts.map((a) => <option key={a.id} value={a.id}>{name(a)}</option>)}</Sel>
      <label className="fld">Statement file (CSV)<span className="box"><input type="file" accept=".csv,text/csv" aria-label="Statement file" onChange={async (e) => { const f = e.target.files?.[0]; if (f) setText(await f.text()); }} /></span></label>
      <label className="fld">Or paste lines<textarea className="area" aria-label="Statement lines" value={text} onChange={(e) => setText(e.target.value)} placeholder={"2026-12-07,UPI/Rajesh Garments,28640\n2026-12-04,DGVCL,-9860"} /><span className="hint">One line per entry: date, text, amount. Money out is negative.</span></label>
      {error && <p className="err" role="alert">{error}</p>}
    </Modal>
  );
}

const EXPENSE_CATS = ["Bank charges", "Rent", "Transport", "Electricity", "Salary", "Interest", "Commission", "Other"];

/** Money out from a statement line recorded as an expense: the category is chosen here, never guessed. */
function ExpenseMatch({ entry, onClose, onDone }: { entry: BankEntry; onClose: () => void; onDone: (r: BankEntry[]) => void }) {
  const s = useSession();
  const [cat, setCat] = useState("Bank charges"), [error, setError] = useState<string>(), [busy, setBusy] = useState(false);
  async function save() {
    const c = cat.trim();
    if (!c) return setError("Choose a category");
    setBusy(true);
    try { onDone(await payments.matchBank(s.team.id, entry.id, { to: "expense", category: c })); } catch (e) { setError(fail(e, "Could not save.")); setBusy(false); }
  }
  return (
    <Modal title="Record as an expense" onClose={onClose} footer={<ModalActions onCancel={onClose} save={`Record ${rs(Math.abs(entry.amount))} as expense`} busy={busy} onSave={save} />}>
      <p className="sub" style={{ margin: 0 }}>{entry.text}: {rs(entry.amount)} on {dmy(entry.date)}</p>
      <div className="fgrid">
        <Input label="Category" value={cat} maxLength={60} list="expense-cats" onChange={(e) => setCat(e.target.value)} hint="Pick one or type your own." />
        <datalist id="expense-cats">{EXPENSE_CATS.map((c) => <option key={c} value={c} />)}</datalist>
      </div>
      {error && <p className="err" role="alert">{error}</p>}
    </Modal>
  );
}

export default function CashBank() {
  const s = useSession();
  const [accs, setAccs] = useState<AccountBalance[] | null>(null), [entries, setEntries] = useState<BankEntry[]>([]), [error, setError] = useState<string>();
  const [modal, setModal] = useState<"add" | "transfer" | "import" | null>(null), [pick, setPick] = useState<BankEntry | null>(null);
  const [bankOf, setBankOf] = useState<AccountBalance | null>(null), [defaultId, setDefaultId] = useState<string>(), [rename, setRename] = useState<AccountBalance | null>(null), [drop, setDrop] = useState<AccountBalance | null>(null);
  const [trs, setTrs] = useState<TransferItem[]>([]), [editTr, setEditTr] = useState<TransferItem | null>(null);
  const [status, setStatus] = useState<"open" | "matched" | "ignored">("open"), [expOf, setExpOf] = useState<BankEntry | null>(null);
  const [showArchived, setShowArchived] = useState(false), [archived, setArchived] = useState<AccountInfo[]>([]);
  const load = useCallback(() => {
    payments.balances(s.team.id).then(setAccs, (e) => setError(fail(e, "Could not load accounts.")));
    parties.accounts(s.team.id).then((l) => setDefaultId(l.find((x) => x.isDefaultBank)?.id), () => undefined);
    parties.accounts(s.team.id, true).then((l) => setArchived(l.filter((x) => x.archived)), () => undefined);
    payments.bankEntries(s.team.id, undefined, status).then(setEntries, () => undefined);
    payments.transfersList(s.team.id).then(setTrs, () => undefined);
  }, [s.team.id, status]);
  useEffect(load, [load]);
  const create = s.can("payments", "create"), edit = s.can("payments", "edit");
  const banks = (accs ?? []).filter((a) => a.kind === "bank");
  const sorted = [...(accs ?? [])].sort((a, b) => (a.kind === b.kind ? 0 : a.kind === "cash" ? -1 : 1));
  const done = (r: BankEntry[]) => { setEntries(r); load(); };
  const bad = (x: unknown) => setError(fail(x, "Could not match."));
  const match = (e: BankEntry, v: string) => {
    if (v === "party") return setPick(e);
    if (v === "expense") return setExpOf(e);
    if (v === "ignore") { if (window.confirm(`Ignore "${e.text}"? It will not be matched. You can restore it from Ignored.`)) void payments.ignoreBank(s.team.id, e.id, true).then(done, bad); return; }
    const c = e.candidates.find((x) => x.id === v);
    if (c && !window.confirm(`Match "${e.text}" with ${c.ref}? You can undo the match from Matched.`)) return;
    if (c) void payments.matchBank(s.team.id, e.id, { to: "payment", id: c.id }).then(done, bad);
  };
  const undo = (e: BankEntry) => { if (window.confirm(`Undo the match for "${e.text}"? Any payment or expense this line created is cancelled or removed.`)) void payments.unmatchBank(s.team.id, e.id).then(done, bad); };
  return (
    <>
      <PageHead title="Cash and bank" sub="Balances and reconciliation">
        {edit && <Btn kind="secondary" icon="plus" onClick={() => setModal("add")}>Add account</Btn>}
        {create && <Btn icon="swap" disabled={(accs?.length ?? 0) < 2} onClick={() => setModal("transfer")}>Transfer money</Btn>}
      </PageHead>
      {error && <p className="err" role="alert">{error}</p>}
      <div className="kpis">
        {!accs ? [0, 1, 2].map((i) => <div key={i} className="skel" aria-busy="true" style={{ height: 92, borderRadius: 14 }} />) : sorted.length === 0 ? <Empty>No accounts yet. Add your cash and bank accounts.</Empty> : sorted.map((a, i) => (
          <Kpi key={a.id} tone={TONES[i % TONES.length]!} label={name(a)} value={rs(a.balance)} note={a.kind === "cash" ? (a.note && a.note.trim().toLowerCase() !== "cash in hand" && a.note.trim().toLowerCase() !== name(a).toLowerCase() ? a.note : "Cash") : a.lastMatchedAt ? `Last matched ${dmy(a.lastMatchedAt)}` : "Not matched yet"} />
        ))}
      </div>
      {!accs && <Card title="Accounts"><ListSkel cols={4} rows={4} compact bare /></Card>}
      {accs && accs.length > 0 && (edit || s.can("payments", "delete")) && (
        <Card title="Manage accounts" action={<Btn kind="secondary" onClick={() => setShowArchived((v) => !v)}>{showArchived ? "Hide archived" : "Show archived"}</Btn>}>
          <Tbl cards min={520} head={[{ label: "Account" }, { label: "Type" }, { label: "Balance", right: true }, { label: <span className="sr">Actions</span>, w: 56 }]}>
            {sorted.map((a) => (
              <tr key={a.id}><td className="b">{name(a)}{a.id === defaultId ? " (on invoices)" : ""}</td><td>{a.kind === "cash" ? "Cash" : "Bank"}</td><td className="r">{rs(a.balance)}</td>
                <td className="r"><RowMenu items={[...(edit ? [{ label: "Rename", onClick: () => setRename(a) }, { label: "Bank details", onClick: () => setBankOf(a) }, { label: "Archive", onClick: () => { if (window.confirm(`Archive ${a.name}? It holds ${rs(a.balance)}. It will stop showing in lists and dropdowns, and its history stays.`)) void parties.updateAccount(s.team.id, a.id, { archived: true }).then(load, (e) => setError(fail(e))); } }] : []), ...(s.can("payments", "delete") ? [{ label: "Delete", danger: true, onClick: () => setDrop(a) }] : [])]} /></td></tr>
            ))}
          </Tbl>
          {showArchived && (
            <div style={{ marginTop: 16 }}>
              <p className="sub" style={{ margin: "0 0 8px" }}>Archived accounts keep their history. Restore one to use it again.</p>
              <Tbl cards min={420} head={[{ label: "Account" }, { label: "Type" }, { label: <span className="sr">Actions</span>, w: 110 }]}>
                {archived.length === 0 ? <tr><td colSpan={3}><Empty>No archived accounts.</Empty></td></tr> : archived.map((a) => (
                  <tr key={a.id}><td className="b">{a.accountNo ? `${a.name} •••• ${a.accountNo.slice(-4)}` : a.name}</td><td>{a.kind === "cash" ? "Cash" : "Bank"}</td>
                    <td className="r">{edit && <Btn kind="secondary" onClick={() => void parties.updateAccount(s.team.id, a.id, { archived: false }).then(load, (e) => setError(fail(e)))}>Restore</Btn>}</td></tr>
                ))}
              </Tbl>
            </div>
          )}
        </Card>
      )}
      {trs.length > 0 && (
        <Card title="Recent transfers" sub="A wrong transfer can be changed or reversed here.">
          <Tbl cards min={560} head={[{ label: "Date" }, { label: "From" }, { label: "To" }, { label: "Amount", right: true }, { label: <span className="sr">Actions</span>, w: 56 }]}>
            {trs.map((t) => (
              <tr key={t.id}><td className="b">{dmy(t.date)}</td><td>{t.fromName}</td><td>{t.toName}</td><td className="r">{rs(t.amount)}</td>
                <td className="r"><RowMenu items={[...(edit ? [{ label: "Edit", onClick: () => setEditTr(t) }] : []), ...(s.can("payments", "delete") ? [{ label: "Reverse (delete)", danger: true, onClick: () => { if (window.confirm(`Reverse the ${rs(t.amount)} transfer from ${t.fromName} to ${t.toName}? Both balances go back as they were.`)) void payments.deleteTransfer(s.team.id, t.id).then(load, (e) => setError(fail(e, "Could not reverse."))); } }] : [])]} /></td></tr>
            ))}
          </Tbl>
        </Card>
      )}
      <Card title="Bank entries" sub={status === "open" ? "Match each line to a payment, a party or an expense, or ignore it." : undefined} action={create && banks.length > 0 ? <Btn kind="secondary" icon="upload" onClick={() => setModal("import")}>Import statement</Btn> : undefined}>
        <TabsBar items={[{ id: "open", label: "To match" }, { id: "matched", label: "Matched" }, { id: "ignored", label: "Ignored" }]} value={status} onChange={(v) => setStatus(v as typeof status)} />
        <Tbl cards min={640} head={[{ label: "Date" }, { label: "Bank text" }, { label: "Amount", right: true }, { label: status === "open" ? "Match with" : status === "matched" ? "Matched to" : "" }]}>
          {entries.length === 0 ? <tr><td colSpan={4}><Empty>{status === "open" ? "Nothing to match. Import a bank statement to start." : status === "matched" ? "No matched lines yet." : "No ignored lines."}</Empty></td></tr> : entries.map((e) => (
            <tr key={e.id}><td className="b">{dmy(e.date)}</td><td>{e.text}</td><td className="r">{rs(e.amount)}</td>
              <td>{status === "open" ? (create ? <select className="cnt-in" style={{ width: 190, textAlign: "start" }} aria-label={`Match ${e.text}`} value="" onChange={(ev) => match(e, ev.target.value)}>
                <option value="">Choose…</option>{e.candidates.map((c) => <option key={c.id} value={c.id}>{c.ref}</option>)}<option value="party">Pick a party</option>{e.amount < 0 && <option value="expense">Expense</option>}<option value="ignore">Ignore this line</option></select> : null)
                : status === "matched" ? <span>{e.matchRef || "Matched"}{create && <> <Btn kind="secondary" onClick={() => undo(e)}>Undo match</Btn></>}</span>
                : create && <Btn kind="secondary" onClick={() => void payments.ignoreBank(s.team.id, e.id, false).then(done, bad)}>Restore</Btn>}</td></tr>
          ))}
        </Tbl>
      </Card>
      {bankOf && <BankDetails a={bankOf} onClose={() => setBankOf(null)} onDone={() => { setBankOf(null); load(); }} />}
      {rename && <Rename a={rename} onClose={() => setRename(null)} onDone={() => { setRename(null); load(); }} />}
      {drop && <DeleteAccount a={drop} onClose={() => setDrop(null)} onDone={() => { setDrop(null); load(); }} />}
      {modal === "add" && <AddAccount onClose={() => setModal(null)} onDone={() => { setModal(null); load(); }} />}
      {editTr && accs && <Transfer accounts={accs} editing={editTr} onClose={() => setEditTr(null)} onDone={() => { setEditTr(null); load(); }} />}
      {modal === "transfer" && accs && <Transfer accounts={accs} onClose={() => setModal(null)} onDone={() => { setModal(null); load(); }} />}
      {modal === "import" && <Import accounts={banks} onClose={() => setModal(null)} onDone={() => { setModal(null); load(); }} />}
      {pick && <PartyMatch entry={pick} onClose={() => setPick(null)} onDone={(r) => { setPick(null); setEntries(r); load(); }} />}
      {expOf && <ExpenseMatch entry={expOf} onClose={() => setExpOf(null)} onDone={(r) => { setExpOf(null); setEntries(r); load(); }} />}
    </>
  );
}

function PartyMatch({ entry, onClose, onDone }: { entry: BankEntry; onClose: () => void; onDone: (r: BankEntry[]) => void }) {
  const s = useSession();
  const [p, setP] = useState<PartyListItem | null>(null), [error, setError] = useState<string>(), [busy, setBusy] = useState(false);
  async function save() { if (!p) return setError("Choose a party"); setBusy(true); try { onDone(await payments.matchBank(s.team.id, entry.id, { to: "party", partyId: p.id })); } catch (e) { setError(fail(e)); setBusy(false); } }
  return (
    <Modal title={entry.amount > 0 ? "Record a receipt" : "Record a payment"} onClose={onClose} footer={<ModalActions onCancel={onClose} save="Save" busy={busy} onSave={save} />}>
      <p className="sub" style={{ margin: 0 }}>{entry.text}: {rs(entry.amount)} on {dmy(entry.date)}</p>
      <Pick label="Party" value={p?.name ?? ""} load={(q, sig) => parties.search(s.team.id, q.trim(), undefined, sig)} text={(x) => x.name} onPick={setP} />
      {error && <p className="err" role="alert">{error}</p>}
    </Modal>
  );
}
