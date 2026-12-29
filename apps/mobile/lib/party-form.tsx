import { useEffect, useRef, useState } from "react";
import { View } from "react-native";
import { router } from "expo-router";
import { PARTY_KINDS, type CommissionAgentDetail, type MasterItem, type PartyDetail, type PartyKind, type PartyPage, type PartyPlace } from "@dhagabook/shared";
import { useAccess } from "./access";
import { api } from "./client";
import { RuleList, RuleSheet, type DraftRule } from "./commission-rules";
import { useLoad } from "./hooks";
import { Segments } from "./list";
import { friendlyError } from "./errors";
import { isDuplicateMsg } from "./forms";
import { rupees } from "./format";
import { blankParty, fromGstin, gstinError, KIND_LABEL, partyBody, partyProblem, stateFromParty, STATE_OPTIONS, TERMS, termLabel, type PartyFormState } from "./party-logic";
import { AddressFields, ContactFields, Pair } from "./party-place-fields";
import { fromPlace, isBlank, placesProblem, placeText, syncPlaces, type PlaceRow } from "./party-place-logic";
import { MultiChips, Select } from "./ui-items";
import { ActionBar, Async, Button, Card, Field, Note, Screen, Txt, t } from "./ui";

const safe = <T,>(p: Promise<T>, d: T) => p.catch(() => d);
type Named = { id: string; name: string };
interface Data { lists: Named[]; agents: Named[]; trans: Named[]; godowns: MasterItem[]; party: PartyDetail | null; places: PartyPlace[]; rules: DraftRule[] }
const SHOP_NO = "Market or shop no";

/** Add or edit a party with the same fields, in the same order, as the web party form. */
export function PartyFormScreen({ id, firstKind }: { id?: string; firstKind?: PartyKind }) {
  const load = useLoad(async (): Promise<Data> => {
    const people = (kind: PartyKind) => safe(api.get<PartyPage>("/parties", { kind, limit: 100 }).then((p) => p.items), []);
    const [lists, agents, trans, godowns, party, places] = await Promise.all([
      safe(api.get<Named[]>("/pricelists"), []), people("agent"), people("transporter"), safe(api.get<MasterItem[]>("/masters/godowns").then((g) => g.filter((x) => !x.archived)), []),
      id ? api.get<PartyDetail>(`/parties/${id}`) : Promise.resolve(null), id ? api.get<PartyPlace[]>(`/parties/${id}/places`) : Promise.resolve([]),
    ]);
    const rules = party?.kinds.includes("agent") ? (await api.get<CommissionAgentDetail>(`/commission/agents/${party.id}`)).rules : [];
    return { lists, agents, trans, godowns, party, places, rules };
  }, [id]);
  const [round, setRound] = useState(0), [done, setDone] = useState("");
  const title = id ? "Edit party" : `Add ${firstKind ?? "customer"}`, back = id ? `/party/${id}` : "/parties";
  if (!load.data) return <Screen title={title} back={back} bar={false}><Async load={load}>{() => null}</Async></Screen>;
  return <Form key={round} {...load.data} id={id} firstKind={firstKind} title={title} back={back} saved={done} onAgain={(name) => { setDone(name); setRound(round + 1); }} />;
}

