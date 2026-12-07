"use client";
import { useRouter } from "next/navigation";
import { useEffect, useState } from "react";
import { GSTIN_MESSAGES, gstinProblem, PARTY_KINDS, type PartyListItem } from "@dhagabook/shared";
import { ApiError, catalog, parties } from "../../../lib/api";
import { PartyPicker } from "../../../components/party-picker";
import { Button, ErrorText, Field, Select } from "../../../components/ui";
import { useSession } from "../../session";

const EMPTY = { name: "", phone: "", email: "", gstin: "", address: "", city: "", pincode: "", creditDays: 0, notes: "" };

export default function NewParty() {
  const s = useSession();
  const r = useRouter();
  const [f, setF] = useState(EMPTY);
  const [kinds, setKinds] = useState<string[]>(["customer"]);
  const [agent, setAgent] = useState<PartyListItem | null>(null);
  const [pricelistId, setPl] = useState("");
  const [lists, setLists] = useState<{ id: string; name: string }[]>([]);
  const [error, setError] = useState<string>(), [dup, setDup] = useState<string>(), [busy, setBusy] = useState(false);
  useEffect(() => { void catalog.pricelists(s.team.id).then(setLists); }, [s.team.id]);
  const g = f.gstin.trim().toUpperCase();
  const gErr = g.length === 15 ? gstinProblem(g) : g ? "format" : null;
  const set = (k: keyof typeof EMPTY) => (e: { target: { value: string } }) => setF({ ...f, [k]: k === "creditDays" ? Number(e.target.value) || 0 : e.target.value });

  async function save(force = false) {
    setBusy(true); setError(undefined); setDup(undefined);
    try {
      const p = await parties.create(s.team.id, { ...f, gstin: g, kinds, agentId: agent?.id ?? null, pricelistId: pricelistId || null, force });
      r.push(`/app/parties/${p.id}`);
    } catch (e) {
      if (e instanceof ApiError && e.status === 409 && /phone number/.test(e.message)) setDup(e.message); else setError(e instanceof ApiError ? e.message : "Could not reach the server.");
    } finally { setBusy(false); }
  }
  return (
    <>
      <div className="page-h"><h1>New party</h1></div>
      <form className="card" onSubmit={(e) => { e.preventDefault(); void save(); }}>
        <fieldset style={{ border: 0, padding: 0, margin: "0 0 14px" }}>
          <legend style={{ fontSize: 13, fontWeight: 600, marginBottom: 6 }}>Type</legend>
          <div className="chips">{PARTY_KINDS.map((k) => <button key={k} type="button" className="chip" aria-pressed={kinds.includes(k)} onClick={() => setKinds(kinds.includes(k) ? kinds.filter((x) => x !== k) : [...kinds, k])} style={{ textTransform: "capitalize" }}>{k}</button>)}</div>
        </fieldset>
        <div className="grid c2">
          <Field label="Name" required maxLength={120} value={f.name} onChange={set("name")} />
          <Field label="Phone" inputMode="tel" maxLength={30} value={f.phone} onChange={set("phone")} />
          <div><Field label="GSTIN" maxLength={15} value={f.gstin} onChange={set("gstin")} error={gErr ? "bad" : undefined} />{gErr && <p className="err" role="alert" style={{ marginTop: -8 }}>{g.length < 15 ? "GSTIN has 15 characters" : GSTIN_MESSAGES[gErr]}</p>}</div>
          <Field label="Email" type="email" maxLength={254} value={f.email} onChange={set("email")} />
          <Field label="Address" maxLength={300} value={f.address} onChange={set("address")} />
          <Field label="City" maxLength={80} value={f.city} onChange={set("city")} />
          <Field label="Pincode" inputMode="numeric" maxLength={10} value={f.pincode} onChange={set("pincode")} />
          <Field label="Credit days" type="number" min={0} max={365} value={String(f.creditDays)} onChange={set("creditDays")} />
          <Select label="Price list" value={pricelistId} onChange={(e) => setPl(e.target.value)}><option value="">None</option>{lists.map((l) => <option key={l.id} value={l.id}>{l.name}</option>)}</Select>
          <div>
            <PartyPicker label="Agent" kind="agent" onPick={setAgent} />
            {agent && <p style={{ margin: "6px 0 0" }}><span className="badge">{agent.name}</span> <button type="button" className="btn ghost sm" onClick={() => setAgent(null)}>Remove</button></p>}
          </div>
        </div>
        <ErrorText>{error}</ErrorText>
        {dup && <div role="alert" className="card" style={{ margin: "12px 0", borderColor: "var(--color-pay-text)" }}><p style={{ marginTop: 0 }}>{dup}</p><Button type="button" variant="ghost" size="sm" onClick={() => void save(true)}>Save anyway</Button></div>}
        <Button busy={busy} type="submit" disabled={!kinds.length || !!gErr}>Save party</Button>
      </form>
    </>
  );
}
