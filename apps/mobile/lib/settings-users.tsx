import { useState } from "react";
import { Share } from "react-native";
import { roleChoices, roleTitle, type MasterItem, type TeamRole, type TeamUser } from "@dhagabook/shared";
import { api } from "./client";
import { friendlyError } from "./errors";
import { useLoad } from "./hooks";
import { ConfirmSheet } from "./sheets";
import { digits } from "./forms";
import { Intro } from "./settings-ui";
import { Select, SheetFrame } from "./ui-forms";
import { Async, Badge, Button, Card, Field, Note, Row, Txt } from "./ui";
import { Linking } from "react-native";

/** Users: who can sign in to this team. List, invite, change role, remove. */
export function UsersSection() {
  const data = useLoad(async () => {
    const me = await api.me();
    const [users, teams, own] = await Promise.all([api.get<TeamUser[]>("/users"), api.teams(), api.get<TeamRole[]>("/roles").catch(() => [] as TeamRole[])]);
    return { users, own, me, role: teams.find((x) => x.id === me.teamId)?.role ?? "", team: teams.find((x) => x.id === me.teamId)?.name ?? "" };
  });
  const [sel, setSel] = useState<TeamUser | null>(null);
  const [adding, setAdding] = useState(false);
  const [gone, setGone] = useState<TeamUser | null>(null);
  const [sent, setSent] = useState<{ name: string; phone: string; email: string; link: string; mailed: boolean } | null>(null);
  const [err, setErr] = useState("");
  async function act(fn: () => Promise<unknown>) { setErr(""); try { await fn(); data.reload(); } catch (x) { setErr(friendlyError(x)); } }
  return (
    <Async load={data}>{({ users, own, me, role, team }) => {
      const owner = role === "owner";
      const manage = owner || role === "manager";
      return (
        <>
          <Intro>People who can sign in to {team}. Tap one to change their role.</Intro>
          {manage || role === "accountant" ? <Button label="Add user" onPress={() => setAdding(true)} /> : null}
          {err ? <Note bad>{err}</Note> : null}
          <Card>{users.map((u, i) => (
            <Row key={`${u.kind}${u.id}${i}`} first={i === 0} title={`${u.name}${u.id === me.userId ? " (you)" : ""}`} sub={`${u.email}${u.phone ? ` · ${u.phone}` : ""}${u.godown ? ` · ${u.godown}` : ""}`}
              right={<><Txt size={13} weight="600">{roleTitle(u.role, u.roleName)}</Txt><Badge label={u.status} tone={u.status === "Active" ? "good" : "warn"} /></>} onPress={() => setSel(u)} />
          ))}</Card>
          <Card><Row first title="Roles and access" sub="What each role can do" href="/settings?section=roles" /></Card>
          <SheetFrame visible={!!sel} title={sel?.name ?? ""} onClose={() => setSel(null)}>
            {sel ? (
              <>
                <Note>{sel.email} · {sel.status}</Note>
                {owner && sel.kind === "member" && sel.role !== "owner" && sel.id !== me.userId ? (
                  <Select label="Role" value={sel.role} onChange={(r) => { const u = sel; setSel(null); if (r) void act(() => api.patch(`/members/${u.id}`, { role: r })); }} options={roleChoices(own).map((c) => ({ value: c.value, label: c.label, sub: c.info }))} />
                ) : <Note>Role: {roleTitle(sel.role, sel.roleName)}</Note>}
                {manage && sel.kind === "invite" ? <Button kind="ghost" label="Cancel invite" onPress={() => { const u = sel; setSel(null); void act(() => api.del(`/invites/${u.id}`)); }} /> : null}
                {manage && sel.kind === "member" && sel.role !== "owner" && sel.id !== me.userId ? <Button kind="danger" label="Remove from team" onPress={() => { setGone(sel); setSel(null); }} /> : null}
                {sel.id === me.userId && !owner ? <Button kind="danger" label="Leave team" onPress={() => { setSel(null); void act(() => api.post("/leave")); }} /> : null}
              </>
            ) : null}
          </SheetFrame>
          <ConfirmSheet visible={!!gone} title={`Remove ${gone?.name ?? ""}?`} message={`${gone?.name ?? "They"} will no longer be able to sign in to ${team}. Their past work stays in the books.`} confirmLabel="Remove" onConfirm={async () => { if (gone) await api.del(`/members/${gone.id}`); data.reload(); }} onClose={() => setGone(null)} />
          <InviteSheet team={team} own={own} visible={adding} onClose={() => setAdding(false)} onDone={(s) => { setAdding(false); setSent(s); data.reload(); }} />
          <SheetFrame visible={!!sent} title="Invite ready" onClose={() => setSent(null)}>
            {sent ? (
              <>
                <Note>{sent.mailed ? `An email with the invite was sent to ${sent.email}.` : `No email was sent: email sending is not switched on for this server. Send ${sent.name} this link yourself.`}</Note>
                <Txt size={12}>{sent.link}</Txt>
                <Button label="Share link" onPress={() => void Share.share({ message: `Hello ${sent.name}, you are invited to join ${team} on Dhagabook. Sign in with ${sent.email} and open: ${sent.link}` })} />
                {sent.phone ? <Button kind="ghost" label="Send on WhatsApp" onPress={() => void Linking.openURL(`https://wa.me/${digits(sent.phone).length === 10 ? "91" : ""}${digits(sent.phone)}?text=${encodeURIComponent(`Hello ${sent.name}, you are invited to join ${team} on Dhagabook. Sign in with ${sent.email} and open: ${sent.link}`)}`)} /> : null}
                <Note>The link works only for {sent.email}, once, for 7 days.</Note>
              </>
            ) : null}
          </SheetFrame>
        </>
      );
    }}</Async>
  );
}

