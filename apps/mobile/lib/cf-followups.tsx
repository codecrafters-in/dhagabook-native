import { ArchiveFold } from "./archive-list";
import { useAccess } from "./access";
import { useEffect, useMemo, useState } from "react";
import { Linking, View } from "react-native";
import { whatsappLink, type AgeingRow, type FollowupRow, type LeadRow, LEAD_STAGES, type PartyListItem } from "@dhagabook/shared";
import { toArchive } from "./archive-words";
import { api } from "./client";
import { useLoad } from "./hooks";
import { friendlyError } from "./errors";
import { dayOf, inTaskTab, levelOf, mergeAgeing, oldestLabel, overdueOf, reminderText, type TaskTab } from "./cf-logic";
import { addDays } from "./forms";
import { rupees, shortDate, todayIso } from "./format";
import { Paged } from "./list";
import { ConfirmSheet } from "./sheets";
import { DateField, SheetFrame } from "./ui-forms";
import { Actions, Async, Badge, Button, Card, Chips, Empty, Field, Note, Row, Txt, go, t } from "./ui";

const open = (url: string) => { void Linking.openURL(url); };
const when = (iso: string): string => { const d = new Date(iso); const hm = `${String(d.getHours()).padStart(2, "0")}:${String(d.getMinutes()).padStart(2, "0")}`; return dayOf(d) === dayOf(new Date()) ? `Today ${hm}` : `${shortDate(dayOf(d))} ${hm}`; };


