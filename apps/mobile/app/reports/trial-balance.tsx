import { useState } from "react";
import type { LedgerTotals } from "@dhagabook/shared";
import { useAccess } from "../../lib/access";
import { api } from "../../lib/client";
import { rupees } from "../../lib/format";
import { useLoad } from "../../lib/hooks";
import { Books, Sum } from "../../lib/report-ui";
import { trialBalance, type TbRow } from "../../lib/report-logic";
import { Async, Card, Label, Note, Screen } from "../../lib/ui";

const Side = ({ title, rows, total }: { title: string; rows: TbRow[]; total: number }) => <Card title={title}>{rows.map(([k, v]) => <Sum key={k} label={k} value={rupees(v)} />)}<Sum bold label="Total" value={rupees(total)} /></Card>;

/** The balance sheet and the trial balance, from what is already entered. */
export default function TrialBalance() {
  const [book, setBook] = useState("gst"), a = useAccess();
  const load = useLoad(() => api.get<LedgerTotals & { stock: number }>("/reports/trial-balance", { book }), [book]);
  return (
    <Screen title="Trial balance" back="/reports" refresh={load}>
      <Books value={book} onChange={setBook} both show={a.ch} />
      <Async load={load}>{(x) => {
        const b = trialBalance(x);
        return (
          <>
            <Label>Balance sheet, as on today</Label>
            <Side title="What you own" rows={b.assets} total={b.totalAssets} />
            <Side title="What you owe, and your own money" rows={[...b.owed, ["Owner's funds (what is left)", b.funds]]} total={b.totalAssets} />
            <Label>Trial balance</Label>
            <Side title="Debit" rows={b.debit} total={b.totalDebit} />
            <Side title="Credit" rows={[...b.credit, ["Owner's funds and earlier profit (balancing)", b.balancing]]} total={b.totalDebit} />
            <Note>Stock is valued at the cost price on each product. Owner's funds is what you own less what you owe.</Note>
          </>
        );
      }}</Async>
    </Screen>
  );
}
