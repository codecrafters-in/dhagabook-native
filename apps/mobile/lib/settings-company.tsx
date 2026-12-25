import { useState } from "react";
import { CompanySchema, GSTIN_MESSAGES, GST_STATES, gstinProblem, type Company } from "@dhagabook/shared";
import { api } from "./client";
import { friendlyError } from "./errors";
import { useLoad } from "./hooks";
import { Select, DateField } from "./ui-forms";
import { Intro, SaveBar, type Msg } from "./settings-ui";
import { Async, Card, Field, Note } from "./ui";

const MON = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
const STATES = [...new Set(Object.values(GST_STATES))].filter((n) => !n.includes("(old)") && n !== "Centre Jurisdiction").sort();

/** Company details: shown on every invoice and challan. Same fields and checks as the web page. */
export function CompanySection() {
  const load = useLoad(() => api.get<Company>("/company"));
  return <><Intro>Printed on every invoice and challan.</Intro><Async load={load}>{(c) => <CompanyForm start={c} />}</Async></>;
}

function CompanyForm({ start }: { start: Company }) {
  const [c, setC] = useState(start);
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<Msg>(null);
  const set = (p: Partial<Company>) => { setMsg(null); setC({ ...c, ...p }); };
  const text = (k: keyof Company, label: string, extra: object = {}) => <Field label={label} value={String(c[k] ?? "")} onChangeText={(x) => set({ [k]: x } as Partial<Company>)} autoCapitalize="words" {...extra} />;
  const gp = c.gstin.length === 15 ? gstinProblem(c.gstin) : null;
  function gst(x: string) {
    const g = x.toUpperCase();
    // A valid GSTIN carries the state and the PAN: fill them in so they cannot disagree.
    if (g.length === 15 && !gstinProblem(g)) set({ gstin: g, state: GST_STATES[g.slice(0, 2)] ?? c.state, pan: c.pan || g.slice(2, 12) });
    else set({ gstin: g });
  }
  async function save() {
    if (!c.legalName.trim()) return setMsg({ bad: true, text: "Enter the business name: it is printed on every invoice." });
    const ok = CompanySchema.safeParse(c);
    if (!ok.success) return setMsg({ bad: true, text: ok.error.issues[0]?.message ?? "Check the details." });
    setBusy(true); setMsg(null);
    try { setC(await api.put<Company>("/company", ok.data)); setMsg({ bad: false, text: "Saved." }); } catch (x) { setMsg({ bad: true, text: friendlyError(x) }); } finally { setBusy(false); }
  }
  return (
    <>
      <Card title="Business">
        {text("legalName", "Business name")}{text("tradeName", "Trade name")}
        <Field label="GSTIN" value={c.gstin} onChangeText={gst} maxLength={15} autoCapitalize="characters" />
        {gp ? <Note bad>{GSTIN_MESSAGES[gp]}</Note> : null}
        {text("pan", "PAN", { maxLength: 10, autoCapitalize: "characters" })}
        {text("phone", "Phone", { keyboardType: "phone-pad", autoCapitalize: "none" })}{text("email", "Email", { keyboardType: "email-address", autoCapitalize: "none" })}
        <Field label="Address" value={c.address} onChangeText={(x) => set({ address: x })} multiline style={{ minHeight: 88, paddingTop: 12, textAlignVertical: "top" }} autoCapitalize="sentences" />
        {text("city", "City")}
        <Select label="State" value={c.state} onChange={(state) => set({ state })} placeholder="Choose state" options={STATES.map((n) => ({ value: n, label: n }))} />
        {text("pincode", "Pincode", { maxLength: 6, keyboardType: "number-pad" })}
      </Card>
      <Card title="Bank for invoices">
        <Note>Printed on the invoice with a UPI QR. If a bank account under Cash and bank is marked as the invoice bank, that one prints instead.</Note>
        {text("bankName", "Bank")}{text("bankHolder", "Account holder")}{text("bankAccount", "Account number", { keyboardType: "number-pad" })}{text("bankIfsc", "IFSC", { maxLength: 11, autoCapitalize: "characters" })}{text("upiId", "UPI ID", { autoCapitalize: "none" })}
      </Card>
      <Card title="Financial year">
        <Select label="Year starts" value={String(c.fyStartMonth)} onChange={(v) => set({ fyStartMonth: Number(v) || 4 })} options={MON.map((m, i) => ({ value: String(i + 1), label: `1 ${m}` }))} />
        <DateField label="Books locked till" value={c.booksLockedTill} onChange={(booksLockedTill) => set({ booksLockedTill })} quick={[0]} optional />
      </Card>
      <SaveBar msg={msg} busy={busy} onSave={() => void save()} />
    </>
  );
}
