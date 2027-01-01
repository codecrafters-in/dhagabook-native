import { useState } from "react";
import { View } from "react-native";
import { router, useLocalSearchParams } from "expo-router";
import { accessForJob, bankLine, roleChoices, roleTitle, spotText, type AccountBalance, type DayLog, type EmployeeList, type EmployeeLog, type TeamRole } from "@dhagabook/shared";
import { useAccess } from "../../lib/access";
import { toArchive } from "../../lib/archive-words";
import { api } from "../../lib/client";
import { Files } from "../../lib/party-parts";
import { friendlyError } from "../../lib/errors";
import { useLoad } from "../../lib/hooks";
import { initials, rupees, shortDate, todayIso } from "../../lib/format";
import { ActionSheet, ConfirmSheet } from "../../lib/sheets";
import { DateField, Select, SheetFrame } from "../../lib/ui-forms";
import { hrs, MARK_NAME, monthName, WEEKDAYS } from "../../lib/staff-logic";
import { Kpis, Line, MonthStepper } from "../../lib/staff-ui";
import { SpotRows } from "../../lib/where";
import { Actions, Async, Button, Card, Field, IconButton, Note, Row, Screen, Txt, t } from "../../lib/ui";

type Advance = { id: string; date: string; amount: number; mode: string; note: string };

