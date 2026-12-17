import { useEffect, useState } from "react";
import { View } from "react-native";
import { router } from "expo-router";
import { PARTY_KINDS, type MasterItem, type PartyDetail, type PartyKind, type PartyPage } from "@dhagabook/shared";
import { api } from "./client";
import { useLoad } from "./hooks";
import { friendlyError } from "./errors";
import { isDuplicateMsg } from "./forms";
import { blankParty, fromGstin, gstinError, KIND_LABEL, partyBody, partyProblem, stateFromParty, STATE_OPTIONS, TERMS, termLabel, type PartyFormState } from "./party-logic";
import { MultiChips, Section, Select } from "./ui-items";
import { Async, Button, Field, Note, Txt, t } from "./ui";

const safe = <T,>(p: Promise<T>, d: T) => p.catch(() => d);

/** Add or edit a party with the same fields as the web party form. */
export function PartyFormScreen({ id, firstKind }: { id?: string; firstKind?: PartyKind }) {
  const load = useLoad(async () => {
    const [lists, agents, trans, godowns, party] = await Promise.all([
      safe(api.get<{ id: string; name: string }[]>("/pricelists"), []), safe(api.get<PartyPage>("/parties", { kind: "agent", limit: 100 }).then((p) => p.items), []),
      safe(api.get<PartyPage>("/parties", { kind: "transporter", limit: 100 }).then((p) => p.items), []), safe(api.get<MasterItem[]>("/masters/godowns").then((g) => g.filter((x) => !x.archived)), []),
      id ? api.get<PartyDetail>(`/parties/${id}`) : Promise.resolve(null),
    ]);
    return { lists, agents, trans, godowns, party };
  }, [id]);
  return <Async load={load}>{(d) => <Form {...d} id={id} firstKind={firstKind} />}</Async>;
}

