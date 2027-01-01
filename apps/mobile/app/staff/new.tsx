import { useState } from "react";
import { router, useLocalSearchParams } from "expo-router";
import { accessForJob, distanceText, employeeLogin, roleChoices, roleTitle, type EmployeeList, type EmployeeRow, type TeamRole, type WorkCenterRow, type WorkPlace } from "@dhagabook/shared";
import { useAccess } from "../../lib/access";
import { api } from "../../lib/client";
import { friendlyError } from "../../lib/errors";
import { useLoad } from "../../lib/hooks";
import { Select, DateField } from "../../lib/ui-forms";
import { blankEmployee, employeeBody, formFromEmployee, WEEKDAYS, type EmployeeForm } from "../../lib/staff-logic";
import { Async, Button, Card, Field, Note, Screen } from "../../lib/ui";

/** Add an employee, or edit one (`?id=`). Same fields as the web form. */
export default function EmployeeFormScreen() {
  const { id } = useLocalSearchParams<{ id?: string }>();
  const list = useLoad(() => (id ? api.get<EmployeeList>("/employees") : Promise.resolve(null)), [id]);
  return (
    <Screen title={id ? "Edit employee" : "Add employee"} back={id ? `/staff/${id}` : "/staff"} bar={false}>
      {id ? <Async load={list}>{(l) => { const row = l?.rows.find((r) => r.id === id); return row ? <Form id={id} row={row} start={formFromEmployee(row)} /> : <Note bad>Employee not found.</Note>; }}</Async> : <Form start={blankEmployee} />}
    </Screen>
  );
}