export default function EmployeeDetail() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const [month, setMonth] = useState(todayIso().slice(0, 7));
  const log = useLoad(() => api.get<EmployeeLog>(`/employees/${id}/attendance-log`, { month }), [id, month]);
  const emps = useLoad(() => api.get<EmployeeList>("/employees"), [id]);
  const adv = useLoad(() => api.get<Advance[]>(`/employees/${id}/advances`), [id]);
  const me = useAccess(), canEdit = me.can("hr", "edit");
  const [menu, setMenu] = useState(false);
  const [del, setDel] = useState(false);
  const [left, setLeft] = useState(false);
  const [login, setLogin] = useState(false);
  const [pin, setPin] = useState(false);
  const [giving, setGiving] = useState(false);
  const [undo, setUndo] = useState<Advance | null>(null), [spot, setSpot] = useState<DayLog | null>(null);
  const [msg, setMsg] = useState("");
  const prof = emps.data?.rows.find((r) => r.id === id);
  const has = prof?.access ?? null, mayReset = me.can("team", "create") && has !== "owner" && (me.role === "owner" || !has || has === "employee");
  const own = useLoad(() => api.get<TeamRole[]>("/roles").catch(() => [] as TeamRole[])).data ?? [], choices = roleChoices(own);
  const reloadAll = () => { log.reload(); emps.reload(); adv.reload(); };
  return (
    <Screen title={prof?.name ?? "Employee"} back="/staff" refresh={log} right={<IconButton glyph="more" label="More" onPress={() => setMenu(true)} />}>
      <Async load={log}>{(d) => (
        <>
          {prof ? (
            <Card title="Profile and salary">
              <View style={{ alignItems: "center", gap: 6 }}>
                <View style={{ width: 64, height: 64, borderRadius: 32, backgroundColor: t.primaryTint, alignItems: "center", justifyContent: "center" }}><Txt size={22} weight="700" tone={t.primary}>{initials(prof.name)}</Txt></View>
                <Txt tone={t.muted}>{prof.active ? "Working" : "Left"}</Txt>
              </View>
              <Line label="Role" value={prof.role} /><Line label="Place" value={prof.place} />{prof.workCenter ? <Line label="Works in" value={prof.workCenter} /> : null}<Line label="Phone" value={prof.phone} />
              <Line label="Joined" value={prof.joinedOn ? shortDate(prof.joinedOn, true) : ""} />
              <Line label="Basic salary (per month)" value={rupees(prof.basic)} /><Line label="Advance to be cut" value={rupees(prof.advance)} />
              <Line label="Bank account" value={bankLine(prof) || "Not added"} />{prof.bankAccountName ? <Line label="Name on the account" value={prof.bankAccountName} /> : null}{prof.bankAccountNo && prof.upiId ? <Line label="UPI ID" value={prof.upiId} /> : null}
              <Line label="Daily hours" value={`${prof.shiftHours} h, break ${prof.breakMin} min`} />
              <Line label="Weekly off" value={prof.weeklyOff == null ? "None" : (WEEKDAYS[prof.weeklyOff] ?? "")} />
              <Actions><Button kind="ghost" label="Edit details" onPress={() => router.push(`/staff/new?id=${id}`)} /><Button kind="ghost" label="Apply leave" onPress={() => router.push(`/staff/leave?add=${id}`)} /></Actions>
            </Card>
          ) : null}
          <MonthStepper month={month} onChange={setMonth} max={todayIso().slice(0, 7)} />
          <Kpis items={[{ label: "Days present", value: String(d.daysPresent), note: monthName(month), tone: "good" }, { label: "Hours worked", value: hrs(d.workedMin), note: "From punches" }]} />
          <Card title={`Attendance, ${monthName(month)}`}>
            {d.rows.length === 0 ? <Note>No attendance for this month yet.</Note> : d.rows.map((r, i) => (
              <Row key={r.date} first={i === 0} title={shortDate(r.date)} sub={r.inAt ? `In ${r.inAt} · Out ${r.outAt ?? "-"} · break ${hrs(r.breakMin)}${r.inSpot ? `\n${spotText(r.inSpot)}` : ""}` : undefined} onPress={r.inSpot || r.outSpot ? () => setSpot(r) : undefined} right={r.mark ? `${MARK_NAME[r.mark] ?? r.mark}${r.inAt ? ` · ${hrs(r.workedMin)}` : ""}` : ""} />
            ))}
          </Card>
          <Card title="Salary advances">
            <Note>Still to be cut from salary: {rupees(d.employee.advance)}. Payroll cuts it automatically.</Note>
            {(adv.data ?? []).map((a, i) => <Row key={a.id} first={i === 0} title={rupees(a.amount)} sub={`${shortDate(a.date, true)}${a.note ? ` · ${a.note}` : ""}`} right="Undo" onPress={() => setUndo(a)} />)}
            {adv.data && adv.data.length === 0 ? <Note>No advances given yet.</Note> : null}
            <Button kind="ghost" label="Give advance" onPress={() => setGiving(true)} />
          </Card>
          <Card title="App login and PIN">
            <Note>{d.employee.loginEmail ? `Signs in as ${d.employee.loginEmail}${has ? `, with ${roleTitle(has, prof?.accessName)} access. ${choices.find((c) => c.value === has)?.info ?? ""}` : "."}` : "No login yet. Without one, you mark their attendance yourself."}</Note>
            <Note>{d.employee.hasPin ? "A shop-link PIN is set." : "No shop-link PIN yet, so they cannot use the shop attendance link."}</Note>
            <Actions>{mayReset ? <Button kind="ghost" label={d.employee.loginEmail ? "Reset login" : "Give a login"} onPress={() => setLogin(true)} /> : null}<Button kind="ghost" label={d.employee.hasPin ? "Change PIN" : "Set PIN"} onPress={() => setPin(true)} /></Actions>
            {mayReset && d.employee.loginEmail ? <Button kind="ghost" label="Remove login" onPress={() => { setMsg(""); void api.del(`/employees/${id}/login`).then(reloadAll, (x) => setMsg(friendlyError(x))); }} /> : null}
          </Card>
          <Files kind="employee" id={id} canEdit={canEdit} title="Documents and notes" />
          {msg ? <Note bad>{msg}</Note> : null}
        </>
      )}</Async>
      <ActionSheet visible={menu} title={prof?.name} onClose={() => setMenu(false)} actions={[
        { label: "Edit details", onPress: () => router.push(`/staff/new?id=${id}`) },
        { label: prof?.active === false ? "Mark as working again" : "Mark as left", onPress: () => setLeft(true) },
        { label: "Delete employee", danger: true, onPress: () => setDel(true) },
      ]} />
      <ConfirmSheet visible={left} title={prof?.active === false ? "Mark as working?" : `Mark ${prof?.name ?? "this person"} as left?`} message={prof?.active === false ? undefined : "They stay in your records but no longer show in attendance and payroll."} confirmLabel={prof?.active === false ? "Mark as working" : "Mark as left"} danger={false}
        onConfirm={async () => { await api.patch(`/employees/${id}`, { active: prof?.active === false }); reloadAll(); }} onClose={() => setLeft(false)} />
      <ConfirmSheet visible={del} title={`Delete ${prof?.name ?? "this person"}?`} message={toArchive("Attendance and leave go with them. If salary was ever paid, use Mark as left instead.")} confirmLabel="Delete"
        onConfirm={async () => { await api.del(`/employees/${id}`); router.replace("/staff"); }} onClose={() => setDel(false)} />
      <ConfirmSheet visible={!!undo} title="Undo this advance?" message={undo ? `Undo the ${rupees(undo.amount)} advance? The money goes back into the account. ${toArchive()}` : ""} confirmLabel="Undo advance"
        onConfirm={async () => { if (undo) await api.del(`/advances/${undo.id}`); reloadAll(); }} onClose={() => setUndo(null)} />
      <SheetFrame visible={!!spot} title={spot ? shortDate(spot.date, true) : ""} onClose={() => setSpot(null)}>{spot ? <SpotRows {...spot} /> : null}</SheetFrame>
      <AdvanceSheet id={id} visible={giving} onClose={() => setGiving(false)} onDone={() => { setGiving(false); reloadAll(); }} />
      <LoginSheet key={`${own.length}${has}${prof?.role}${log.data?.employee.loginEmail}`} id={id} owner={me.role === "owner"} access={has && has !== "owner" ? has : accessForJob(prof?.role ?? "", own) || "employee"} choices={choices} current={log.data?.employee.loginEmail ?? ""} visible={login} onClose={() => setLogin(false)} onDone={() => { setLogin(false); reloadAll(); }} />
      <PinSheet id={id} visible={pin} onClose={() => setPin(false)} onDone={() => { setPin(false); reloadAll(); }} />
    </Screen>
  );
}