/** Collections: customers with overdue bills, a reminder level by how late, last contact and promised date. Same data as web. */
export function Collections({ followups, reload }: { followups: FollowupRow[]; reload: () => void }) {
  const today = todayIso(), { ch } = useAccess();
  const dues = useLoad(async () => {
    const [g, c] = await Promise.all([api.get<AgeingRow[]>("/reports/ageing", { type: "receivable", book: "gst", asOf: today }), ch ? api.get<AgeingRow[]>("/reports/ageing", { type: "receivable", book: "ch", asOf: today }).catch(() => [] as AgeingRow[]) : []]);
    const rows = mergeAgeing([...g, ...c]).filter((r) => overdueOf(r) > 0 && !r.archived);
    const phones: Record<string, string> = {};
    let cursor: string | undefined;
    for (let n = 0; n < 6; n++) {
      const p = await api.get<{ items: PartyListItem[]; nextCursor: string | null }>("/parties", { kind: "customer", hasBalance: "1", cursor, limit: 100 }).catch(() => null);
      if (!p) break;
      p.items.forEach((x) => { phones[x.id] = x.phone; });
      if (!p.nextCursor) break;
      cursor = p.nextCursor;
    }
    const wa = await api.get<{ connected?: boolean }>("/whatsapp/status").then((x) => !!x.connected, () => false);
    return { rows, phones, wa };
  }, [ch]);
  const [q, setQ] = useState(""), [call, setCall] = useState<{ partyId: string; name: string; over: number } | null>(null), [msg, setMsg] = useState(""), [sure, setSure] = useState<{ partyId: string; name: string; over: number } | null>(null);
  const log = async (r: { partyId: string; name: string; over: number }, kind: "call" | "reminder", about: string, promise?: string) => {
    const made = await api.post<{ id?: string }>("/followups", { partyName: r.name, partyId: r.partyId, dueAt: new Date().toISOString(), about, kind, ownerName: "" });
    if (made?.id) await api.patch(`/followups/${made.id}`, { done: true });
    if (promise) await api.post("/followups", { partyName: r.name, partyId: r.partyId, dueAt: new Date(`${promise}T10:00`).toISOString(), about: `Promised to pay, ${rupees(r.over)} overdue`, kind: "reminder", ownerName: "" });
    reload();
  };
  return (
    <>
      <Field value={q} onChangeText={setQ} placeholder="Search customer" returnKeyType="search" />
      {msg ? <Note>{msg}</Note> : null}
      <Async load={dues}>{({ rows, phones, wa }) => {
        const shown = rows.filter((r) => !q.trim() || r.name.toLowerCase().includes(q.trim().toLowerCase())).map((r) => {
          const mine = followups.filter((f) => (f.partyId ? f.partyId === r.partyId : f.partyName === r.name));
          const promises = mine.filter((f) => !f.done && f.kind === "reminder" && f.about.startsWith("Promised to pay"));
          const openP = promises.filter((f) => f.dueAt.slice(0, 10) >= today).sort((a, b) => a.dueAt.localeCompare(b.dueAt))[0];
          const broken = !openP ? promises.find((f) => f.dueAt.slice(0, 10) < today) : undefined;
          const last = mine.filter((f) => f.done).sort((a, b) => b.dueAt.localeCompare(a.dueAt))[0];
          return { ...r, over: overdueOf(r), lv: levelOf(r), openP, broken, last };
        });
        const total = shown.reduce((a, r) => a + r.over, 0);
        if (shown.length === 0) return <Empty title="No overdue payments" hint="Nothing to chase." />;
        return (
          <>
            <View style={{ backgroundColor: t.pay.bg, borderRadius: 16, padding: 14 }}><Txt size={12} weight="600" tone={t.pay.text}>Overdue in total</Txt><Txt size={24} weight="700">{rupees(total)}</Txt><Txt size={12} tone={t.muted}>{shown.length} customer{shown.length === 1 ? "" : "s"} to chase</Txt></View>
            <Paged all={shown} by={[q.trim()]} size={10}>{(page) => page.map((r) => {
              const phone = phones[r.partyId];
              const text = reminderText(r.name, r.over, oldestLabel(r), rupees);
              return (
                <Card key={r.partyId}>
                  <Row first title={r.name} sub={`${oldestLabel(r)} · Level ${r.lv}`} right={rupees(r.over)} onPress={() => go(`/party/${r.partyId}`)} />
                  <View style={{ flexDirection: "row", gap: 6, flexWrap: "wrap" }}>
                    {r.openP ? <Badge tone="good" label={`Promised ${shortDate(r.openP.dueAt.slice(0, 10))}`} /> : r.broken ? <Badge tone="warn" label={`Promise broken ${shortDate(r.broken.dueAt.slice(0, 10))}`} /> : <Badge tone="warn" label="Needs action" />}
                  </View>
                  <Txt size={12} tone={t.muted}>{r.last ? `Last: ${shortDate(r.last.dueAt.slice(0, 10))}, ${r.last.about}` : "Not contacted"}{phone ? ` · ${phone}` : " · No phone saved"}</Txt>
                  <Actions>
                    {phone ? <Button kind="ghost" label="Call" onPress={() => open(`tel:${phone}`)} /> : <View />}
                    {phone ? <Button kind="ghost" label="WhatsApp" onPress={() => { if (wa) setSure(r); else { open(whatsappLink(phone, text)); void log(r, "reminder", "Opened WhatsApp to remind them (not confirmed as sent)").catch(() => undefined); } }} /> : <View />}
                    <Button label="Log call" onPress={() => setCall(r)} />
                  </Actions>
                </Card>
              );
            })}</Paged>
          </>
        );
      }}</Async>
      <CallLog row={call} onClose={() => setCall(null)} onSave={async (note, promise) => { if (call) { await log(call, "call", note || `Called, ${rupees(call.over)} overdue`, promise); setMsg(`Call with ${call.name} saved.`); } }} />
      <ConfirmSheet visible={!!sure} danger={false} title="Send reminder on WhatsApp?" message={sure ? `A payment reminder for ${rupees(sure.over)} goes to ${sure.name} from your WhatsApp Business number.` : undefined} confirmLabel="Send reminder"
        onConfirm={async () => {
          if (!sure) return;
          const x = await api.post<{ sent: boolean; error?: string }>("/whatsapp/payment-reminder", { partyId: sure.partyId, amount: sure.over, dueText: shortDate(todayIso(), true) });
          if (!x.sent) throw new Error(x.error ?? "Could not send the reminder.");
          await log(sure, "reminder", "WhatsApp reminder sent from the business number"); setMsg(`Reminder sent to ${sure.name}.`);
        }} onClose={() => setSure(null)} />
    </>
  );
}

function CallLog({ row, onClose, onSave }: { row: { name: string; over: number } | null; onClose: () => void; onSave: (note: string, promise?: string) => Promise<void> }) {
  const [note, setNote] = useState(""), [promise, setPromise] = useState(""), [busy, setBusy] = useState(false), [error, setError] = useState("");
  useEffect(() => { if (row) { setNote(""); setPromise(""); setError(""); } }, [row?.name]);
  return (
    <SheetFrame visible={!!row} title={`Call with ${row?.name ?? ""}`} onClose={onClose}>
      <Txt tone={t.muted}>{rupees(row?.over ?? 0)} is overdue. Write what they said and the date they promised to pay.</Txt>
      <Field label="What they said" value={note} onChangeText={setNote} placeholder="Will pay after the market opens" maxLength={200} />
      <DateField label="Promised to pay on (optional)" value={promise} onChange={setPromise} quick={[1, 3, 7, 15]} optional />
      <Chips<string> value="" onChange={(v) => setPromise(addDays(todayIso(), Number(v)))} items={[{ value: "1", label: "Tomorrow" }, { value: "3", label: "+3 days" }, { value: "7", label: "+7 days" }]} />
      {error ? <Note bad>{error}</Note> : null}
      <Button label="Save call" busy={busy} onPress={() => {
        if (promise && !/^\d{4}-\d{2}-\d{2}$/.test(promise)) return setError("Use the date as yyyy-mm-dd.");
        setBusy(true); setError("");
        void onSave(note.trim(), promise || undefined).then(onClose, (x) => setError(friendlyError(x))).finally(() => setBusy(false));
      }} />
    </SheetFrame>
  );
}

