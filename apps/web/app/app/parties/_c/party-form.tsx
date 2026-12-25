"use client";
import { useEffect, useRef, useState } from "react";
import { useLeaveGuard } from "../../../lib/leave-guard";
import { GST_STATES, GSTIN_MESSAGES, gstinProblem, type PartyDetail, type PartyKind, type PartyPlace, type PartyRow } from "@dhagabook/shared";
import { ApiError, api, catalog, parties, settings } from "../../../lib/api";
import { Btn, Card, Input, PageHead, Sel } from "../../../components/ds";
import { useSession } from "../../session";
import { commission } from "../../../lib/commission-api";
import { useReturn } from "../../../lib/use-return";
import { RuleBuilder, type DraftRule } from "../../agents/_c/rule-builder";

import { AddressFields, ContactFields, fromPlace, isBlank, placesProblem, placeText, syncPlaces, type PlaceRow } from "./place-fields";

const LABEL: Record<PartyKind, string> = { customer: "Customer", vendor: "Vendor", agent: "Agent", transporter: "Transporter" };
const TERMS = [0, 7, 10, 15, 30, 45, 60, 90];
const num = (v: string) => Number(v.replace(/[^\d.]/g, "")) || 0;

export function PartyForm({ id, firstKind }: { id?: string; firstKind?: PartyKind }) {
  const s = useSession(), goBack = useReturn();
  const [kinds, setKinds] = useState<PartyKind[]>([firstKind ?? "customer"]);
  const [f, setF] = useState({ name: "", gstin: "", pan: "", contactPerson: "", phone: "", email: "", address: "", city: "", stateCode: "", pincode: "", delivery: "same", deliveryAddress: "",
    creditDays: "30", creditLimit: "", pricelistId: "", agentId: "", transporterId: "", godownId: "", opening: "", openingType: "receivable", bankAccountName: "", bankAccountNo: "", bankIfsc: "", commissionRate: "", commissionBasis: "payment", notes: "" });
  const [places, setPlaces] = useState<PlaceRow[]>([]), [gone, setGone] = useState<string[]>([]); // extra addresses and contacts; gone = saved ones to delete on Save
  const made = useRef<string | undefined>(id); // set once the party is saved, so trying again after an error never makes a second party
  const canPlaces = s.can("parties", "edit");
  const removePlace = (r: PlaceRow) => { setPlaces(places.filter((x) => x.key !== r.key)); if (r.id) setGone([...gone, r.id]); if (f.delivery === r.key) setF((x) => ({ ...x, delivery: "same" })); };
  const [rules, setRules] = useState<DraftRule[]>([]), [saved, setSaved] = useState<DraftRule[]>([]);
  const [extra, setExtra] = useState<{ label: string; value: string }[]>([{ label: "Market or shop no", value: "" }]);
  const [lists, setLists] = useState<{ id: string; name: string }[]>([]), [agents, setAgents] = useState<PartyRow[]>([]), [trans, setTrans] = useState<PartyRow[]>([]);
  const [error, setError] = useState<string>(), [dup, setDup] = useState<string>(), [busy, setBusy] = useState(false);
  useLeaveGuard(!id && f.name.trim() !== "");
  const [gdns, setGdns] = useState<{ id: string; name: string }[]>([]);
  useEffect(() => { void settings.masters(s.team.id, "godowns").then(setGdns, () => undefined); }, [s.team.id]);
  const [settled, setSettled] = useState(0); // already received (or paid) against the opening balance
  const set = (k: keyof typeof f) => (e: { target: { value: string } }) => setF((x) => ({ ...x, [k]: e.target.value }));
  useEffect(() => { void catalog.pricelists(s.team.id).then(setLists, () => undefined); void parties.list(s.team.id, { kind: "agent" }).then((p) => setAgents(p.items), () => undefined); void parties.list(s.team.id, { kind: "transporter" }).then((p) => setTrans(p.items), () => undefined); }, [s.team.id]);
  useEffect(() => {
    if (!id) return;
    void Promise.all([parties.get(s.team.id, id), api<PartyPlace[]>(`/teams/${s.team.id}/parties/${id}/places`, { auth: true }).catch(() => [] as PartyPlace[])]).then(([p, pl]: [PartyDetail, PartyPlace[]]) => {
      const rows = pl.map(fromPlace); setPlaces(rows);
      const at = p.deliveryAddress ? rows.find((r) => r.kind === "address" && placeText(r) === p.deliveryAddress) : undefined;
      setKinds(p.kinds);
      const open = p.openings.find((o) => o.ref === "Opening balance");
      setSettled(open?.settled ?? 0);
      setOpenOrig({ opening: open ? String(open.amount) : "", openingType: open?.type ?? "receivable" });
      setF({ name: p.name, gstin: p.gstin, pan: p.pan, contactPerson: p.contactPerson, phone: p.phone, email: p.email, address: p.address, city: p.city, stateCode: p.stateCode ?? "", pincode: p.pincode, delivery: at ? at.key : p.deliveryAddress ? "other" : "same", deliveryAddress: at ? "" : p.deliveryAddress,
        creditDays: String(p.creditDays), creditLimit: p.creditLimit ? String(p.creditLimit) : "", pricelistId: p.pricelistId ?? "", agentId: p.agentId ?? "", transporterId: p.transporterId ?? "", godownId: p.godownId ?? "", opening: open ? String(open.amount) : "", openingType: open?.type ?? "receivable",
        bankAccountName: p.bankAccountName, bankAccountNo: p.bankAccountNo, bankIfsc: p.bankIfsc, commissionRate: p.commissionRate ? String(p.commissionRate) : "", commissionBasis: p.commissionBasis, notes: p.notes });
      if (p.extra.length) setExtra(p.extra);
    }, (e) => setError(e instanceof ApiError ? e.message : "Could not load."));
  }, [s.team.id, id]);
  useEffect(() => {
    if (!id) return;
    void commission.agent(s.team.id, id).then((d) => { const l = d.rules.map((r) => ({ id: r.id, scope: r.scope, targetId: r.targetId, targetName: r.targetName, rate: r.rate })); setRules(l); setSaved(l); }, () => undefined);
  }, [s.team.id, id]);
  const g = f.gstin.trim().toUpperCase();
  const gErr = g ? (g.length < 15 ? "GSTIN has 15 characters" : (() => { const p = gstinProblem(g); return p ? GSTIN_MESSAGES[p] : ""; })()) : "";
  // A complete, valid GSTIN carries the state and PAN: fill them in without a button.
  useEffect(() => { if (g.length === 15 && !gErr) setF((x) => (x.stateCode === g.slice(0, 2) && x.pan === g.slice(2, 12) ? x : { ...x, stateCode: g.slice(0, 2), pan: g.slice(2, 12) })); }, [g, gErr]);
  const [openOrig, setOpenOrig] = useState({ opening: "", openingType: "receivable" });
  useEffect(() => { if (!id && firstKind === "vendor") setF((x) => ({ ...x, openingType: "payable" })); }, [id, firstKind]);
  const again = useRef(false);
  async function save(force = false) {
    if (f.opening.trim().startsWith("-")) return setError("The opening balance cannot be negative. Choose \"You will receive\" or \"You will pay\" instead.");
    const ph = f.phone.replace(/\D/g, "");
    if (ph && ph.length < 10) return setError("The phone number should have at least 10 digits");
    if (f.delivery === "other" && !f.deliveryAddress.trim()) return setError("Type the delivery address, or choose \"Main address\".");
    const bad = placesProblem(places); if (bad) return setError(bad);
    const at = places.find((r) => r.key === f.delivery);
    if (at && !placeText(at)) return setError("Write the address the goods go to, or choose \"Main address\".");
    setBusy(true); setError(undefined); setDup(undefined);
    const body = {
      name: f.name.trim(), kinds, phone: f.phone, email: f.email, gstin: g, pan: f.pan.toUpperCase(), contactPerson: f.contactPerson, address: f.address, city: f.city, stateCode: f.stateCode || null, pincode: f.pincode,
      deliveryAddress: f.delivery === "same" ? "" : at ? placeText(at) : f.deliveryAddress, creditDays: Number(f.creditDays) || 0, creditLimit: num(f.creditLimit), pricelistId: f.pricelistId || null, agentId: f.agentId || null, transporterId: f.transporterId || null, godownId: f.godownId || null,
      bankAccountName: f.bankAccountName, bankAccountNo: f.bankAccountNo, bankIfsc: f.bankIfsc.toUpperCase(), commissionRate: num(f.commissionRate), commissionBasis: "payment" as const,
      extra: extra.filter((x) => x.label.trim()), notes: f.notes, opening: !id || f.opening !== openOrig.opening || f.openingType !== openOrig.openingType ? { amount: num(f.opening), type: f.openingType as "receivable", book: "gst" as const } : undefined, force,
    };
    try {
      const p = made.current ? await parties.update(s.team.id, made.current, body) : await parties.create(s.team.id, body);
      made.current = p.id;
      if (canPlaces) await syncPlaces(s.team.id, p.id, places, gone, (r, g2) => { setPlaces(r); setGone(g2); });
      if (kinds.includes("agent")) {
        for (const o of saved) if (o.id && !rules.some((x) => x.scope === o.scope && x.targetId === o.targetId)) await commission.deleteRule(s.team.id, o.id);
        for (const x of rules) { const o = saved.find((y) => y.scope === x.scope && y.targetId === x.targetId); if (!o || o.rate !== x.rate) await commission.setRule(s.team.id, p.id, { scope: x.scope, targetId: x.targetId, rate: x.rate }); }
      }
      if (again.current && !id) { window.location.assign(`${window.location.pathname}${window.location.search}`); return; }
      goBack(kinds.includes("agent") ? `/app/agents/${p.id}` : `/app/parties/${p.id}`);
    }
    catch (e) { if (e instanceof ApiError && e.status === 409 && /phone number|already exists/.test(e.message)) setDup(e.message); else setError(e instanceof ApiError ? e.message : "Could not reach the server."); }
    finally { setBusy(false); }
  }
  // Save is at the top even when you are far down the form: go up to where the reason is written.
  useEffect(() => { if (error || dup) window.scrollTo({ top: 0, behavior: "smooth" }); }, [error, dup]);
  const back = id ? (firstKind === "agent" || kinds.includes("agent") ? `/app/agents/${id}` : `/app/parties/${id}`) : "/app/customers";
  const isAgent = kinds.includes("agent");
  return (
    <form onSubmit={(e) => { e.preventDefault(); void save(); }} className="pf-form">
      <PageHead title={id ? "Edit party" : `Add ${LABEL[firstKind ?? "customer"].toLowerCase()}`} sub="Name and phone are enough to start" crumbs={[{ href: "/app/customers", label: "Parties" }, { label: id ? "Edit" : "New" }]}>
        <span className="hide-sm ph-desk">
        <Btn kind="secondary" onClick={() => goBack(back)}>Cancel</Btn>{!id && <Btn type="submit" kind="secondary" busy={busy} disabled={!kinds.length || !f.name.trim() || !!gErr} onClick={() => { again.current = true; }}>Save and add another</Btn>}<Btn type="submit" busy={busy} disabled={!kinds.length || !f.name.trim() || !!gErr} onClick={() => { again.current = false; }}>Save party</Btn></span>
      </PageHead>
      {error && <p className="err" role="alert">{error}</p>}
      {dup && <Card><p style={{ margin: 0 }} role="alert">{dup}</p><div><Btn kind="secondary" onClick={() => void save(true)}>Save anyway</Btn></div></Card>}
      <Card title="Business details">
        <div className="fgrid">
          <Input label="Business name" required value={f.name} onChange={set("name")} maxLength={120} />
          <Input label="Phone" icon="phone" inputMode="tel" value={f.phone} onChange={set("phone")} maxLength={30} />
          <Input label="City" value={f.city} onChange={set("city")} maxLength={80} />
        </div>
        <div className="fgrid" role="group" aria-label="Opening balance">
          <Input label="Opening balance" inputMode="numeric" value={f.opening} onChange={set("opening")} placeholder="₹0" hint={settled > 0 ? `₹${settled.toLocaleString("en-IN")} of this is already settled, so it cannot be lowered below that.` : undefined} />
          <Sel label="Direction" value={f.openingType} onChange={set("openingType")}><option value="receivable">You will receive</option><option value="payable">You will pay</option></Sel>
        </div>
      </Card>
      <details open={!!id}><summary style={{ cursor: "pointer", fontWeight: 600, padding: "6px 0 10px" }}>More details (GSTIN, shop and godown addresses, contacts, terms, bank)</summary>
      <div className="pr-split">
        <div className="stack" style={{ gap: 16 }}>
          <Card title="Tax and contact">
            <div className="fgrid">
              <Input label="GSTIN" value={f.gstin} onChange={set("gstin")} maxLength={15} error={gErr || undefined} hint="State and PAN are filled from the GSTIN" />
              <Input label="PAN" value={f.pan} onChange={set("pan")} maxLength={10} />
              <Input label="Contact person" value={f.contactPerson} onChange={set("contactPerson")} maxLength={80} />
              <Input label="Email" type="email" value={f.email} onChange={set("email")} maxLength={254} />
            </div>
          </Card>
          <Card title="Addresses">
            <strong className="plc-t">Main address</strong>
            <div className="fgrid">
              <div className="span2"><Input label="Address line" value={f.address} onChange={set("address")} maxLength={300} /></div>
              <Sel label="State" value={f.stateCode} onChange={set("stateCode")}><option value="">Choose state</option>{Object.entries(GST_STATES).sort((a, b) => a[1].localeCompare(b[1])).map(([c, n]) => <option key={c} value={c}>{n}</option>)}</Sel>
              <Input label="Pincode" value={f.pincode} onChange={set("pincode")} maxLength={10} inputMode="numeric" />
            </div>
            {canPlaces && <AddressFields rows={places} set={setPlaces} remove={removePlace} />}
            <div className="fgrid plc-to">
              <div className="span2"><Sel label="Send goods to" value={f.delivery} onChange={set("delivery")} hint="Printed as the ship-to address on bills and challans"><option value="same">Main address</option>{places.filter((r) => r.kind === "address" && !isBlank(r)).map((r) => <option key={r.key} value={r.key}>{[r.label || "Another address", placeText(r)].filter(Boolean).join(": ")}</option>)}<option value="other">Type a different address</option></Sel></div>
              {f.delivery === "other" && <div className="span2"><Input label="Delivery address line" value={f.deliveryAddress} onChange={set("deliveryAddress")} maxLength={300} /></div>}
            </div>
          </Card>
          {canPlaces && <ContactFields rows={places} set={setPlaces} remove={removePlace} />}
        </div>
        <div className="stack" style={{ gap: 16 }}>
          <Card title="Money">
            <Sel label="Payment terms" value={f.creditDays} onChange={set("creditDays")}>{TERMS.map((d) => <option key={d} value={d}>{d ? `Net ${d}` : "Immediate"}</option>)}{!TERMS.includes(Number(f.creditDays)) && <option value={f.creditDays}>Net {f.creditDays}</option>}</Sel>
            {kinds.includes("customer") && <>
              <Input label="Credit limit" inputMode="numeric" value={f.creditLimit} onChange={set("creditLimit")} placeholder="₹5,00,000" />
              <Sel label="Price list" value={f.pricelistId} onChange={set("pricelistId")}><option value="">None</option>{lists.map((l) => <option key={l.id} value={l.id}>{l.name}</option>)}</Sel>
              <Sel label="Agent" value={f.agentId} onChange={set("agentId")}><option value="">Direct</option>{agents.filter((a) => a.id !== id).map((a) => <option key={a.id} value={a.id}>{a.name}</option>)}</Sel>
              <Sel label="Usual godown" value={f.godownId} onChange={set("godownId")} hint="Chosen for new invoices"><option value="">None</option>{gdns.map((g) => <option key={g.id} value={g.id}>{g.name}</option>)}</Sel>
              <Sel label="Usual transporter" value={f.transporterId} onChange={set("transporterId")} hint="Filled in on new invoices"><option value="">None</option>{trans.filter((a) => a.id !== id).map((a) => <option key={a.id} value={a.id}>{a.name}</option>)}</Sel>
            </>}
            {isAgent && <><Input label="Commission rate (%)" inputMode="decimal" value={f.commissionRate} onChange={set("commissionRate")} /><p className="sub" style={{ margin: 0 }}>Commission is earned as the customer pays, on the amount before GST.</p></>}
          </Card>
          {(kinds.includes("vendor") || kinds.includes("agent")) && <Card title="Bank (for vendors and agents)">
            <Input label="Account name" value={f.bankAccountName} onChange={set("bankAccountName")} maxLength={80} />
            <Input label="Account number" value={f.bankAccountNo} onChange={set("bankAccountNo")} maxLength={30} inputMode="numeric" />
            <Input label="IFSC" value={f.bankIfsc} onChange={set("bankIfsc")} maxLength={11} />
          </Card>}
          <Card title="Extra details">
            {extra.map((x, i) => (
              <div key={i} className="stack" style={{ gap: 6 }}>
                {i === 0 && x.label === "Market or shop no" ? <Input label="Market or shop no" value={x.value} onChange={(e) => setExtra(extra.map((y, j) => (j === i ? { ...y, value: e.target.value } : y)))} />
                  : <><Input label={`Field ${i + 1} name`} value={x.label} maxLength={40} onChange={(e) => setExtra(extra.map((y, j) => (j === i ? { ...y, label: e.target.value } : y)))} /><Input label={`Field ${i + 1} value`} value={x.value} maxLength={200} onChange={(e) => setExtra(extra.map((y, j) => (j === i ? { ...y, value: e.target.value } : y)))} /></>}
              </div>
            ))}
            <Btn kind="soft" icon="plus" block onClick={() => setExtra([...extra, { label: "", value: "" }])}>Add a field</Btn>
          </Card>
        </div>
      </div>
      </details>
      {isAgent && <Card title="Commission rules"><p className="sub" style={{ margin: 0 }}>The default rate above applies to every sale. Add a rule to pay a different rate for one customer, category or product. The most specific rule wins: product, then category, then customer.</p><RuleBuilder rules={rules} onChange={setRules} /></Card>}
      <div className="pf-save">
        <Btn kind="secondary" onClick={() => goBack(back)}>Cancel</Btn>{!id && <Btn type="submit" kind="secondary" busy={busy} disabled={!kinds.length || !f.name.trim() || !!gErr} onClick={() => { again.current = true; }}>Save and add another</Btn>}<Btn type="submit" busy={busy} disabled={!kinds.length || !f.name.trim() || !!gErr} onClick={() => { again.current = false; }}>Save party</Btn>
      </div>
    </form>
  );
}