function AdvanceSheet({ id, visible, onClose, onDone }: { id: string; visible: boolean; onClose: () => void; onDone: () => void }) {
  const accts = useLoad(() => (visible ? api.get<AccountBalance[]>("/accounts/balances") : Promise.resolve([] as AccountBalance[])), [visible]);
  const [amount, setAmount] = useState("");
  const [accountId, setAccountId] = useState("");
  const [date, setDate] = useState(todayIso());
  const [note, setNote] = useState("");
  const [err, setErr] = useState("");
  const [busy, setBusy] = useState(false);
  const acc = accountId || accts.data?.[0]?.id || "";
  async function save() {
    if (!(Number(amount) > 0)) return setErr("Enter the amount.");
    setBusy(true); setErr("");
    try { await api.post(`/employees/${id}/advances`, { amount: Number(amount), accountId: acc, date, note }); setAmount(""); setNote(""); onDone(); } catch (x) { setErr(friendlyError(x)); } finally { setBusy(false); }
  }
  return (
    <SheetFrame visible={visible} title="Give advance" onClose={onClose}>
      <Field label="Amount" value={amount} onChangeText={setAmount} keyboardType="decimal-pad" autoFocus />
      <Select label="Paid from" value={acc} onChange={(v) => setAccountId(v)} options={(accts.data ?? []).map((a) => ({ value: a.id, label: a.name, sub: rupees(a.balance) }))} />
      <DateField label="Date" value={date} onChange={setDate} quick={[0]} />
      <Field label="Note" value={note} onChangeText={setNote} maxLength={150} autoCapitalize="sentences" />
      {err ? <Note bad>{err}</Note> : null}
      <Button label="Save advance" onPress={() => void save()} busy={busy} />
    </SheetFrame>
  );
}

function LoginSheet({ id, owner, access, choices, current, visible, onClose, onDone }: { id: string; owner: boolean; access: string; choices: ReturnType<typeof roleChoices>; current: string; visible: boolean; onClose: () => void; onDone: () => void }) {
  const [email, setEmail] = useState(current);
  const [role, setRole] = useState(access);
  const [pw, setPw] = useState("");
  const [err, setErr] = useState("");
  const [busy, setBusy] = useState(false);
  async function save() {
    setBusy(true); setErr("");
    try { await api.put(`/employees/${id}/login`, { email: email.trim(), password: pw, role }); setPw(""); onDone(); } catch (x) { setErr(friendlyError(x)); } finally { setBusy(false); }
  }
  return (
    <SheetFrame visible={visible} title={current ? "Reset login" : "Give a login"} onClose={onClose}>
      <Note>They sign in with this email and password. Share the password with them yourself.</Note>
      <Field label="Login email" value={email} onChangeText={setEmail} keyboardType="email-address" />
      <Field label="Password (10 or more characters)" value={pw} onChangeText={setPw} autoCorrect={false} />
      {!current || owner ? <><Select label="App access" value={role} onChange={(v) => { if (v) setRole(v); }} options={choices.map((c) => ({ value: c.value, label: c.label, sub: c.info }))} /><Note>{choices.find((c) => c.value === role)?.info ?? ""}</Note></> : null}
      {err ? <Note bad>{err}</Note> : null}
      <Button label="Save login" onPress={() => void save()} busy={busy} />
    </SheetFrame>
  );
}

function PinSheet({ id, visible, onClose, onDone }: { id: string; visible: boolean; onClose: () => void; onDone: () => void }) {
  const [pin, setPin] = useState("");
  const [err, setErr] = useState("");
  const [busy, setBusy] = useState(false);
  async function save() {
    setBusy(true); setErr("");
    try { await api.put(`/employees/${id}/pin`, { pin }); setPin(""); onDone(); } catch (x) { setErr(friendlyError(x)); } finally { setBusy(false); }
  }
  return (
    <SheetFrame visible={visible} title="Attendance PIN" onClose={onClose}>
      <Note>They pick their name on the shop attendance link and enter this PIN. Tell it to them yourself.</Note>
      <Field label="PIN (4 to 6 digits)" value={pin} onChangeText={(v) => setPin(v.replace(/\D/g, ""))} keyboardType="number-pad" maxLength={6} />
      {err ? <Note bad>{err}</Note> : null}
      <Button label="Save PIN" onPress={() => void save()} busy={busy} />
    </SheetFrame>
  );
}
