import { useRef, useState } from "react";
import { Linking } from "react-native";
import * as Clipboard from "expo-clipboard";
import { bankLine, slipText, whatsappLink, type AccountBalance, type PayrollRow, type PayrollView } from "@dhagabook/shared";
import { useAccess } from "../../lib/access";
import { pdfFileName } from "../../lib/sales-pdf-util";
import { saveFile } from "../../lib/save-file";
import { api } from "../../lib/client";
import { friendlyError } from "../../lib/errors";
import { useLoad } from "../../lib/hooks";
import { rupees, shortDate, todayIso } from "../../lib/format";
import { ConfirmSheet } from "../../lib/sheets";
import { DateField, Select, SheetFrame } from "../../lib/ui-forms";
import { monthEnded, monthName, payable } from "../../lib/staff-logic";
import { Kpis, Line, MonthStepper } from "../../lib/staff-ui";
import { Async, Badge, Button, Empty, Note, Row, Screen, Txt, go } from "../../lib/ui";

/** Payroll: salary for a month, follows attendance and leave. Pay one or all, view slip, undo a payment. */
export default function Payroll() {
  const [picked, setMonth] = useState("");
  // The server picks the month to pay now. It stays on screen after paying, until another month is chosen.
  const shown = useRef("");
  const view = useLoad(async () => { const m = picked || shown.current, v = await api.get<PayrollView>("/payroll", m ? { month: m } : {}); shown.current = v.month; return v; }, [picked]);
  const month = picked || view.data?.month || todayIso().slice(0, 7);
  const [slip, setSlip] = useState<PayrollRow | null>(null);
  const [paying, setPaying] = useState<PayrollRow[] | null>(null);
  const [undo, setUndo] = useState<PayrollRow | null>(null);
  const ended = monthEnded(month, todayIso());
  const company = useAccess().teamName;
  const [sending, setSending] = useState(false), [msg, setMsg] = useState("");
  const openSlip = (r: PayrollRow) => { setMsg(""); setSlip(r); };
  /** The PDF opens the phone's share sheet: WhatsApp, mail, save. */
  const sharePdf = async (r: PayrollRow) => { setSending(true); setMsg(""); try { const f = await api.bytes(`/payroll/slip/${r.employeeId}?month=${month}`); await saveFile(pdfFileName(`salary-${month}-${r.name}`), new Uint8Array(f.data), "application/pdf"); } catch (x) { setMsg(friendlyError(x)); } finally { setSending(false); } };
  return (
    <Screen title="Payroll" refresh={view}>
      <MonthStepper month={month} onChange={setMonth} />
      <Async load={view}>{(p) => {
        const open = p.rows.filter((r) => !r.paidOn);
        const pay = payable(p.rows);
        return (
          <>
            {(p.due ?? []).filter((d) => d.month !== month).map((d) => (
              <Row key={d.month} first title={`${monthName(d.month)} is still to be paid`} sub={`${d.people} ${d.people === 1 ? "person" : "people"} · ${rupees(d.toPay)}`} right={<Badge label="Open" tone="warn" />} onPress={() => setMonth(d.month)} />
            ))}
            <Kpis items={[{ label: "Total salary", value: rupees(p.total), note: `${p.rows.length} people`, tone: "good" }, { label: "To pay", value: rupees(p.toPay), note: `${open.length} not paid yet`, tone: "warn" }]} />
            <Kpis items={[{ label: "Advance to cut", value: rupees(p.advance) }, { label: "Paid", value: `${p.rows.length - open.length} of ${p.rows.length}` }]} />
            {pay.length > 0 && !ended ? <Note>Salary can be paid once {monthName(month)} is over, so every day is counted. To give money earlier, record an advance on the employee.</Note> : null}
            {(p.noSalary?.length ?? 0) > 0 ? <Note bad>Not in this sheet because no salary is set: {p.noSalary!.map((x) => x.name).join(", ")}. Set their salary on the employee page.</Note> : null}
            {pay.length > 0 && ended ? <Button label={pay.length > 1 ? `Pay all ${pay.length}` : "Pay salary"} onPress={() => setPaying(pay)} /> : null}
            {p.rows.length === 0 ? <Empty title="Nobody to pay yet" hint="Add employees with a basic salary and mark attendance: this sheet fills itself." action={{ label: "Add employee", href: "/staff/new" }} /> : p.rows.map((r, i) => (
              <Row key={r.employeeId} first={i === 0} title={r.name} sub={`${r.daysPaid} of ${r.daysInMonth} days · basic ${rupees(r.basic)}${r.advance > 0 ? ` · advance ${rupees(r.advance)}` : ""}`}
                right={<><Txt size={14} weight="700">{rupees(r.netPay)}</Txt><Badge label={r.paidOn ? `Paid ${shortDate(r.paidOn)}` : r.netPay <= 0 ? "Nothing to pay" : "To pay"} tone={r.paidOn ? "good" : "warn"} /></>} onPress={() => openSlip(r)} />
            ))}
          </>
        );
      }}</Async>
      <SheetFrame visible={!!slip} title={`Salary slip, ${monthName(month)}`} onClose={() => setSlip(null)}>
        {slip ? (
          <>
            <Line label="Name" value={slip.name} /><Line label="Basic salary" value={rupees(slip.basic)} /><Line label="Days paid" value={`${slip.daysPaid} of ${slip.daysInMonth}`} />
            {slip.absentDays > 0 ? <Line label="Absent days (not paid)" value={String(slip.absentDays)} /> : null}
            <Line label="Earned" value={rupees(slip.earned)} /><Line label="Advance cut" value={rupees(slip.advance)} /><Line label="Net pay" value={rupees(slip.netPay)} />
            <Line label="Status" value={slip.paidOn ? `Paid on ${shortDate(slip.paidOn, true)}${slip.accountName ? ` from ${slip.accountName}` : ""}` : "Not paid yet"} />
            {bankLine(slip) ? <Line label="Bank" value={bankLine(slip, true)} /> : null}
            {!slip.paidOn && slip.netPay > 0 && ended ? <Button label={`Pay ${rupees(slip.netPay)}`} onPress={() => { setPaying([slip]); setSlip(null); }} /> : null}
            <Button kind={slip.paidOn ? "primary" : "ghost"} label="Send on WhatsApp" onPress={() => void Linking.openURL(whatsappLink(slip.phone, slipText(slip, month, company))).catch(() => setMsg("WhatsApp could not be opened."))} />
            {slip.phone ? null : <Note>No mobile number is saved for {slip.name}, so WhatsApp will ask whom to send to.</Note>}
            <Button kind="ghost" label="Share PDF" busy={sending} onPress={() => void sharePdf(slip)} />
            {msg ? <Note bad>{msg}</Note> : null}
            {slip.paidOn ? <Button kind="danger" label="Undo payment" onPress={() => { setUndo(slip); setSlip(null); }} /> : null}
            <Button kind="ghost" label="Open employee" onPress={() => { go(`/staff/${slip.employeeId}`); setSlip(null); }} />
          </>
        ) : null}
      </SheetFrame>
      <PaySheet month={month} who={paying} onClose={() => setPaying(null)} onDone={() => { setPaying(null); view.reload(); }} />
      <ConfirmSheet visible={!!undo} title="Undo this salary payment?" message={undo ? `This deletes the ${rupees(undo.netPay)} Salary expense for ${undo.name}, adds back any advance that was cut, and opens ${monthName(month)} again for them.` : ""} confirmLabel="Undo payment"
        onConfirm={async () => { if (undo) await api.post("/payroll/unpay", { month, employeeId: undo.employeeId }); view.reload(); }} onClose={() => setUndo(null)} />
    </Screen>
  );
}

