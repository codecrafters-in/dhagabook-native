import { useState } from "react";
import { ACCESS_ROLES, accessText, LEVEL_LABEL, LEVELS, neededBy, readyAccess, ROLE_AREAS, ROLE_LABEL, ROLE_MATRIX, ROLE_MATRIX_ROLES, withNeeds, type RoleAccess, type TeamRole } from "@dhagabook/shared";
import { useAccess } from "./access";
import { api } from "./client";
import { friendlyError } from "./errors";
import { useLoad } from "./hooks";
import { AddButton } from "./list";
import { Intro } from "./settings-ui";
import { ConfirmSheet } from "./sheets";
import { Async, Badge, Button, Card, Field, Note, Row, Screen } from "./ui";
import { Select, SheetFrame } from "./ui-forms";

const many = (n: number) => (n === 1 ? "1 person" : `${n} people`);

/** Roles: the ones you made (add, change, delete), and what each ready-made one can do. */
export function RolesSection({ title }: { title: string }) {
  const me = useAccess(), owner = me.role === "owner", mayAdd = me.can("team", "create"), load = useLoad(() => api.get<TeamRole[]>("/roles"));
  const [edit, setEdit] = useState<TeamRole | "new" | null>(null), [gone, setGone] = useState<TeamRole | null>(null);
  const [role, setRole] = useState<string>(ROLE_MATRIX_ROLES[0]!), i = Math.max(0, ROLE_MATRIX_ROLES.findIndex((r) => r === role));
  return (
    <Screen title={title} back="/settings" refresh={load} right={mayAdd ? <AddButton label="Add role" onPress={() => setEdit("new")} /> : undefined}>
      <Intro>What each role can see and do. Give a role when you add an employee or a user.</Intro>
      <Async load={load}>{(own) => (
        <Card title="Your own roles">
          {own.length === 0 ? <Note>{mayAdd ? "None yet. Press Add at the top to make a role such as Cashier and choose what it can open." : "None yet. The owner or a manager can add one."}</Note> : own.map((r, k) => <Row key={r.id} first={k === 0} title={r.name} sub={accessText(r.access)} right={many(r.people)} onPress={owner || (mayAdd && r.people === 0) ? () => setEdit(r) : undefined} />)}
          {mayAdd && !owner && own.some((r) => r.people > 0) ? <Note>Only the owner can change a role that someone has.</Note> : null}
        </Card>
      )}</Async>
      <Select label="Ready-made roles" value={role} onChange={(v) => v && setRole(v)} options={ROLE_MATRIX_ROLES.map((r) => ({ value: r, label: ROLE_LABEL[r] }))} />
      <Card title={`What ${ROLE_LABEL[ROLE_MATRIX_ROLES[i]!]} can do`}>{ROLE_MATRIX.map((r, k) => { const x = r.access[i] ?? "No access"; return <Row key={r.area} first={k === 0} title={r.area} right={<Badge label={x} tone={x === "No access" ? "muted" : x === "View" ? "warn" : "good"} />} />; })}</Card>
      {edit ? <RoleSheet key={edit === "new" ? "new" : edit.id} role={edit === "new" ? undefined : edit} onClose={() => setEdit(null)} onDone={() => { setEdit(null); load.reload(); }} onDelete={(r) => { setEdit(null); setGone(r); }} /> : null}
      <ConfirmSheet visible={!!gone} title={`Delete ${gone?.name ?? ""}?`} message={gone?.people ? "People still have this role. Give them another role first." : "Nobody has this role now, so nobody loses access."} confirmLabel="Delete" onConfirm={async () => { if (gone) await api.del(`/roles/${gone.id}`); load.reload(); }} onClose={() => setGone(null)} />
    </Screen>
  );
}

function RoleSheet({ role, onClose, onDone, onDelete }: { role?: TeamRole; onClose: () => void; onDone: () => void; onDelete: (r: TeamRole) => void }) {
  const [name, setName] = useState(role?.name ?? ""), [access, setAccess] = useState<RoleAccess>(role?.access ?? {}), [from, setFrom] = useState("");
  const [err, setErr] = useState(""), [busy, setBusy] = useState(false), need = neededBy(access);
  async function save() {
    if (!name.trim()) return setErr("Enter a name for the role.");
    if (!Object.keys(access).length) return setErr("Choose at least one part this role can open.");
    setBusy(true); setErr("");
    const body = { name: name.trim(), access: withNeeds(access) };
    try { await (role ? api.put(`/roles/${role.id}`, body) : api.post("/roles", body)); onDone(); } catch (x) { setErr(friendlyError(x)); } finally { setBusy(false); }
  }
  return (
    <SheetFrame visible title={role ? `Edit ${role.name}` : "New role"} onClose={onClose}>
      <Field label="Role name" value={name} onChangeText={setName} placeholder="Cashier, Shop helper" autoCapitalize="words" maxLength={40} />
      <Select label="Start from (optional)" value={from} placeholder="Nothing chosen" onChange={(v) => { setFrom(v); if (v) setAccess(readyAccess(v)); }} options={ACCESS_ROLES.filter((r) => r !== "employee").map((r) => ({ value: r as string, label: ROLE_LABEL[r] }))} />
      {ROLE_AREAS.map(({ module: m, area }) => (
        <Select key={m} label={need[m] && !access[m] ? `${area} (${need[m]} needs it)` : area} value={access[m] ?? (need[m] ? "view" : "")} allowEmpty={!need[m]} emptyLabel="No access" placeholder="No access"
          onChange={(v) => { const next = { ...access }; if (v) next[m] = v; else delete next[m]; setAccess(next); }} options={LEVELS.map((l) => ({ value: l, label: LEVEL_LABEL[l], sub: l === "full" ? "Also delete and cancel" : undefined }))} />
      ))}
      <Note>Users and roles always stay with you and your managers.{role?.people ? ` Changes apply at once to the ${many(role.people)} with this role.` : ""}</Note>
      {err ? <Note bad>{err}</Note> : null}
      <Button label="Save role" onPress={() => void save()} busy={busy} />
      {role ? <Button kind="danger" label="Delete role" onPress={() => onDelete(role)} /> : null}
    </SheetFrame>
  );
}
