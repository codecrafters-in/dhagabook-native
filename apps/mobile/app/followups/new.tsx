import { useEffect, useState } from "react";
import { router, useLocalSearchParams } from "expo-router";
import type { FollowupRow, LeadRow } from "@dhagabook/shared";
import { api } from "../../lib/client";
import { friendlyError } from "../../lib/errors";
import { useLoad } from "../../lib/hooks";
import { dueToIso, isoToLocal } from "../../lib/cf-logic";
import { todayIso } from "../../lib/format";
import { PartyDropdown } from "../../lib/sales-party-picker";
import { DateField, Select } from "../../lib/ui-forms";
import { Async, Button, Card, Chips, Field, Note, Screen, Txt, t } from "../../lib/ui";

const TIMES = ["09:00", "10:00", "11:00", "12:00", "14:00", "16:00", "17:00", "18:00", "19:00"];
const clock = (v: string) => { const h = Number(v.slice(0, 2)); return `${h % 12 || 12}${v.slice(3) === "00" ? "" : `:${v.slice(3)}`} ${h < 12 ? "am" : "pm"}`; };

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
    if (!iso) return setError("Choose the day and time.");
    setBusy(true); setError("");
    const body = { partyName: name.trim(), partyId: party?.id ?? null, leadId: leadId || null, dueAt: iso, about: about.trim(), ownerName: owner.trim(), kind };
    try { if (row) await api.patch(`/followups/${row.id}`, body); else await api.post("/followups", body); router.replace("/followups?tab=tasks"); } catch (x) { setError(friendlyError(x)); setBusy(false); }
  }
  return (
    <>
      <PartyDropdown kind="customer" label="Party" none="No party, type a name" value={party} onChange={setParty} />
      {!party ? <Field label="Or type a name" value={name} onChangeText={setName} autoCapitalize="words" placeholder="Customer or lead name" /> : null}
      {leads.length > 0 ? <Select label="Lead" value={leadId} options={leads.map((l) => ({ value: l.id, label: l.name, sub: l.phone }))} onChange={(v) => { setLeadId(v); const l = leads.find((x) => x.id === v); if (l && !name.trim()) setName(l.name); }} allowEmpty emptyLabel="Not a lead" placeholder="Not a lead" /> : null}
      <Card>
        <DateField label="Day" value={due.slice(0, 10)} onChange={(v) => setDue(`${v}T${due.slice(11, 16) || "10:00"}`)} quick={[0, 1, 3, 7]} />
        <Txt size={13} weight="600" tone={t.muted}>Time</Txt>
        <Chips<string> value={due.slice(11, 16)} onChange={(v) => setDue(`${due.slice(0, 10) || todayIso()}T${v}`)} items={[...new Set([due.slice(11, 16), ...TIMES])].filter(Boolean).sort().map((v) => ({ value: v, label: clock(v) }))} />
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
