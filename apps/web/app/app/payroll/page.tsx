"use client";
import { useState } from "react";
import type { PayrollRow } from "@dhagabook/shared";
import { Btn, Card, Empty, Kpi, PageHead, Tbl } from "../../components/ds";
import { hr } from "../../lib/ext-api";
import { useSession } from "../session";
import { Err, Modal, MonthPick, errMsg, exportRows, monthName, rs, thisMonth, useLoad } from "../_ext/ui";

const MON = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
const payBy = (m: string) => { const n = +m.slice(5, 7); return `05 ${MON[n % 12]}`; };

export default function Payroll() {
  const s = useSession();
  const [month, setMonth] = useState(thisMonth()), [err, setErr] = useState<string>(), [busy, setBusy] = useState(false), [slip, setSlip] = useState<PayrollRow>();
  const { data: p, error, reload } = useLoad(() => hr.payroll(s.team.id, month), [s.team.id, month]);
  const run = async () => { setBusy(true); setErr(undefined); try { await hr.runPayroll(s.team.id, month); await reload(); } catch (e) { setErr(errMsg(e)); } finally { setBusy(false); } };
  const n = p?.rows.length ?? 0, adv = p?.rows.filter((r) => r.advance > 0).length ?? 0;
  const slips = () => p && exportRows(`salary-slips-${month}.csv`, ["Name", "Month", "Basic", "Days paid", "Advance", "Net pay"], p.rows.map((r) => [r.name, month, r.basic, r.daysPaid, r.advance, r.netPay]));
  return (
    <>
      <PageHead title="Payroll" sub={`Salary for ${monthName(month)}`}>
        <MonthPick value={month} onChange={setMonth} />
        <Btn kind="secondary" icon="download" onClick={slips} disabled={n === 0}>Download salary slips</Btn>
        {s.can("hr", "create") && <Btn icon="check" busy={busy} onClick={() => void run()}>Run payroll</Btn>}
      </PageHead>
      <Err>{error ?? err}</Err>
      <div className="kpis">
        <Kpi tone="green" label="Total salary" value={rs(p?.total ?? 0)} note={`${n} people`} testId="pay-total" />
        <Kpi tone="orange" label="Advance to cut" value={rs(p?.advance ?? 0)} note={`${adv} person${adv === 1 ? "" : "s"}`} />
        <Kpi tone="blue" label="To pay" value={rs(p?.toPay ?? 0)} note={`by ${payBy(month)}`} testId="pay-topay" />
      </div>
      {n === 0 ? <Card><Empty>Payroll for this month is not run yet. Mark attendance, then press Run payroll.</Empty></Card> : (
        <Tbl min={640} head={[{ label: "Name" }, { label: "Basic", right: true }, { label: "Days paid", right: true }, { label: "Advance", right: true }, { label: "Net pay", right: true }, { label: "Slip" }]}>
          {p!.rows.map((r) => <tr key={r.id}><td className="b">{r.name}</td><td className="r">{rs(r.basic)}</td><td className="r">{r.daysPaid}</td><td className="r">{rs(r.advance)}</td><td className="r">{rs(r.netPay)}</td><td><button type="button" className="xt-act" onClick={() => setSlip(r)}>View</button></td></tr>)}
        </Tbl>
      )}
      {slip && (
        <Modal title={`Salary slip, ${monthName(month)}`} onClose={() => setSlip(undefined)} footer={<><Btn kind="secondary" onClick={() => setSlip(undefined)}>Close</Btn><Btn icon="print" onClick={() => window.print()}>Print</Btn></>}>
          <div className="stack" style={{ gap: 8 }}>
            <div className="xt-item"><span>Name</span><strong>{slip.name}</strong></div>
            <div className="xt-item"><span>Basic</span><strong>{rs(slip.basic)}</strong></div>
            <div className="xt-item"><span>Days paid</span><strong>{slip.daysPaid}</strong></div>
            <div className="xt-item"><span>Advance cut</span><strong>{rs(slip.advance)}</strong></div>
            <div className="xt-item"><span>Net pay</span><strong>{rs(slip.netPay)}</strong></div>
          </div>
        </Modal>
      )}
    </>
  );
}
