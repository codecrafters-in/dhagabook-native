"use client";
import { useEffect, useRef, useState } from "react";
import { bankLine, slipText, whatsappLink, type AccountBalance, type Company, type PayrollRow } from "@dhagabook/shared";
import { Btn, Card, Empty, Input, Kpi, PageHead, Sel, Tbl, ListSkel } from "../../components/ds";
import { hr } from "../../lib/ext-api";
import { payments, settings } from "../../lib/api";
import { useSession } from "../session";
import { ConfirmDelete, Err, Modal, MonthPick, dmy, errMsg, exportRows, monthName, rs, thisMonth, useLoad } from "../_ext/ui";
import { todayIso } from "../../lib/dates";
import { downloadBlob, sharePdf } from "../../lib/pdf";

/** What the bank needs to send the salaries. The tab keeps a spreadsheet from cutting a long account number or its first zeros. */
const bankList = (month: string, rows: PayrollRow[]) => exportRows(`salary-bank-${month}.csv`, ["Name", "Name on the account", "Bank", "Account number", "IFSC", "UPI ID", "Amount"], rows.map((r) => [r.name, r.bankAccountName || r.name, r.bankName ?? "", r.bankAccountNo ? `\t${r.bankAccountNo}` : "", r.bankIfsc ?? "", r.upiId ?? "", r.netPay]));

/** Choose the account the salary comes out of. Each paid salary becomes an expense there, so Cash and bank, Expenses and the Day book all show it. */
function PayDialog({ month, who, onClose, onDone }: { month: string; who: PayrollRow[]; onClose: () => void; onDone: () => void }) {
  const s = useSession();
  const [accs, setAccs] = useState<AccountBalance[] | null>(null), [acc, setAcc] = useState(""), [date, setDate] = useState(todayIso() < `${month}-01` ? `${month}-01` : todayIso());
  const [err, setErr] = useState<string>(), [busy, setBusy] = useState(false);
  useEffect(() => { void payments.balances(s.team.id).then((a) => { setAccs(a); setAcc((c) => c || a[0]?.id || ""); }, () => setAccs([])); }, [s.team.id]);
  const total = who.reduce((t, r) => t + r.netPay, 0);
  const go = async () => { setBusy(true); setErr(undefined); try { await hr.payPayroll(s.team.id, { month, accountId: acc, date, employeeIds: who.map((r) => r.employeeId) }); onDone(); } catch (e) { setErr(errMsg(e)); setBusy(false); } };
  return (
    <Modal title={who.length === 1 ? `Pay ${who[0]!.name}` : `Pay ${who.length} salaries`} onClose={onClose} footer={<><Btn kind="secondary" onClick={onClose}>Cancel</Btn><Btn busy={busy} disabled={!acc} onClick={() => void go()}>Pay {rs(total)}</Btn></>}>
      <p style={{ margin: 0 }}>{rs(total)} for {monthName(month)}. It is recorded as a Salary expense, any advance is taken off, and this month is locked for {who.length === 1 ? "them" : "these people"} (undo the payment to change it).</p>
      {accs && accs.length === 0 && <p className="err" role="alert">Add a cash or bank account under Cash and bank first.</p>}
      <div className="fgrid">
        <Sel label="Pay from" value={acc} onChange={(e) => setAcc(e.target.value)}>{(accs ?? []).map((a) => <option key={a.id} value={a.id}>{a.name} ({rs(a.balance)})</option>)}</Sel>
        <Input label="Date paid" type="date" value={date} min={`${month}-01`} onChange={(e) => setDate(e.target.value)} />
      </div>
      {accs?.find((a) => a.id === acc)?.kind === "bank" && (
        <div>
          <p className="sub" style={{ margin: "0 0 6px" }}>Send the money from your bank to these accounts. Dhagabook only records it.</p>
          {who.map((r) => <div key={r.employeeId} className="xt-item"><span><b>{r.name}</b><br />{bankLine(r) || <a href={`/app/employees/${r.employeeId}/edit`}>Add bank details</a>}</span><strong>{rs(r.netPay)}</strong></div>)}
          <Btn kind="secondary" icon="download" className="sm" onClick={() => bankList(month, who)}>Bank list (CSV)</Btn>
        </div>
      )}
      <Err>{err}</Err>
    </Modal>
  );
}