function InviteSheet({ team, own, visible, onClose, onDone }: { team: string; own: TeamRole[]; visible: boolean; onClose: () => void; onDone: (s: { name: string; phone: string; email: string; link: string; mailed: boolean }) => void }) {
  const gd = useLoad(() => (visible ? api.get<MasterItem[]>("/masters/godowns") : Promise.resolve([] as MasterItem[])), [visible]);
  const [f, setF] = useState({ name: "", email: "", phone: "", role: "salesperson", godownId: "" });
  const [err, setErr] = useState("");
  const [busy, setBusy] = useState(false);
  async function send() {
    if (!f.name.trim() || !f.email.trim()) return setErr("Enter the name and email.");
    setBusy(true); setErr("");
    try { const r = await api.post<{ link: string; mailed: boolean }>("/users", { ...f, name: f.name.trim(), email: f.email.trim(), godownId: f.godownId || null }); onDone({ name: f.name, phone: f.phone, email: f.email.trim(), link: r.link, mailed: r.mailed }); setF({ name: "", email: "", phone: "", role: "salesperson", godownId: "" }); } catch (x) { setErr(friendlyError(x)); } finally { setBusy(false); }
  }
  return (
    <SheetFrame visible={visible} title="Add user" onClose={onClose}>
      <Field label="Name" value={f.name} onChangeText={(name) => setF({ ...f, name })} placeholder="Meena Joshi" autoCapitalize="words" />
      <Field label="Mobile number" value={f.phone} onChangeText={(phone) => setF({ ...f, phone })} keyboardType="phone-pad" placeholder="+91 98XXX XXXXX" />
      <Field label="Email" value={f.email} onChangeText={(email) => setF({ ...f, email })} keyboardType="email-address" placeholder="meena@example.com" />
      <Select label="Role" value={f.role} onChange={(role) => setF({ ...f, role: role || "salesperson" })} options={roleChoices(own).filter((c) => c.value !== "employee").map((c) => ({ value: c.value, label: c.label, sub: c.info }))} />
      <Select label="Godown access" value={f.godownId} onChange={(godownId) => setF({ ...f, godownId })} allowEmpty emptyLabel="All" placeholder="All" options={(gd.data ?? []).map((g) => ({ value: g.id, label: g.name }))} />
      <Note>The user gets an email invite to join {team}. No password to remember.</Note>
      {err ? <Note bad>{err}</Note> : null}
      <Button label="Send invite" onPress={() => void send()} busy={busy} />
    </SheetFrame>
  );
}