function Form({ id, row, start }: { id?: string; row?: EmployeeRow; start: EmployeeForm }) {
  // App access follows the job title (Manager, Salesman…) until it is chosen by hand. It is always shown, so nobody gets rights unseen.
  const me = useAccess(), isOwner = me.role === "owner", canLogin = me.can("team", "create"), had = row?.access ?? null;
  const [access, setAccess] = useState<string>(had && had !== "owner" ? had : ""), [picked, setPicked] = useState(!!had), [email, setEmail] = useState(""), [pw, setPw] = useState("");
  const own = useLoad(() => api.get<TeamRole[]>("/roles").catch(() => [] as TeamRole[])).data ?? [], roles = roleChoices(own), titles = [...new Set([...roles.filter((c) => c.value !== "employee").map((c) => c.label), start.role])].filter(Boolean);
  const [f, setF] = useState(start);
  const [busy, setBusy] = useState(false);
  const sections = useLoad(() => api.get<WorkCenterRow[]>("/work-centers").catch(() => [] as WorkCenterRow[]));
  const choices = (sections.data ?? []).filter((c) => !c.archived || c.id === start.workCenterId);
  const places = useLoad(() => api.get<WorkPlace[]>("/work-places").catch(() => [] as WorkPlace[])).data ?? [];
  const [error, setError] = useState("");
  const set = (p: Partial<EmployeeForm>) => setF({ ...f, ...p });
  async function save() {
    const r = employeeBody(f, !id);
    if ("error" in r) return setError(r.error);
    const login = canLogin && !had ? employeeLogin(access, email, pw) : {};
    if ("error" in login) return setError(login.error);
    setBusy(true); setError("");
    try {
      if (id) { await api.patch(`/employees/${id}`, r.body);
        if (login.login) await api.put(`/employees/${id}/login`, login.login);
        else if (isOwner && had && had !== "owner" && access && access !== had && row?.userId) await api.patch(`/members/${row.userId}`, { role: access });
        router.replace(`/staff/${id}`); }
      else {
        const made = await api.post<{ id?: string }>("/employees", { ...r.body, login: login.login });
        if (f.pin && made?.id) await api.put(`/employees/${made.id}/pin`, { pin: f.pin });
        router.replace(made?.id ? `/staff/${made.id}` : "/staff");
      }
    } catch (x) { setError(friendlyError(x)); } finally { setBusy(false); }
  }
  return (
    <>
      <Card title="Person">
        <Field label="Name" value={f.name} onChangeText={(name) => set({ name })} autoCapitalize="words" maxLength={120} autoFocus={!id} />
        <Select label="Role" value={f.role} placeholder="Manager, Salesman, Tailor" allowEmpty emptyLabel="No role" onChange={(role) => { set({ role }); if (!picked && canLogin) setAccess(accessForJob(role, own)); }}
          options={[...titles, ...(f.role && !titles.includes(f.role) ? [f.role] : [])].map((x) => ({ value: x, label: x }))} onCreate={(x) => Promise.resolve(x.slice(0, 60))} />
        <Field label="Place" value={f.place} onChangeText={(place) => set({ place })} placeholder="Shop, Surat godown" autoCapitalize="words" maxLength={80} />
        {choices.length ? <><Select label="Works in (section)" value={f.workCenterId} onChange={(workCenterId) => set({ workCenterId })} allowEmpty emptyLabel="Not in a section" placeholder="Not in a section" options={choices.map((c) => ({ value: c.id, label: c.name }))} />
        <Note>When they log in they see only the work of this section.</Note></> : null}
        <Field label="Phone" value={f.phone} onChangeText={(phone) => set({ phone })} keyboardType="phone-pad" maxLength={20} />
        {!id ? <Field label="PIN for punching in (4 to 6 digits)" value={f.pin} onChangeText={(pin) => set({ pin: pin.replace(/\D/g, "") })} keyboardType="number-pad" maxLength={6} /> : null}
        <DateField label="Joined" value={f.joinedOn} onChange={(joinedOn) => set({ joinedOn })} quick={[0]} optional />
      </Card>
      {canLogin && had !== "owner" ? (
        <Card title="App access">
          {had && !isOwner ? <Note>{roleTitle(had, row?.accessName)}. Only the owner can change it.</Note> : <>
            <Select label="What they can open" value={access} onChange={(v) => { setPicked(true); setAccess(v); }} allowEmpty={!had} emptyLabel="No app access" placeholder="No app access" options={roles.map((c) => ({ value: c.value, label: c.label, sub: c.info }))} />
            <Note>{access ? `${roles.find((c) => c.value === access)?.info.replace(/\.$/, "") ?? ""}. They show under Users too.` : "They cannot sign in. You mark their attendance."}</Note>
          </>}
          {canLogin ? <Button kind="ghost" label="Make your own role" onPress={() => router.push("/settings?section=roles")} /> : null}
          {!had && access ? <>
            <Field label="Login email" value={email} onChangeText={setEmail} keyboardType="email-address" />
            <Field label="Password (10 or more characters)" value={pw} onChangeText={setPw} autoCorrect={false} />
            <Note>Share the password with them yourself.</Note>
          </> : null}
        </Card>
      ) : null}
      <Card title="Salary and shift">
        <Field label="Salary per month" value={f.basic} onChangeText={(basic) => set({ basic })} keyboardType="decimal-pad" />
        <Field label="Advance to cut" value={f.advance} onChangeText={(advance) => set({ advance })} keyboardType="decimal-pad" />
        <Select label="Weekly off (a paid day off every week)" value={f.weeklyOff} onChange={(weeklyOff) => set({ weeklyOff })} allowEmpty emptyLabel="None" placeholder="None" options={WEEKDAYS.map((d, i) => ({ value: String(i), label: d }))} />
        <Field label="Daily hours (shift length, for example 9)" value={f.shiftHours} onChangeText={(shiftHours) => set({ shiftHours })} keyboardType="decimal-pad" />
        <Field label="Fixed break (minutes, taken off automatically)" value={f.breakMin} onChangeText={(breakMin) => set({ breakMin })} keyboardType="number-pad" />
        <Select label="Punch in from" value={f.punchFrom} onChange={(punchFrom) => set({ punchFrom })} allowEmpty emptyLabel="Same as their role" placeholder="Same as their role" options={[{ value: "any", label: "Anywhere" }, ...places.map((p) => ({ value: p.id, label: p.name, sub: `Within ${distanceText(p.radiusM)}` }))]} />
        {places.length === 0 ? <Note>To make people punch in only at your shop, add it under Settings, Work locations.</Note> : null}
      </Card>
      <Card title="Bank account for salary" sub="Optional. It shows when you pay the salary from a bank, and on the salary slip.">
        <Field label="Bank name" value={f.bankName} onChangeText={(bankName) => set({ bankName })} autoCapitalize="words" maxLength={80} placeholder="State Bank of India" />
        <Field label="Account number" value={f.bankAccountNo} onChangeText={(bankAccountNo) => set({ bankAccountNo })} keyboardType="number-pad" maxLength={34} />
        <Field label="IFSC" value={f.bankIfsc} onChangeText={(v) => set({ bankIfsc: v.toUpperCase() })} autoCapitalize="characters" maxLength={11} placeholder="SBIN0001234" />
        <Field label="Name on the account (if different)" value={f.bankAccountName} onChangeText={(bankAccountName) => set({ bankAccountName })} autoCapitalize="words" maxLength={120} />
        <Field label="UPI ID" value={f.upiId} onChangeText={(upiId) => set({ upiId })} keyboardType="email-address" maxLength={80} placeholder="name@bank" />
      </Card>
      {error ? <Note bad>{error}</Note> : null}
      <Button label={id ? "Save changes" : "Save employee"} onPress={() => void save()} busy={busy} />
    </>
  );
}
