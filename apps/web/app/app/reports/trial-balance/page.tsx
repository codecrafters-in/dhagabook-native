"use client";
import { useEffect, useState } from "react";
import type { LedgerTotals } from "@dhagabook/shared";
import { ApiError, reports } from "../../../lib/api";
import { Btn, Card, PageHead, Sel, SkelBlock } from "../../../components/ds";
import { rs } from "../../../components/sales-bits";
import { useSession } from "../../session";

type T = LedgerTotals & { stock: number };
type Row = [string, number];

/** Built from the figures the app already keeps. "Owner's funds" is the balancing figure: it is what is left after everything owed is taken from everything owned. */
function build(t: T) {
  const gstPay = Math.max(t.gst, 0), gstClaim = Math.max(-t.gst, 0);
  const assets: Row[] = [["Cash in hand", t.cash], ["Bank accounts", t.bank], ["Customers owe you", t.debtors], ["Stock at cost", t.stock], ...(gstClaim > 0 ? [["GST to claim back", gstClaim] as Row] : [])];
  const owed: Row[] = [["You owe vendors", t.creditors], ...(gstPay > 0 ? [["GST to pay", gstPay] as Row] : [])];
  const totalAssets = assets.reduce((a, r) => a + r[1], 0), totalOwed = owed.reduce((a, r) => a + r[1], 0);
  const funds = totalAssets - totalOwed;
  const debit: Row[] = [...assets, ["Purchases", t.purchases], ["Expenses", t.expenses]];
  const credit: Row[] = [...owed, ["Sales", t.sales]];
  const balancing = debit.reduce((a, r) => a + r[1], 0) - credit.reduce((a, r) => a + r[1], 0);
  return { assets, owed, totalAssets, totalOwed, funds, debit, credit, balancing };
}

export default function TrialBalancePage() {
  const s = useSession();
  const [book, setBook] = useState("gst"), [t, setT] = useState<T | null>(null), [error, setError] = useState<string>();
  useEffect(() => { setT(null); void reports.trialBalance(s.team.id, book).then((r) => { setT(r); setError(undefined); }, (e) => setError(e instanceof ApiError ? e.message : "Could not load.")); }, [s.team.id, book]);
  const b = t ? build(t) : null;
  const Side = ({ title, rows, total }: { title: string; rows: Row[]; total: number }) => (
    <Card title={title}><div className="sl-rows">{rows.map(([k, v]) => <div className="tr" key={k}><span>{k}</span><strong>{rs(v)}</strong></div>)}<div className="tr"><span><b>Total</b></span><strong>{rs(total)}</strong></div></div></Card>
  );
  return (
    <>
      <PageHead title="Trial balance and balance sheet" sub="Where the books stand today, from what is already entered" crumbs={[{ href: "/app/reports", label: "Reports" }, { label: "Trial balance" }]}>
        <Btn kind="secondary" icon="print" onClick={() => window.print()}>Print</Btn>
      </PageHead>
      {s.team.ch && <div className="pr-filters"><Sel aria-label="Book" value={book} onChange={(e) => setBook(e.target.value)}><option value="gst">GST</option><option value="ch">CH</option><option value="both">Both</option></Sel></div>}
      {error && <p className="err" role="alert">{error}</p>}
      {!b && !error && <SkelBlock lines={8} />}
      {b && t && (
        <>
          <h2 style={{ marginBottom: 4 }}>Balance sheet</h2>
          <div className="pr-split2">
            <Side title="What you own" rows={b.assets} total={b.totalAssets} />
            <Side title="What you owe, and your own money" rows={[...b.owed, ["Owner's funds (what is left)", b.funds]]} total={b.totalAssets} />
          </div>
          <h2 style={{ margin: "16px 0 4px" }}>Trial balance</h2>
          <div className="pr-split2">
            <Side title="Debit" rows={b.debit} total={b.debit.reduce((a, r) => a + r[1], 0)} />
            <Side title="Credit" rows={[...b.credit, ["Owner's funds and earlier profit (balancing)", b.balancing]]} total={b.debit.reduce((a, r) => a + r[1], 0)} />
          </div>
          <p className="hint">Stock is valued at the cost price on each product. Owner's funds is worked out as what you own less what you owe; the books do not keep a separate capital account.</p>
        </>
      )}
    </>
  );
}