function Form({ lists, agents, trans, godowns, party, id, firstKind }: { lists: { id: string; name: string }[]; agents: { id: string; name: string }[]; trans: { id: string; name: string }[]; godowns: MasterItem[]; party: PartyDetail | null; id?: string; firstKind?: PartyKind }) {
  const [kinds, setKinds] = useState<PartyKind[]>(party?.kinds ?? [firstKind ?? "customer"]);
  const [f, setF] = useState<PartyFormState>(() => (party ? stateFromParty(party) : { ...blankParty, openingType: firstKind === "vendor" ? "payable" : "receivable" }));
  const orig = party ? stateFromParty(party) : null;
  const [open, setOpen] = useState<Record<string, boolean>>({ basic: true, more: !!id, money: !!id, bank: false });
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [dup, setDup] = useState("");
  const set = <K extends keyof PartyFormState>(k: K, v: PartyFormState[K]) => setF((o) => ({ ...o, [k]: v }));
  const gErr = gstinError(f.gstin);
  const has = (k: PartyKind) => kinds.includes(k);
  const flip = (k: string) => setOpen((o) => ({ ...o, [k]: !o[k] }));
  useEffect(() => { const g = fromGstin(f.gstin); if (g) setF((o) => (o.stateCode === g.stateCode && o.pan === g.pan ? o : { ...o, ...g })); }, [f.gstin]);

  async function save(force = false) {
    const bad = partyProblem(f, kinds);
    if (bad) return setError(bad);
    setBusy(true); setError(""); setDup("");
    try {
      const openingChanged = !orig || f.opening !== orig.opening || f.openingType !== orig.openingType;
      const body = partyBody(kinds, f, { force, openingChanged });
      const p = id ? await api.patch<{ id: string }>(`/parties/${id}`, body) : await api.post<{ id: string }>("/parties", body);
      router.replace(has("agent") && !has("customer") && !has("vendor") ? `/agents/${p.id}` : `/party/${p.id}`);
    } catch (x) {
      const m = friendlyError(x);
      if (isDuplicateMsg(m)) setDup(m); else setError(m);
    } finally { setBusy(false); }
  }

  return (
    <View style={{ gap: 14 }}>
      <View style={{ gap: 8 }}>
        <Txt size={13} weight="600" tone={t.muted}>This party is a</Txt>
        <MultiChips items={PARTY_KINDS.map((k) => ({ value: k, label: KIND_LABEL[k] }))} picked={kinds} onChange={(v) => setKinds(v as PartyKind[])} />
        <Note>One party can be more than one: a customer can also be your agent.</Note>
      </View>
      <Section title="Business details" open={open.basic!} onToggle={() => flip("basic")}>
        <Field label="Business name" value={f.name} onChangeText={(v) => set("name", v)} autoCapitalize="words" maxLength={120} autoFocus={!id} />
        <Field label="Phone" value={f.phone} onChangeText={(v) => set("phone", v)} keyboardType="phone-pad" autoComplete="tel" maxLength={30} />
        <Field label="City" value={f.city} onChangeText={(v) => set("city", v)} autoCapitalize="words" maxLength={80} />
        <Field label="Opening balance" value={f.opening} onChangeText={(v) => set("opening", v)} keyboardType="decimal-pad" placeholder="₹0" />
        <Select label="Direction" value={f.openingType} onChange={(v) => set("openingType", v as "receivable" | "payable")} options={[{ value: "receivable", label: "You will receive" }, { value: "payable", label: "You will pay" }]} />
        {has("transporter") ? <Field label="Vehicle number (transporter)" value={f.vehicle} onChangeText={(v) => set("vehicle", v.toUpperCase())} autoCapitalize="characters" maxLength={20} placeholder="GJ05AB1234" /> : null}
      </Section>

      <Section title="Tax, contact and address" open={open.more!} onToggle={() => flip("more")} hint="GSTIN, PAN, email, address, delivery address">
        <Field label="GSTIN" value={f.gstin} onChangeText={(v) => set("gstin", v.toUpperCase())} autoCapitalize="characters" maxLength={15} />
        {f.gstin ? <Note bad={!!gErr}>{gErr || (f.gstin.length === 15 ? "GSTIN looks valid. State and PAN are filled from it." : "")}</Note> : <Note>State and PAN are filled from the GSTIN.</Note>}
        <Field label="PAN" value={f.pan} onChangeText={(v) => set("pan", v.toUpperCase())} autoCapitalize="characters" maxLength={10} />
        <Field label="Contact person" value={f.contactPerson} onChangeText={(v) => set("contactPerson", v)} autoCapitalize="words" maxLength={80} />
        <Field label="Email" value={f.email} onChangeText={(v) => set("email", v)} keyboardType="email-address" maxLength={254} />
        <Field label="Address line" value={f.address} onChangeText={(v) => set("address", v)} autoCapitalize="sentences" maxLength={300} />
        <Select label="State" value={f.stateCode} onChange={(v) => set("stateCode", v)} options={[{ value: "", label: "Choose state" }, ...STATE_OPTIONS]} />
        <Field label="Pincode" value={f.pincode} onChangeText={(v) => set("pincode", v.replace(/\D/g, ""))} keyboardType="number-pad" maxLength={10} />
        <Select label="Delivery address" value={f.delivery} onChange={(v) => set("delivery", v as "same" | "other")} options={[{ value: "same", label: "Same as above" }, { value: "other", label: "A different address" }]} />
        {f.delivery === "other" ? <Field label="Delivery address line" value={f.deliveryAddress} onChangeText={(v) => set("deliveryAddress", v)} autoCapitalize="sentences" maxLength={300} /> : null}
      </Section>

      <Section title="Money and terms" open={open.money!} onToggle={() => flip("money")} hint="Credit days, limit, price list, agent, transporter">
        <Select label="Payment terms" value={f.creditDays} onChange={(v) => set("creditDays", v)} options={[...TERMS, ...(TERMS.includes(Number(f.creditDays)) ? [] : [Number(f.creditDays)])].map((d) => ({ value: String(d), label: termLabel(d) }))} />
        {has("customer") ? (
          <>
            <Field label="Credit limit" value={f.creditLimit} onChangeText={(v) => set("creditLimit", v.replace(/[^\d.]/g, ""))} keyboardType="decimal-pad" placeholder="₹5,00,000" />
            <Select label="Price list" value={f.pricelistId} onChange={(v) => set("pricelistId", v)} options={[{ value: "", label: "None" }, ...lists.map((l) => ({ value: l.id, label: l.name }))]} />
            <Select label="Agent" value={f.agentId} onChange={(v) => set("agentId", v)} options={[{ value: "", label: "Direct (no agent)" }, ...agents.filter((a) => a.id !== id).map((a) => ({ value: a.id, label: a.name }))]} />
            <Select label="Usual godown" value={f.godownId} onChange={(v) => set("godownId", v)} options={[{ value: "", label: "None" }, ...godowns.map((g) => ({ value: g.id, label: g.name }))]} />
            <Select label="Usual transporter" value={f.transporterId} onChange={(v) => set("transporterId", v)} options={[{ value: "", label: "None" }, ...trans.filter((a) => a.id !== id).map((a) => ({ value: a.id, label: a.name }))]} />
          </>
        ) : null}
        {has("agent") ? <><Field label="Commission rate (%)" value={f.commissionRate} onChangeText={(v) => set("commissionRate", v.replace(/[^\d.]/g, ""))} keyboardType="decimal-pad" /><Note>Commission is earned as the customer pays, on the amount before GST. Add rules per customer, category or product on the agent screen.</Note></> : null}
      </Section>

      {has("vendor") || has("agent") ? (
        <Section title="Bank (for vendors and agents)" open={open.bank!} onToggle={() => flip("bank")}>
          <Field label="Account name" value={f.bankAccountName} onChangeText={(v) => set("bankAccountName", v)} maxLength={80} autoCapitalize="words" />
          <Field label="Account number" value={f.bankAccountNo} onChangeText={(v) => set("bankAccountNo", v)} keyboardType="number-pad" maxLength={30} />
          <Field label="IFSC" value={f.bankIfsc} onChangeText={(v) => set("bankIfsc", v.toUpperCase())} autoCapitalize="characters" maxLength={11} />
        </Section>
      ) : null}

      <Section title="Notes and extra details" open={!!open.extra} onToggle={() => flip("extra")} hint={f.extra.length || f.notes ? "Filled" : "Shop number, notes"}>
        <Field label="Notes" value={f.notes} onChangeText={(v) => set("notes", v)} multiline autoCapitalize="sentences" />
        {f.extra.map((x, i) => (
          <View key={i} style={{ flexDirection: "row", gap: 8 }}>
            <View style={{ flex: 1 }}><Field label="Field name" value={x.label} onChangeText={(v) => set("extra", f.extra.map((y, j) => (j === i ? { ...y, label: v } : y)))} maxLength={40} /></View>
            <View style={{ flex: 1 }}><Field label="Value" value={x.value} onChangeText={(v) => set("extra", f.extra.map((y, j) => (j === i ? { ...y, value: v } : y)))} maxLength={200} /></View>
          </View>
        ))}
        <Button kind="ghost" label="Add a field" onPress={() => set("extra", [...f.extra, { label: nextExtraLabel(f.extra), value: "" }])} />
      </Section>

      {dup ? <View style={{ gap: 8 }}><Note bad>{dup}</Note><Button kind="ghost" label="Save anyway" onPress={() => void save(true)} /></View> : null}
      {error ? <Note bad>{error}</Note> : null}
      <Button label={id ? "Save changes" : "Save party"} onPress={() => void save()} busy={busy} disabled={!kinds.length || !f.name.trim() || !!gErr} />
    </View>
  );
}
const nextExtraLabel = (l: { label: string }[]) => (l.some((x) => x.label === "Market or shop no") ? "" : "Market or shop no");
