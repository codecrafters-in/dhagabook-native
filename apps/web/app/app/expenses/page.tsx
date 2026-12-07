"use client";
import Link from "next/link";
import { useCallback, useEffect, useState } from "react";
import type { AccountBalance, ExpenseItem } from "@dhagabook/shared";
import { ApiError, payments } from "../../lib/api";
import { inr } from "../../lib/money";
import { Button, ErrorText, Field, Notice, Select } from "../../components/ui";
import { useSession } from "../session";

export default function Expenses() {
  const s = useSession();
  const [accs, setAccs] = useState<AccountBalance[]>([]);
  const [list, setList] = useState<ExpenseItem[]>([]);
  const [e, setE] = useState({ accountId: "", category: "", amount: "", note: "" });
  const [t, setT] = useState({ fromAccountId: "", toAccountId: "", amount: "" });
  const [error, setError] = useState<string>(), [done, setDone] = useState<string>();
  const load = useCallback(() => { void payments.balances(s.team.id).then((a) => { setAccs(a); setE((x) => ({ ...x, accountId: x.accountId || a[0]?.id || "" })); setT((x) => ({ ...x, fromAccountId: x.fromAccountId || a[0]?.id || "", toAccountId: x.toAccountId || a[1]?.id || "" })); }); void payments.expenses(s.team.id).then(setList); }, [s.team.id]);
  useEffect(() => { load(); }, [load]);
  const fail = (x: unknown) => setError(x instanceof ApiError ? x.message : "Something went wrong.");
  const create = s.can("payments", "create");
  return (
    <>
      <div className="page-h"><div><p className="muted" style={{ margin: 0 }}><Link href="/app/payments">Payments</Link></p><h1>Cash, bank and expenses</h1></div></div>
      <ErrorText>{error}</ErrorText><Notice>{done}</Notice>
      <section className="card"><h2 style={{ marginTop: 0 }}>Balances</h2>
        <div className="tbl-wrap" tabIndex={0}><table className="tbl"><thead><tr><th>Account</th><th>Type</th><th>Book</th><th className="num">Balance</th></tr></thead><tbody>
          {accs.map((a) => <tr key={a.id}><td>{a.name}</td><td>{a.kind}</td><td>{a.book.toUpperCase()}</td><td className="num">{inr(a.balance)}</td></tr>)}
        </tbody></table></div>
      </section>
      {create && accs.length > 0 && (
        <div className="grid c2" style={{ marginTop: 16 }}>
          <form className="card" onSubmit={async (ev) => { ev.preventDefault(); setError(undefined); try { setList(await payments.addExpense(s.team.id, { accountId: e.accountId, category: e.category, amount: Number(e.amount), note: e.note })); setE({ ...e, category: "", amount: "", note: "" }); setDone("Expense saved."); load(); } catch (x) { fail(x); } }}>
            <h2 style={{ marginTop: 0 }}>Add expense</h2>
            <Select label="Paid from" value={e.accountId} onChange={(ev) => setE({ ...e, accountId: ev.target.value })}>{accs.map((a) => <option key={a.id} value={a.id}>{a.name} ({a.book.toUpperCase()})</option>)}</Select>
            <Field label="Category" required maxLength={60} value={e.category} onChange={(ev) => setE({ ...e, category: ev.target.value })} />
            <Field label="Amount" type="number" min={0} step="0.01" required value={e.amount} onChange={(ev) => setE({ ...e, amount: ev.target.value })} />
            <Button type="submit">Save expense</Button>
          </form>
          <form className="card" onSubmit={async (ev) => { ev.preventDefault(); setError(undefined); try { await payments.transfer(s.team.id, { fromAccountId: t.fromAccountId, toAccountId: t.toAccountId, amount: Number(t.amount) }); setT({ ...t, amount: "" }); setDone("Transfer saved."); load(); } catch (x) { fail(x); } }}>
            <h2 style={{ marginTop: 0 }}>Transfer</h2>
            <Select label="From" value={t.fromAccountId} onChange={(ev) => setT({ ...t, fromAccountId: ev.target.value })}>{accs.map((a) => <option key={a.id} value={a.id}>{a.name} ({a.book.toUpperCase()})</option>)}</Select>
            <Select label="To" value={t.toAccountId} onChange={(ev) => setT({ ...t, toAccountId: ev.target.value })}>{accs.map((a) => <option key={a.id} value={a.id}>{a.name} ({a.book.toUpperCase()})</option>)}</Select>
            <Field label="Amount" type="number" min={0} step="0.01" required value={t.amount} onChange={(ev) => setT({ ...t, amount: ev.target.value })} />
            <Button type="submit">Transfer</Button>
          </form>
        </div>
      )}
      {list.length > 0 && <section className="card" style={{ marginTop: 16 }}><h2 style={{ marginTop: 0 }}>Recent expenses</h2><div className="tbl-wrap" tabIndex={0}><table className="tbl"><thead><tr><th>Date</th><th>Category</th><th>Book</th><th className="num">Amount</th></tr></thead><tbody>{list.map((x) => <tr key={x.id}><td>{x.date}</td><td>{x.category}</td><td>{x.book.toUpperCase()}</td><td className="num">{inr(x.amount)}</td></tr>)}</tbody></table></div></section>}
    </>
  );
}
