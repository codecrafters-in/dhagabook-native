"use client";
import { useState } from "react";
import { GSTIN_MESSAGES, GST_STATES, gstinProblem } from "@dhagabook/shared";
import { teams } from "../lib/api";
import { AuthLayout, Button, ErrorText, Field } from "./ui";
import { useSubmit } from "./use-form";

/** One short step after signup: the business name, GSTIN, state, city and phone. The state follows the GSTIN (its first two digits are the state code). */
export function Setup({ onDone }: { onDone: () => Promise<void> }) {
  const [f, setF] = useState({ name: "", gstin: "", state: "", city: "", phone: "" }), [bad, setBad] = useState<string>();
  const states = Object.entries(GST_STATES).filter(([c]) => c !== "97" && c !== "99");
  const onGstin = (raw: string) => {
    const gstin = raw.toUpperCase().replace(/[^0-9A-Z]/g, "").slice(0, 15), st = GST_STATES[gstin.slice(0, 2)];
    setBad(undefined); setF((p) => ({ ...p, gstin, state: gstin.length >= 2 && st ? st : p.state }));
  };
  const { busy, error, submit } = useSubmit(async () => {
    if (f.gstin) { const p = gstinProblem(f.gstin); if (p) { setBad(GSTIN_MESSAGES[p]); return; } }
    await teams.create({ name: f.name.trim(), gstin: f.gstin, state: f.state, city: f.city.trim(), phone: f.phone.trim() });
    await onDone();
  });
  return (
    <AuthLayout title="Set up your business" subtitle="This prints on your invoices. You can change it later in Settings.">
      <form onSubmit={submit}>
        <Field label="Business name" placeholder="e.g. Asha Textiles" required minLength={2} autoComplete="organization" value={f.name} onChange={(e) => setF({ ...f, name: e.target.value })} />
        <Field label="GSTIN (leave empty if you have none)" placeholder="24ABCDE1234F1Z5" autoCapitalize="characters" value={f.gstin} error={bad} onChange={(e) => onGstin(e.target.value)} />
        <label className="fld">State<span className="box"><select required value={f.state} onChange={(e) => setF({ ...f, state: e.target.value })} aria-label="State"><option value="">Choose state</option>{states.map(([c, n]) => <option key={c} value={n}>{n}</option>)}</select></span></label>
        <Field label="City" required autoComplete="address-level2" value={f.city} onChange={(e) => setF({ ...f, city: e.target.value })} />
        <Field label="Phone" type="tel" required autoComplete="tel" value={f.phone} onChange={(e) => setF({ ...f, phone: e.target.value })} />
        <ErrorText>{error}</ErrorText>
        <Button block busy={busy} type="submit">Start</Button>
      </form>
    </AuthLayout>
  );
}