export default function Payroll() {
  const s = useSession();
  const [picked, setMonth] = useState<string>(), [err, setErr] = useState<string>();
  const [slip, setSlip] = useState<PayrollRow>(), [undoing, setUndoing] = useState<PayrollRow>(), [paying, setPaying] = useState<PayrollRow[] | null>(null), [co, setCo] = useState<Company>();
  // The server picks the month to pay now. It stays on screen after paying, until another month is chosen.
  const shown = useRef<string>(undefined);
  const { data: p, error, reload } = useLoad(async () => { const v = await hr.payroll(s.team.id, picked ?? shown.current); shown.current = v.month; return v; }, [s.team.id, picked]);
  const month = picked ?? p?.month ?? thisMonth(), others = (p?.due ?? []).filter((d) => d.month !== month);
  useEffect(() => { void settings.company(s.team.id).then(setCo, () => undefined); }, [s.team.id]);
  const canPay = s.can("hr", "edit"), company = co?.legalName || s.team.name;
  /** The PDF goes to the share sheet on a phone (WhatsApp, mail), and is downloaded on a computer. */
  const slipPdf = async (r: PayrollRow) => { setErr(undefined); const name = `salary-${month}-${r.name.replace(/[^\w]+/g, "-")}.pdf`; try { const b = await hr.slipPdf(s.team.id, month, r.employeeId); if (!(await sharePdf(b, name, `Salary slip, ${monthName(month)}`))) downloadBlob(b, name); } catch (e) { setErr(errMsg(e)); } };
  const undo = async (r: PayrollRow) => { setErr(undefined); try { await hr.unpayPayroll(s.team.id, month, r.employeeId); setSlip(undefined); await reload(); } catch (e) { setErr(errMsg(e)); } };
  const n = p?.rows.length ?? 0, adv = p?.rows.filter((r) => r.advance > 0).length ?? 0;
  /** The server only lets a month be paid once it is over (paying early would lock attendance for the rest of it). */
  const lastDay = new Date(Date.UTC(+month.slice(0, 4), +month.slice(5, 7), 0)).getUTCDate(), ended = todayIso() > `${month}-${String(lastDay).padStart(2, "0")}`;
  const open = (p?.rows ?? []).filter((r) => !r.paidOn), paidN = n - open.length;
  /** A row with nothing to pay (advance took all of it) is not part of "Pay all". */
  const payable = open.filter((r) => r.netPay > 0);
  const slips = () => p && exportRows(`salary-${month}.csv`, ["Name", "Month", "Basic", "Days paid", "Earned", "Advance", "Net pay", "Paid on"], p.rows.map((r) => [r.name, month, r.basic, r.daysPaid, r.earned, r.advance, r.netPay, r.paidOn ?? ""]));
  return (
    <>
      <PageHead title="Payroll" sub={`Salary for ${monthName(month)}`} primary={{ label: payable.length > 1 ? `Pay all ${payable.length}` : "Pay salary", icon: "check", onClick: () => { if (payable.length && ended) setPaying(payable); }, hidden: !canPay || payable.length === 0, disabled: !ended }}
        more={[{ label: "Download CSV", icon: "download", onClick: slips, keep: true, disabled: n === 0 }, { label: "Bank list (CSV)", icon: "download", onClick: () => p && bankList(month, p.rows.filter((r) => r.netPay > 0)), keep: true, disabled: n === 0 }]}><MonthPick value={month} onChange={setMonth} /></PageHead>
      {canPay && !ended && open.length > 0 && <p className="sub" role="note">The Pay buttons switch on when {monthName(month)} is over, so every day is counted. To give money earlier, record an advance on the employee.</p>}
      {others.length > 0 && <div className="warnbox" role="note">{others.map((d) => <span key={d.month}>Salary for {monthName(d.month)} is still to be paid: {d.people} {d.people === 1 ? "person" : "people"}, {rs(d.toPay)}. <button type="button" className="xt-act" onClick={() => setMonth(d.month)}>Open {monthName(d.month)}</button></span>)}</div>}
      {(p?.noSalary?.length ?? 0) > 0 && <p className="warnbox" role="note">Not in this sheet because no salary is set: {p!.noSalary!.map((x) => x.name).join(", ")}. <a href="/app/employees">Set their salary</a> to include them.</p>}
      <Err>{error ?? err}</Err>
      <p className="sub hide-sm" style={{ margin: "0 0 12px" }}>This sheet follows attendance and leave by itself. Once a salary is paid it is locked.</p>
      <div className="kpis">
        <Kpi tone="green" label="Total salary" value={rs(p?.total ?? 0)} note={`earned by ${n} people (basic ${rs(p?.basic ?? 0)})`} testId="pay-total" />
        <Kpi tone="orange" label="Advance to cut" value={rs(p?.advance ?? 0)} note={`${adv} person${adv === 1 ? "" : "s"}`} />
        <Kpi tone="blue" label="To pay" value={rs(p?.toPay ?? 0)} note={`${open.length} not paid yet`} testId="pay-topay" />
        <Kpi tone="purple" label="Paid" value={paidN} note={`of ${n}`} />
      </div>
      {!p && !error ? <ListSkel cols={[22,10,10,10,10,10,12,12]} /> : n === 0 ? <Card><Empty>Nobody to pay yet. Add employees with a basic salary and mark attendance: this sheet fills itself.</Empty></Card> : (
        <Tbl cards compact={{ t: "Name", a: "Net pay", s: "Slip", p: "Status", v: "Basic" }} min={780} head={[{ label: "Name" }, { label: "Basic", right: true }, { label: "Days paid", right: true }, { label: "Earned", right: true }, { label: "Advance", right: true }, { label: "Net pay", right: true }, { label: "Status" }, { label: "Slip" }]}>
          {p!.rows.map((r) => <tr key={r.employeeId}><td className="b">{r.name}{r.leftOn && <> <span className="pill grey">Left {dmy(r.leftOn)}</span></>}</td><td className="r"><span className="desk-only">{rs(r.basic)}</span><span className="sz-inline">Basic {rs(r.basic)} · {r.daysPaid} of {r.daysInMonth} days{r.advance > 0 ? ` · advance ${rs(r.advance)}` : ""}</span></td><td className="r">{r.daysPaid} of {r.daysInMonth}</td><td className="r">{rs(r.earned)}</td><td className="r">{rs(r.advance)}</td><td className="r b">{rs(r.netPay)}</td>
            <td>{r.paidOn ? <span className="pill green">Paid {dmy(r.paidOn)}</span> : r.netPay <= 0 ? <span className="pill grey">Nothing to pay</span> : canPay ? <button type="button" className="xt-act" disabled={!ended} title={ended ? undefined : `Can be paid after ${monthName(month)} ends`} onClick={() => setPaying([r])}>Pay {rs(r.netPay)}</button> : <span className="pill yellow">Not paid</span>}</td>
            <td><button type="button" className="xt-act" onClick={() => setSlip(r)}>View</button></td></tr>)}
        </Tbl>
      )}
      {paying && <PayDialog month={month} who={paying} onClose={() => setPaying(null)} onDone={() => { setPaying(null); void reload(); }} />}
      {slip && (
        <Modal title={`Salary slip, ${monthName(month)}`} onClose={() => setSlip(undefined)} footer={<>{canPay && slip.paidOn && <Btn kind="danger" onClick={() => setUndoing(slip)}>Undo payment</Btn>}<Btn kind="secondary" icon="print" onClick={() => window.print()}>Print</Btn><Btn kind="secondary" icon="download" onClick={() => void slipPdf(slip)}>PDF</Btn><Btn onClick={() => window.open(whatsappLink(slip.phone, slipText(slip, month, company)), "_blank", "noopener")}>Send on WhatsApp</Btn></>}>
          <div className="stack" style={{ gap: 8 }}>
            <div className="xt-item"><span>Company</span><strong>{company}</strong></div>
            <div className="xt-item"><span>Name</span><strong>{slip.name}</strong></div>
            <div className="xt-item"><span>Month</span><strong>{monthName(month)}</strong></div>
            {slip.leftOn && <div className="xt-item"><span>Last working day</span><strong>{dmy(slip.leftOn)}{slip.leftReason ? ` · ${slip.leftReason}` : ""}</strong></div>}
            <div className="xt-item"><span>Basic salary</span><strong>{rs(slip.basic)}</strong></div>
            <div className="xt-item"><span>Days paid</span><strong>{slip.daysPaid} of {slip.daysInMonth}</strong></div>
            {slip.absentDays > 0 && <div className="xt-item"><span>Absent days (not paid)</span><strong>{slip.absentDays}</strong></div>}
            <div className="xt-item"><span>Earned</span><strong>{rs(slip.earned)}</strong></div>
            <div className="xt-item"><span>Advance cut</span><strong>{rs(slip.advance)}</strong></div>
            <div className="xt-item"><span>Net pay</span><strong>{rs(slip.netPay)}</strong></div>
            <div className="xt-item"><span>Status</span><strong>{slip.paidOn ? `Paid on ${dmy(slip.paidOn)}${slip.accountName ? ` from ${slip.accountName}` : ""}` : "Not paid yet"}</strong></div>
            {bankLine(slip) && <div className="xt-item"><span>Bank</span><strong>{bankLine(slip, true)}</strong></div>}
            {!slip.phone && <p className="sub no-print" style={{ margin: 0 }}>No mobile number is saved for {slip.name}, so WhatsApp will ask whom to send to.</p>}
            <div className="xt-item" style={{ marginTop: 24 }}><span>Employee signature</span><strong>____________________</strong></div>
          </div>
        </Modal>
      )}
      {undoing && <ConfirmDelete title="Undo this salary payment?" text={`This deletes the ${rs(undoing.netPay)} Salary expense for ${undoing.name}, adds back any advance that was cut, and opens ${monthName(month)} again for them.`} onClose={() => setUndoing(undefined)} onConfirm={async () => { await undo(undoing); setUndoing(undefined); }} />}
    </>
  );
}
