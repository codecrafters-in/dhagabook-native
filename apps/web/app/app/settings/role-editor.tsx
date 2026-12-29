"use client";
import { useState } from "react";
import { ACCESS_ROLES, LEVEL_LABEL, LEVELS, neededBy, readyAccess, ROLE_AREAS, ROLE_LABEL, withNeeds, type Level, type RoleAccess, type TeamRole } from "@dhagabook/shared";
import { Btn, Card, Input, PageHead, Sel } from "../../components/ds";
import { useSession } from "../session";
import { sx } from "./api";
import { errText } from "./ui";

/** Make or change a role of your own: a name, and how much it may do in each part of the app. */
export function RoleEditor({ role, onClose, onSaved }: { role?: TeamRole; onClose: () => void; onSaved: () => void }) {
  const s = useSession();
  const [name, setName] = useState(role?.name ?? ""), [access, setAccess] = useState<RoleAccess>(role?.access ?? {}), [from, setFrom] = useState("");
  const [err, setErr] = useState<string>(), [busy, setBusy] = useState(false);
  const need = neededBy(access), some = Object.keys(access).length > 0;
  const save = async () => {
    if (!name.trim()) return setErr("Enter a name for the role.");
    if (!some) return setErr("Choose at least one part this role can open.");
    setBusy(true); setErr(undefined);
    try { await sx.saveRole(s.team.id, role?.id, { name: name.trim(), access: withNeeds(access) }); onSaved(); } catch (e) { setErr(errText(e)); setBusy(false); }
  };
  return (
    <form style={{ display: "grid", gap: 16 }} onSubmit={(e) => { e.preventDefault(); if (!busy) void save(); }}>
      <PageHead title={role ? `Edit ${role.name}` : "New role"} sub="Choose what people with this role can open and do." crumbs={[{ href: "/app/settings", label: "Settings" }]}>
        <Btn kind="secondary" onClick={onClose}>Cancel</Btn><Btn type="submit" busy={busy}>Save role</Btn>
      </PageHead>
      {err && <p className="set-err" role="alert">{err}</p>}
      <Card>
        <div className="fgrid c3">
          <Input label="Role name" autoFocus value={name} maxLength={40} placeholder="Cashier, Shop helper" onChange={(e) => setName(e.target.value)} />
          <Sel label="Start from (optional)" value={from} hint="Fills the list below. Change what you like." onChange={(e) => { const v = e.target.value; setFrom(v); if (v) setAccess(readyAccess(v)); }}><option value="">Nothing chosen</option>{ACCESS_ROLES.filter((r) => r !== "employee").map((r) => <option key={r} value={r}>{ROLE_LABEL[r]}</option>)}</Sel>
        </div>
        <ul className="roles-list roles-edit">
          {ROLE_AREAS.map(({ module: m, area }) => (
            <li key={m}>
              <span>{area}{need[m] && !access[m] && <small className="sub"> Opens for viewing: {need[m]} needs it</small>}</span>
              <Sel aria-label={area} value={access[m] ?? (need[m] ? "view" : "")} onChange={(e) => { const next = { ...access }; if (e.target.value) next[m] = e.target.value as Level; else delete next[m]; setAccess(next); }}>
                {!need[m] && <option value="">No access</option>}{LEVELS.map((l) => <option key={l} value={l}>{LEVEL_LABEL[l]}</option>)}
              </Sel>
            </li>
          ))}
        </ul>
      </Card>
      <p className="sub">Full also allows deleting and cancelling. Users and roles always stay with you and your managers.{role?.people ? ` Changes apply at once to the ${role.people === 1 ? "1 person" : `${role.people} people`} with this role.` : ""}</p>
    </form>
  );
}