function Form({ lists, agents, trans, godowns, party, places: had, rules: hadRules, id, firstKind, title, back, saved, onAgain }: Data & { id?: string; firstKind?: PartyKind; title: string; back: string; /** The one saved just before, with Save and add another. */ saved: string; onAgain: (name: string) => void }) {
  const canPlaces = useAccess().can("parties", "edit");
  const [kinds, setKinds] = useState<PartyKind[]>(party?.kinds ?? [firstKind ?? "customer"]);
  const [places, setPlaces] = useState<PlaceRow[]>(() => had.map(fromPlace)), [gone, setGone] = useState<string[]>([]);
  const [orig] = useState(() => (party ? stateFromParty(party) : null));
  const [f, setF] = useState<PartyFormState>(() => {
    if (!orig) return { ...blankParty, openingType: firstKind === "vendor" ? "payable" : "receivable", extra: [{ label: SHOP_NO, value: "" }] };
    const at = orig.deliveryAddress ? had.find((p) => p.kind === "address" && placeText(p) === orig.deliveryAddress) : undefined;
    return { ...orig, ...(at ? { delivery: at.id, deliveryAddress: "" } : {}), extra: orig.extra.length ? orig.extra : [{ label: SHOP_NO, value: "" }] };
  });
  const [rules, setRules] = useState<DraftRule[]>(hadRules), [ruleSheet, setRuleSheet] = useState(false);
  const made = useRef<string | undefined>(id); // set once the party is saved, so trying again after an error never makes a second party
  const [busy, setBusy] = useState(false), [error, setError] = useState(""), [dup, setDup] = useState<{ text: string; again: boolean } | null>(null);
  const set = <K extends keyof PartyFormState>(k: K, v: PartyFormState[K]) => setF((o) => ({ ...o, [k]: v }));
  const gErr = gstinError(f.gstin), has = (k: PartyKind) => kinds.includes(k);
  // A new party is one thing: choosing another replaces the first. Editing can still make a customer a supplier too.
  const choose = (v: PartyKind[]) => {
    if (id) return setKinds(v);
    const k = v.find((x) => !kinds.includes(x));
    if (!k) return;
    setKinds([k]);
    // What only a customer has is no longer on the form, so it must not be saved unseen.
    setF((o) => ({ ...o, openingType: k === "vendor" ? "payable" : "receivable", ...(k === "customer" ? {} : { creditLimit: "", pricelistId: "", agentId: "", godownId: "", transporterId: "" }) }));
  };
  const settled = party?.openings.find((o) => o.ref === "Opening balance")?.settled ?? 0;
  useEffect(() => { const g = fromGstin(f.gstin); if (g) setF((o) => (o.stateCode === g.stateCode && o.pan === g.pan ? o : { ...o, ...g })); }, [f.gstin]);
  const removePlace = (r: PlaceRow) => { setPlaces(places.filter((x) => x.key !== r.key)); if (r.id) setGone([...gone, r.id]); if (f.delivery === r.key) set("delivery", "same"); };

  async function save(again: boolean, force = false) {
    const at = places.find((r) => r.key === f.delivery);
    const bad = partyProblem(f, kinds) || placesProblem(places) || (at && !placeText(at) ? "Write the address the goods go to, or choose Main address." : "");
    if (bad) return setError(bad);
    setBusy(true); setError(""); setDup(null);
    try {
      const openingChanged = !orig || f.opening !== orig.opening || f.openingType !== orig.openingType;
      const body = partyBody(kinds, f, { force, openingChanged, deliverTo: at ? placeText(at) : undefined });
      const p = made.current ? await api.patch<{ id: string }>(`/parties/${made.current}`, body) : await api.post<{ id: string }>("/parties", body);
      made.current = p.id;
      const url = `/parties/${p.id}/places`;
      if (canPlaces) await syncPlaces({ list: () => api.get(url), add: (b) => api.post(url, b), remove: (x) => api.del(`${url}/${x}`) }, places, gone, (r, g) => { setPlaces(r); setGone(g); });
      if (has("agent")) {
        const same = (a: DraftRule) => (b: DraftRule) => a.scope === b.scope && a.targetId === b.targetId;
        for (const o of hadRules) if (o.id && !rules.some(same(o))) await api.del(`/commission/rules/${o.id}`).catch((x: unknown) => { if ((x as { status?: number }).status !== 404) throw x; }); // already gone on an earlier try
        for (const r of rules) if (hadRules.find(same(r))?.rate !== r.rate) await api.post(`/commission/agents/${p.id}/rules`, { scope: r.scope, targetId: r.targetId, rate: r.rate });
      }
      if (again) return onAgain(f.name.trim());
      router.replace(has("agent") && !has("customer") && !has("vendor") ? `/agents/${p.id}` : `/party/${p.id}`);
    } catch (x) {
      const m = friendlyError(x);
      if (isDuplicateMsg(m)) setDup({ text: m, again }); else setError(m);
    } finally { setBusy(false); }
  }
  const off = !kinds.length || !f.name.trim() || !!gErr;
  const extra = (i: number, p: Partial<{ label: string; value: string }>) => set("extra", f.extra.map((y, j) => (j === i ? { ...y, ...p } : y)));

  return (
    <Screen title={id ? title : `Add ${KIND_LABEL[kinds[0]!].toLowerCase()}`} back={back} bar={false} bottom={(
      <View style={{ borderTopWidth: 1, borderTopColor: t.line, backgroundColor: t.surface }}>
        {error || dup ? <View style={{ paddingHorizontal: 12, paddingVertical: 10, gap: 8 }}><Note bad>{error || dup!.text}</Note>{dup ? <Button kind="ghost" label="Save anyway" onPress={() => void save(dup.again, true)} /> : null}</View> : null}
        <View style={{ marginTop: -1 }}><ActionBar>
          {id ? null : <Button kind="ghost" label="Save and new" onPress={() => void save(true)} disabled={off || busy} />}
          <Button label={id ? "Save changes" : "Save party"} onPress={() => void save(false)} busy={busy} disabled={off} />
        </ActionBar></View>
      </View>
    )}>
      {saved ? <Note>{saved} is saved. Add the next one.</Note> : null}
      <View style={{ gap: 8 }}>
        <Txt size={13} weight="600" tone={t.muted}>This party is a</Txt>
        {!id ? <Segments value={kinds[0]!} onChange={(k) => choose([k])} items={(["customer", "vendor", "transporter", "agent"] as const).map((k) => ({ value: k, label: k === "transporter" ? "Transport" : KIND_LABEL[k] }))} />
          : <MultiChips items={PARTY_KINDS.map((k) => ({ value: k, label: KIND_LABEL[k] }))} picked={kinds} onChange={(v) => choose(v as PartyKind[])} />}
      </View>

      <Card title="Business details" sub="Name and phone are enough to start">
        <Field label="Business name" value={f.name} onChangeText={(v) => set("name", v)} autoCapitalize="words" maxLength={120} autoFocus={!id} />
        <Pair a={<Field label="Phone" value={f.phone} onChangeText={(v) => set("phone", v)} keyboardType="phone-pad" autoComplete="tel" maxLength={30} />} b={<Field label="City" value={f.city} onChangeText={(v) => set("city", v)} autoCapitalize="words" maxLength={80} />} />
        <Pair a={<Field label="Opening balance" value={f.opening} onChangeText={(v) => set("opening", v)} keyboardType="decimal-pad" placeholder="₹0" />}
          b={<Select label="Direction" value={f.openingType} onChange={(v) => set("openingType", v as "receivable" | "payable")} options={[{ value: "receivable", label: "You receive" }, { value: "payable", label: "You pay" }]} />} />
        {settled > 0 ? <Note>{rupees(settled)} of this is already settled, so it cannot be lowered below that.</Note> : null}
        {has("transporter") ? <Field label="Vehicle number (transporter)" value={f.vehicle} onChangeText={(v) => set("vehicle", v.toUpperCase())} autoCapitalize="characters" maxLength={20} placeholder="GJ05AB1234" /> : null}
      </Card>

      <Card title="Tax and contact">
        <Field label="GSTIN" value={f.gstin} onChangeText={(v) => set("gstin", v.toUpperCase())} autoCapitalize="characters" maxLength={15} />
        <Note bad={!!gErr}>{gErr || (f.gstin.length === 15 ? "GSTIN looks valid. State and PAN are filled from it." : "State and PAN are filled from the GSTIN.")}</Note>
        <Pair a={<Field label="PAN" value={f.pan} onChangeText={(v) => set("pan", v.toUpperCase())} autoCapitalize="characters" maxLength={10} />} b={<Field label="Contact person" value={f.contactPerson} onChangeText={(v) => set("contactPerson", v)} autoCapitalize="words" maxLength={80} />} />
        <Field label="Email" value={f.email} onChangeText={(v) => set("email", v)} keyboardType="email-address" maxLength={254} />
      </Card>

      <Card title="Addresses">
        <Field label="Main address" value={f.address} onChangeText={(v) => set("address", v)} autoCapitalize="sentences" maxLength={300} />
        <Pair a={<Select label="State" value={f.stateCode} onChange={(v) => set("stateCode", v)} options={[{ value: "", label: "Choose" }, ...STATE_OPTIONS]} />} b={<Field label="Pincode" value={f.pincode} onChangeText={(v) => set("pincode", v.replace(/\D/g, ""))} keyboardType="number-pad" maxLength={10} />} />
        {canPlaces ? <AddressFields rows={places} set={setPlaces} remove={removePlace} /> : null}
        <Select label="Send goods to" value={f.delivery} onChange={(v) => set("delivery", v || "same")} options={[{ value: "same", label: "Main address" }, ...places.filter((r) => r.kind === "address" && !isBlank(r)).map((r) => ({ value: r.key, label: r.label || "Another address", sub: placeText(r) })), { value: "other", label: "Type a different address" }]} />
        {f.delivery === "other" ? <Field label="Delivery address line" value={f.deliveryAddress} onChangeText={(v) => set("deliveryAddress", v)} autoCapitalize="sentences" maxLength={300} /> : null}
        <Txt size={12} tone={t.muted}>Printed as the ship-to address on bills and challans.</Txt>
      </Card>

      {canPlaces ? <ContactFields rows={places} set={setPlaces} remove={removePlace} /> : null}

      <Card title="Money">
        <Select label="Payment terms" value={f.creditDays} onChange={(v) => set("creditDays", v)} options={[...TERMS, ...(TERMS.includes(Number(f.creditDays)) ? [] : [Number(f.creditDays)])].map((d) => ({ value: String(d), label: termLabel(d) }))} />
        {has("customer") ? (
          <>
            <Field label="Credit limit" value={f.creditLimit} onChangeText={(v) => set("creditLimit", v.replace(/[^\d.]/g, ""))} keyboardType="decimal-pad" placeholder="₹5,00,000" />
            <Select label="Price list" value={f.pricelistId} onChange={(v) => set("pricelistId", v)} options={[{ value: "", label: "None" }, ...lists.map((l) => ({ value: l.id, label: l.name }))]} />
            <Select label="Agent" value={f.agentId} onChange={(v) => set("agentId", v)} options={[{ value: "", label: "Direct (no agent)" }, ...agents.filter((a) => a.id !== id).map((a) => ({ value: a.id, label: a.name }))]} />
            <Select label="Usual godown" value={f.godownId} onChange={(v) => set("godownId", v)} options={[{ value: "", label: "None" }, ...godowns.map((g) => ({ value: g.id, label: g.name }))]} />
            <Select label="Usual transporter" value={f.transporterId} onChange={(v) => set("transporterId", v)} options={[{ value: "", label: "None" }, ...trans.filter((a) => a.id !== id).map((a) => ({ value: a.id, label: a.name }))]} />
            <Txt size={12} tone={t.muted}>The godown and transporter are filled in on new bills.</Txt>
          </>
        ) : null}
        {has("agent") ? <><Field label="Commission rate (%)" value={f.commissionRate} onChangeText={(v) => set("commissionRate", v.replace(/[^\d.]/g, ""))} keyboardType="decimal-pad" /><Txt size={12} tone={t.muted}>Commission is earned as the customer pays, on the amount before GST.</Txt></> : null}
      </Card>

      {has("agent") ? (
        <Card title="Commission rules" sub="A different rate for one customer, category or product. The most specific wins: product, then category, then customer.">
          <RuleList rules={rules} onRemove={(r) => setRules(rules.filter((x) => x !== r))} />
          <Button kind="ghost" icon="plus" label="Add a rule" onPress={() => setRuleSheet(true)} />
        </Card>
      ) : null}
      <RuleSheet visible={ruleSheet} onClose={() => setRuleSheet(false)} onAdd={(r) => setRules([...rules.filter((x) => !(x.scope === r.scope && x.targetId === r.targetId)), r])} />

      {has("vendor") || has("agent") ? (
        <Card title="Bank" sub="Where you pay them">
          <Field label="Account name" value={f.bankAccountName} onChangeText={(v) => set("bankAccountName", v)} maxLength={80} autoCapitalize="words" />
          <Field label="Account number" value={f.bankAccountNo} onChangeText={(v) => set("bankAccountNo", v)} keyboardType="number-pad" maxLength={30} />
          <Field label="IFSC" value={f.bankIfsc} onChangeText={(v) => set("bankIfsc", v.toUpperCase())} autoCapitalize="characters" maxLength={11} />
        </Card>
      ) : null}

      <Card title="Extra details">
        {f.extra.map((x, i) => i === 0 && x.label === SHOP_NO ? <Field key={i} label={SHOP_NO} value={x.value} onChangeText={(value) => extra(i, { value })} maxLength={200} /> : (
          <Pair key={i} a={<Field label="Field name" value={x.label} onChangeText={(label) => extra(i, { label })} maxLength={40} />} b={<Field label="Value" value={x.value} onChangeText={(value) => extra(i, { value })} maxLength={200} />} />
        ))}
        <Button kind="ghost" icon="plus" label="Add a field" onPress={() => set("extra", [...f.extra, { label: "", value: "" }])} />
        <Field label="Notes" value={f.notes} onChangeText={(v) => set("notes", v)} multiline style={{ minHeight: 88, textAlignVertical: "top", paddingTop: 12 }} autoCapitalize="sentences" maxLength={500} />
      </Card>
    </Screen>
  );
}