/** Tasks: calls and reminders set by hand, in Today / This week / Overdue / Done. */
export function Tasks({ followups, reload }: { followups: FollowupRow[]; reload: () => void }) {
  const [tab, setTab] = useState<TaskTab>("today"), [q, setQ] = useState(""), [del, setDel] = useState<FollowupRow | null>(null), [err, setErr] = useState("");
  const now = new Date();
  const count = (x: TaskTab) => followups.filter((r) => inTaskTab(r, x, now)).length;
  const shown = useMemo(() => followups.filter((r) => inTaskTab(r, tab, new Date()) && (!q.trim() || `${r.partyName} ${r.about}`.toLowerCase().includes(q.trim().toLowerCase()))).sort((a, b) => (tab === "done" ? b.dueAt.localeCompare(a.dueAt) : a.dueAt.localeCompare(b.dueAt))), [followups, tab, q]);
  const set = (r: FollowupRow, done: boolean) => api.patch(`/followups/${r.id}`, { done }).then(reload, (x) => setErr(friendlyError(x)));
  return (
    <>
      <Chips<TaskTab> value={tab} onChange={setTab} items={[{ value: "today", label: `Today ${count("today")}` }, { value: "week", label: `This week ${count("week")}` }, { value: "overdue", label: `Overdue ${count("overdue")}` }, { value: "done", label: "Done" }]} />
      <Field value={q} onChangeText={setQ} placeholder="Search party or about" returnKeyType="search" />
      {err ? <Note bad>{err}</Note> : null}
      {shown.length === 0 ? <Empty title="Nothing due here" action={{ label: "Add follow-up", href: "/followups/new" }} /> : (
        <Paged all={shown} by={[tab, q.trim()]} size={10}>{(page) => <Card>
          {page.map((r, i) => (
            <View key={r.id}>
              <Row first={i === 0} title={r.partyName} sub={`${when(r.dueAt)}${r.about ? ` · ${r.about}` : ""}${r.ownerName ? ` · ${r.ownerName}` : ""}`} right={<Badge label={r.kind === "reminder" ? "Reminder" : "Call"} tone="muted" />} onPress={() => go(`/followups/new?id=${r.id}`)} />
              <Actions>
                <Button kind="ghost" label={r.done ? "Reopen" : "Mark done"} onPress={() => void set(r, !r.done)} />
                <Button kind="ghost" label="Delete" onPress={() => setDel(r)} />
              </Actions>
            </View>
          ))}
        </Card>}</Paged>
      )}
      <ArchiveFold kinds="followup" onChange={reload} />
      <ConfirmSheet visible={!!del} title="Delete this follow-up?" message={del ? `${del.partyName}: ${del.about || "follow-up"}. ${toArchive()}` : undefined} confirmLabel="Delete"
        onConfirm={async () => { if (del) { await api.del(`/followups/${del.id}`); reload(); } }} onClose={() => setDel(null)} />
    </>
  );
}

const STAGE_LABEL = { new: "New", contacted: "Contacted", quote: "Estimate sent", won: "Won", lost: "Lost" } as const;
const STAGE_TONE = { new: "muted", contacted: "warn", quote: "muted", won: "good", lost: "muted" } as const;

