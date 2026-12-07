"use client";
import { useCallback, useEffect, useState } from "react";
import type { AccountInfo } from "@dhagabook/shared";
import { ApiError, parties } from "../../lib/api";
import { inr } from "../../lib/money";
import { Button, ErrorText, Field, Select } from "../../components/ui";
import { useSession } from "../session";

export default function Accounts() {
  const s = useSession();
  const [list, setList] = useState<AccountInfo[]>([]);
  const [f, setF] = useState({ name: "", kind: "cash", book: "gst", openingAmount: "0" });
  const [error, setError] = useState<string>();
  const load = useCallback(() => parties.accounts(s.team.id).then(setList), [s.team.id]);
  useEffect(() => { void load(); }, [load]);
  const edit = s.can("payments", "edit");
  async function add(e: React.FormEvent) {
    e.preventDefault(); setError(undefined);
    try { setList(await parties.createAccount(s.team.id, { name: f.name, kind: f.kind, book: f.book, openingAmount: Number(f.openingAmount) || 0 })); setF({ ...f, name: "", openingAmount: "0" }); }
    catch (x) { setError(x instanceof ApiError ? x.message : "Could not save."); }
  }
  return (
    <>
      <div className="page-h"><h1>Cash and bank</h1></div>
      <section className="card">
        <div className="tbl-wrap" tabIndex={0}><table className="tbl"><thead><tr><th>Name</th><th>Type</th><th>Book</th><th className="num">Opening balance</th><th /></tr></thead><tbody>
          {list.map((a) => <tr key={a.id} className={a.archived ? "arch" : undefined}><td>{a.name}</td><td>{a.kind}</td><td>{a.book.toUpperCase()}</td><td className="num">{inr(a.openingAmount)}</td><td>{edit && <Button variant="ghost" size="sm" onClick={async () => { try { setList(await parties.updateAccount(s.team.id, a.id, { archived: !a.archived })); } catch (x) { setError(x instanceof ApiError ? x.message : "Failed"); } }}>{a.archived ? "Unarchive" : "Archive"}</Button>}</td></tr>)}
        </tbody></table></div>
        {list.length === 0 && <p className="muted">No accounts yet.</p>}
      </section>
      {edit && (
        <form className="card" style={{ marginTop: 16 }} onSubmit={add}>
          <h2 style={{ marginTop: 0 }}>Add account</h2>
          <div className="grid c2">
            <Field label="Name" required maxLength={80} value={f.name} onChange={(e) => setF({ ...f, name: e.target.value })} />
            <Select label="Type" value={f.kind} onChange={(e) => setF({ ...f, kind: e.target.value })}><option value="cash">Cash</option><option value="bank">Bank</option></Select>
            <Select label="Book" value={f.book} onChange={(e) => setF({ ...f, book: e.target.value })}><option value="gst">GST</option>{s.team.ch && <option value="ch">CH</option>}</Select>
            <Field label="Opening balance" type="number" step="0.01" value={f.openingAmount} onChange={(e) => setF({ ...f, openingAmount: e.target.value })} />
          </div>
          <ErrorText>{error}</ErrorText>
          <Button type="submit">Add account</Button>
        </form>
      )}
    </>
  );
}