function PaySheet({ month, who, onClose, onDone }: { month: string; who: PayrollRow[] | null; onClose: () => void; onDone: () => void }) {
  const accts = useLoad(() => (who ? api.get<AccountBalance[]>("/accounts/balances") : Promise.resolve([] as AccountBalance[])), [!!who]);
  const [accountId, setAccountId] = useState("");
  const [date, setDate] = useState(todayIso() < `${month}-01` ? `${month}-01` : todayIso());
  const [err, setErr] = useState("");
  const [busy, setBusy] = useState(false), [copied, setCopied] = useState("");
  const acc = accountId || accts.data?.[0]?.id || "";
  const total = (who ?? []).reduce((a, r) => a + r.netPay, 0);
  async function go2() {
    setBusy(true); setErr("");
    try { await api.post("/payroll/pay", { month, accountId: acc, date, employeeIds: (who ?? []).map((r) => r.employeeId) }); onDone(); } catch (x) { setErr(friendlyError(x)); } finally { setBusy(false); }
  }
  return (
    <SheetFrame visible={!!who} title={who?.length === 1 ? `Pay ${who[0]?.name}` : `Pay ${who?.length ?? 0} salaries`} onClose={onClose}>
      <Note>{rupees(total)} for {monthName(month)}. It is recorded as a Salary expense, any advance is taken off, and this month is locked for them (undo the payment to change it).</Note>
      {accts.data && accts.data.length === 0 ? <Note bad>Add a cash or bank account under Cash and bank first.</Note> : null}
      <Select label="Pay from" value={acc} onChange={setAccountId} options={(accts.data ?? []).map((a) => ({ value: a.id, label: a.name, sub: rupees(a.balance) }))} />
      <DateField label="Date paid" value={date} onChange={setDate} quick={[0]} />
      {who && accts.data?.find((a) => a.id === acc)?.kind === "bank" ? <>
        <Note>Send the money from your bank to these accounts; here it is only recorded. Tap a name to copy the account number.</Note>
        {who.map((r, i) => { const no = r.bankAccountNo || r.upiId || ""; return <Row key={r.employeeId} first={i === 0} title={r.name} sub={copied === r.employeeId ? "Copied" : bankLine(r) || "No bank details. Add them on the employee page."} right={rupees(r.netPay)} onPress={no ? () => { void Clipboard.setStringAsync(no); setCopied(r.employeeId); } : undefined} />; })}
      </> : null}
      {err ? <Note bad>{err}</Note> : null}
      <Button label={`Pay ${rupees(total)}`} onPress={() => void go2()} busy={busy} disabled={!acc} />
    </SheetFrame>
  );
}