/** Enquiries (leads): list with stage chips, call, WhatsApp, add and edit. */
export function Enquiries() {
  const load = useLoad(() => api.get<LeadRow[]>("/leads"));
  const [stage, setStage] = useState<"open" | "won" | "lost" | "all">("open"), [q, setQ] = useState(""), [edit, setEdit] = useState<LeadRow | "new" | null>(null), [msg, setMsg] = useState("");
  const makeCustomer = async (r: LeadRow) => {
    try { await api.post("/parties", { name: r.name, kinds: ["customer"], phone: r.phone }); await api.patch(`/leads/${r.id}`, { stage: "won" }); setMsg(`${r.name} is now a customer.`); load.reload(); } catch (x) { setMsg(friendlyError(x)); }
  };
  return (
    <>
      <Actions><Button label="Add enquiry" onPress={() => setEdit("new")} /></Actions>
      <Chips value={stage} onChange={setStage} items={[{ value: "open", label: "Open" }, { value: "won", label: "Won" }, { value: "lost", label: "Lost" }, { value: "all", label: "All" }]} />
      <Field value={q} onChangeText={setQ} placeholder="Search name or phone" returnKeyType="search" />
      {msg ? <Note>{msg}</Note> : null}
      <Async load={load}>{(all) => {
        const shown = all.filter((r) => (stage === "all" || (stage === "open" ? r.stage !== "won" && r.stage !== "lost" : r.stage === stage)) && (!q.trim() || `${r.name} ${r.phone}`.toLowerCase().includes(q.trim().toLowerCase())));
        return shown.length === 0 ? <Empty title="No enquiries here yet" /> : (
          <Paged all={shown} by={[stage, q.trim()]} size={10}>{(page) => <Card>{page.map((r, i) => (
            <View key={r.id}>
              <Row first={i === 0} title={r.name} sub={[r.phone, r.source, r.interest].filter(Boolean).join(" · ")} right={<Badge label={STAGE_LABEL[r.stage]} tone={STAGE_TONE[r.stage]} />} onPress={() => setEdit(r)} />
              {r.phone.trim() ? <Actions><Button kind="ghost" label="Call" onPress={() => open(`tel:${r.phone.trim()}`)} /><Button kind="ghost" label="WhatsApp" onPress={() => open(whatsappLink(r.phone.trim(), `Hello ${r.name}`.trim()))} /></Actions> : null}
              {r.stage !== "won" && r.stage !== "lost" ? <Button kind="ghost" label="Make customer" onPress={() => void makeCustomer(r)} /> : null}
            </View>
          ))}</Card>}</Paged>
        );
      }}</Async>
      <ArchiveFold kinds="lead" onChange={load.reload} />
      <LeadSheet row={edit} onClose={() => setEdit(null)} onSaved={load.reload} />
    </>
  );
}

function LeadSheet({ row, onClose, onSaved }: { row: LeadRow | "new" | null; onClose: () => void; onSaved: () => void }) {
  const cur = row && row !== "new" ? row : null;
  const [f, setF] = useState({ name: "", phone: "", source: "", interest: "", stage: "new" as LeadRow["stage"], ownerName: "", note: "" });
  const [busy, setBusy] = useState(false), [error, setError] = useState(""), [del, setDel] = useState(false);
  useEffect(() => { if (row) { setF({ name: cur?.name ?? "", phone: cur?.phone ?? "", source: cur?.source ?? "", interest: cur?.interest ?? "", stage: cur?.stage ?? "new", ownerName: cur?.ownerName ?? "", note: cur?.note ?? "" }); setError(""); } }, [row === "new" ? "new" : cur?.id, !!row]);
  async function save() {
    if (!f.name.trim()) return setError("Enter a name.");
    setBusy(true); setError("");
    try { if (cur) await api.patch(`/leads/${cur.id}`, f); else await api.post("/leads", f); onSaved(); onClose(); } catch (x) { setError(friendlyError(x)); } finally { setBusy(false); }
  }
  const set = (k: keyof typeof f) => (v: string) => setF({ ...f, [k]: v });
  return (
    <SheetFrame visible={!!row} title={cur ? `Edit ${cur.name}` : "Add enquiry"} onClose={onClose}>
      <Field label="Name" value={f.name} onChangeText={set("name")} autoCapitalize="words" maxLength={120} />
      <Field label="Phone" value={f.phone} onChangeText={set("phone")} keyboardType="phone-pad" maxLength={20} />
      <Txt size={13} weight="600" tone={t.muted}>Stage</Txt>
      <Chips value={f.stage} onChange={(v) => setF({ ...f, stage: v })} items={LEAD_STAGES.map((x) => ({ value: x, label: STAGE_LABEL[x] }))} />
      <Field label="Source" value={f.source} onChangeText={set("source")} placeholder="Cash sale, Instagram, Agent" maxLength={60} />
      <Field label="Interested in" value={f.interest} onChangeText={set("interest")} maxLength={120} />
      <Field label="Owner" value={f.ownerName} onChangeText={set("ownerName")} maxLength={60} />
      <Field label="Note" value={f.note} onChangeText={set("note")} maxLength={300} />
      {error ? <Note bad>{error}</Note> : null}
      <Button label="Save" onPress={() => void save()} busy={busy} />
      {cur ? <Button kind="danger" label="Delete enquiry" onPress={() => setDel(true)} /> : null}
      <ConfirmSheet visible={del} title={`Delete ${cur?.name ?? ""}?`} message={toArchive("Its follow-ups stay.")} confirmLabel="Delete" onConfirm={async () => { if (cur) { await api.del(`/leads/${cur.id}`); onSaved(); onClose(); } }} onClose={() => setDel(false)} />
    </SheetFrame>
  );
}
