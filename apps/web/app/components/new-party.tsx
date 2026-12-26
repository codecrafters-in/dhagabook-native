"use client";
import { useState } from "react";
import { GST_STATES, GSTIN_MESSAGES, gstinProblem, partyWord, type PartyListItem } from "@dhagabook/shared";
import { ApiError, parties } from "../lib/api";
import { useSession } from "../app/session";
import { Modal } from "./acct-ui";
import { Btn, Input, Sel } from "./ds";

const STATES = Object.entries(GST_STATES).sort((a, b) => a[1].localeCompare(b[1]));

/** Add a customer or vendor without leaving the bill: name and phone first, GSTIN and address if they are at hand. */
export function NewParty({ kind, typed, onClose, onDone }: { kind: "customer" | "vendor"; /** What was typed in the search box: a name or a phone number. */ typed: string; onClose: () => void; onDone: (p: PartyListItem) => void }) {
  const s = useSession();
  const isPhone = /^[+\d][\d\s-]{4,}$/.test(typed);
  const [f, setF] = useState({ name: isPhone ? "" : typed, phone: isPhone ? typed : "", gstin: "", stateCode: "", address: "", city: "", pincode: "", creditDays: "" });
  const [busy, setBusy] = useState(false), [err, setErr] = useState<string>(), [dup, setDup] = useState(false);
  const set = (k: keyof typeof f) => (e: { target: { value: string } }) => { setDup(false); setErr(undefined); setF({ ...f, [k]: e.target.value }); };
  const g = f.gstin.trim().toUpperCase(), bad = g.length === 15 ? gstinProblem(g) : null;
  const gErr = !g ? undefined : bad ? GSTIN_MESSAGES[bad] : undefined, state = g.length === 15 && !bad ? g.slice(0, 2) : f.stateCode;
  async function save(force = false) {
    const digits = f.phone.replace(/\D/g, "");
    if (!f.name.trim()) return setErr("Enter a name.");
    if (digits && digits.length < 10) return setErr("The phone number should have at least 10 digits.");
    if (g && g.length < 15) return setErr("GSTIN has 15 characters.");
    if (gErr) return setErr(gErr);
    setBusy(true); setErr(undefined); setDup(false);
    try {
      const d = await parties.create(s.team.id, { name: f.name.trim(), kinds: [kind], phone: f.phone.trim(), email: "", gstin: g, ...(g ? { pan: g.slice(2, 12) } : {}), stateCode: state || null, address: f.address.trim(), city: f.city.trim(), pincode: f.pincode.trim(), creditDays: Math.min(365, Number(f.creditDays) || 0), creditLimit: 0, ...(force ? { force: true } : {}) } as never);
      onDone({ id: d.id, name: d.name, kinds: d.kinds, phone: d.phone, city: d.city, gstin: d.gstin, archived: false });
    } catch (e) { setErr(e instanceof ApiError ? e.message : "Could not reach the server. Try again."); setDup(e instanceof ApiError && e.status === 409); setBusy(false); }
  }
  return (
    <Modal title={`New ${partyWord(kind)}`} onClose={onClose} footer={<><Btn kind="secondary" onClick={onClose}>Cancel</Btn>{dup && <Btn kind="secondary" busy={busy} onClick={() => void save(true)}>Save anyway</Btn>}<Btn busy={busy} onClick={() => void save()}>Save and use</Btn></>}>
      <div className="fgrid" onKeyDown={(e) => { if (e.key === "Enter" && (e.target as HTMLElement).tagName === "INPUT") { e.preventDefault(); if (!busy) void save(); } }}>
        <Input label="Name" maxLength={120} value={f.name} onChange={set("name")} />
        <Input label="Phone" type="tel" inputMode="tel" maxLength={30} value={f.phone} placeholder="10-digit mobile number" onChange={set("phone")} />
        <Input label="GSTIN (optional)" maxLength={15} value={f.gstin} hint={gErr ?? (g.length === 15 ? `${GST_STATES[state] ?? "State"} is filled in from the GSTIN` : "Leave empty for a retail customer")} onChange={(e) => set("gstin")({ target: { value: e.target.value.toUpperCase() } })} />
        <Sel label="State" value={state} disabled={g.length === 15 && !bad} onChange={set("stateCode")}><option value="">Same as my company</option>{STATES.map(([c, n]) => <option key={c} value={c}>{n}</option>)}</Sel>
        <Input label="Address" maxLength={300} value={f.address} onChange={set("address")} />
        <Input label="City" maxLength={80} value={f.city} onChange={set("city")} />
        <Input label="PIN code" inputMode="numeric" maxLength={6} value={f.pincode} onChange={(e) => set("pincode")({ target: { value: e.target.value.replace(/\D/g, "") } })} />
        <Input label="Credit days" inputMode="numeric" maxLength={3} value={f.creditDays} placeholder="0" onChange={(e) => set("creditDays")({ target: { value: e.target.value.replace(/\D/g, "") } })} />
      </div>
      {err && <p className="err" role="alert">{err}</p>}
    </Modal>
  );
}
