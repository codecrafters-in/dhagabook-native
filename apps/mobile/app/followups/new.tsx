import { useEffect, useState } from "react";
import { router, useLocalSearchParams } from "expo-router";
import type { FollowupRow, LeadRow } from "@dhagabook/shared";
import { api } from "../../lib/client";
import { friendlyError } from "../../lib/errors";
import { useLoad } from "../../lib/hooks";
import { dueToIso, isoToLocal } from "../../lib/cf-logic";
import { addDays } from "../../lib/forms";
import { todayIso } from "../../lib/format";
import { PartyPicker } from "../../lib/party-picker";
import { Select } from "../../lib/ui-forms";
import { Async, Button, Card, Chips, Field, Note, Screen, Txt, t } from "../../lib/ui";

/** Add a follow-up task (a call or a payment reminder), or edit one with ?id=. Same fields as web. */
export default function NewFollowup() {
  const { id } = useLocalSearchParams<{ id?: string }>();
  const load = useLoad(async () => ({ row: id ? (await api.get<FollowupRow[]>("/followups")).find((x) => x.id === id) ?? null : null, leads: await api.get<LeadRow[]>("/leads").catch(() => [] as LeadRow[]) }), [id]);
  return (
    <Screen title={id ? "Edit follow-up" : "Add follow-up"} back="/followups">
      <Async load={load}>{({ row, leads }) => <Form row={row} leads={leads} />}</Async>
    </Screen>
  );
}

function Form({ row, leads }: { row: FollowupRow | null; leads: LeadRow[] }) {
  const [party, setParty] = useState<{ id: string; name: string } | null>(row?.partyId ? { id: row.partyId, name: row.partyName } : null);
  const [name, setName] = useState(row?.partyName ?? ""), [leadId, setLeadId] = useState(row?.leadId ?? "");
  const [due, setDue] = useState(isoToLocal(row?.dueAt)), [kind, setKind] = useState<"call" | "reminder">(row?.kind ?? "call");
  const [about, setAbout] = useState(row?.about ?? ""), [owner, setOwner] = useState(row?.ownerName ?? "");
  const [busy, setBusy] = useState(false), [error, setError] = useState("");
  useEffect(() => { if (party) setName(party.name); }, [party?.id]);
  async function save() {
    const iso = dueToIso(due);
    if (!name.trim()) return setError("Choose a party or type a name.");
    if (!iso) return setError("Write the time as yyyy-mm-dd hh:mm, like 2026-12-15 10:30.");
    setBusy(true); setError("");
    const body = { partyName: name.trim(), partyId: party?.id ?? null, leadId: leadId || null, dueAt: iso, about: about.trim(), ownerName: owner.trim(), kind };
    try { if (row) await api.patch(`/followups/${row.id}`, body); else await api.post("/followups", body); router.replace("/followups?tab=tasks"); } catch (x) { setError(friendlyError(x)); setBusy(false); }
  }
  return (
    <>
      <PartyPicker kind="customer" title="Party" value={party} onChange={setParty} />
      {!party ? <Field label="Or type a name" value={name} onChangeText={setName} autoCapitalize="words" placeholder="Customer or lead name" /> : null}
      {leads.length > 0 ? <Select label="Lead" value={leadId} options={leads.map((l) => ({ value: l.id, label: l.name, sub: l.phone }))} onChange={(v) => { setLeadId(v); const l = leads.find((x) => x.id === v); if (l && !name.trim()) setName(l.name); }} allowEmpty emptyLabel="Not a lead" placeholder="Not a lead" /> : null}
      <Card>
        <Field label="When (yyyy-mm-dd hh:mm)" value={due} onChangeText={setDue} placeholder="2026-12-15 10:30" keyboardType="numbers-and-punctuation" />
        <Chips<string> value="" onChange={(v) => setDue(`${addDays(todayIso(), Number(v))}${due.includes("T") ? `T${due.split("T")[1]}` : "T10:00"}`)} items={[{ value: "0", label: "Today" }, { value: "1", label: "Tomorrow" }, { value: "3", label: "+3 days" }, { value: "7", label: "+7 days" }]} />
        <Txt size={13} weight="600" tone={t.muted}>Type</Txt>
        <Chips value={kind} onChange={setKind} items={[{ value: "call", label: "Call" }, { value: "reminder", label: "Payment reminder" }]} />
        <Field label="About" value={about} onChangeText={setAbout} maxLength={200} autoCapitalize="sentences" />
        <Field label="Owner" value={owner} onChangeText={setOwner} maxLength={60} placeholder="You" autoCapitalize="words" />
      </Card>
      {error ? <Note bad>{error}</Note> : null}
      <Button label="Save follow-up" onPress={() => void save()} busy={busy} />
    </>
  );
}
