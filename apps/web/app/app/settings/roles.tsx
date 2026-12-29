"use client";
import { useCallback, useEffect, useState } from "react";
import { accessText, ROLE_LABEL, ROLE_MATRIX, ROLE_MATRIX_ROLES, type Access, type TeamRole } from "@dhagabook/shared";
import { Btn, Card, Chip, PageHead, Sel, Tbl } from "../../components/ds";
import { useSession } from "../session";
import { sx } from "./api";
import { RoleEditor } from "./role-editor";
import { errText, Modal } from "./ui";

const TONE: Record<Access, "green" | "yellow" | "blue" | "grey"> = { Full: "green", "Add and edit": "green", "Add only": "yellow", View: "blue", "No access": "grey" };

export function Roles() {
  // On a phone the full matrix is too wide: one role at a time, picked on top. On a desktop the whole table shows.
  const [role, setRole] = useState<(typeof ROLE_MATRIX_ROLES)[number]>(ROLE_MATRIX_ROLES[0]!);
  const idx = Math.max(0, ROLE_MATRIX_ROLES.indexOf(role));
  const s = useSession(), owner = s.team.role === "owner", mayAdd = s.can("team", "create");
  const [own, setOwn] = useState<TeamRole[]>([]), [edit, setEdit] = useState<TeamRole | "new" | null>(null), [gone, setGone] = useState<TeamRole | null>(null), [err, setErr] = useState<string>();
  const load = useCallback(() => { void sx.roles(s.team.id).then(setOwn, (e) => setErr(errText(e))); }, [s.team.id]);
  useEffect(load, [load]);
  if (edit) return <RoleEditor role={edit === "new" ? undefined : edit} onClose={() => setEdit(null)} onSaved={() => { setEdit(null); setErr(undefined); load(); }} />;
  return (
    <>
      <PageHead title="Roles and access" sub="What each role can do. Pick a role when you add someone to your team." crumbs={[{ href: "/app/settings", label: "Settings" }]} primary={{ label: "Add role", onClick: () => setEdit("new"), hidden: !mayAdd }} />
      {err && <p className="set-err" role="alert">{err}</p>}
      <Card title="Your own roles" sub="Made by you. They can be chosen for employees and users.">
        {own.length === 0 ? <p className="empty">{mayAdd ? "None yet. Add a role such as Cashier and choose what it can open." : "None yet. The owner or a manager can add one."}</p> : <ul className="roles-list roles-own">
          {own.map((r) => <li key={r.id}><span><b>{r.name}</b> <small className="sub">{r.people === 1 ? "1 person" : `${r.people} people`}</small><small className="sub" style={{ display: "block" }}>{accessText(r.access)}</small></span>
            {mayAdd && !owner && r.people > 0 && <small className="sub">Only the owner can change it</small>}
            {(owner || (mayAdd && r.people === 0)) && <span className="flex"><Btn kind="secondary" className="sm" aria-label={`Edit ${r.name}`} onClick={() => setEdit(r)}>Edit</Btn><Btn kind="danger" className="sm" aria-label={`Delete ${r.name}`} onClick={() => setGone(r)}>Delete</Btn></span>}</li>)}
        </ul>}
      </Card>
      {gone && <Modal title={`Delete ${gone.name}?`} onClose={() => setGone(null)} footer={<><Btn kind="secondary" onClick={() => setGone(null)}>Keep</Btn><Btn kind="danger" onClick={() => { const g = gone; setGone(null); setErr(undefined); void sx.removeRole(s.team.id, g.id).then(load, (e) => setErr(errText(e))); }}>Delete</Btn></>}>
        <p style={{ margin: 0 }}>{gone.people ? "People still have this role. Give them another role first." : "Nobody has this role now, so nobody loses access."}</p>
      </Modal>}
      <Card title="Ready-made roles">
        <div className="roles-desk">
          <Tbl head={[{ label: "Area" }, ...ROLE_MATRIX_ROLES.map((r) => ({ label: ROLE_LABEL[r] }))]} min={700}>
            {ROLE_MATRIX.map((r) => (
              <tr key={r.area}><td className="b">{r.area}</td>{r.access.map((a, i) => <td key={i}><Chip tone={TONE[a]}>{a}</Chip></td>)}</tr>
            ))}
          </Tbl>
        </div>
        <div className="roles-phone">
          <Sel label="Role" value={role} onChange={(e) => setRole(e.target.value as typeof role)}>{ROLE_MATRIX_ROLES.map((r) => <option key={r} value={r}>{ROLE_LABEL[r]}</option>)}</Sel>
          <ul className="roles-list">
            {ROLE_MATRIX.map((r) => <li key={r.area}><span>{r.area}</span><Chip tone={TONE[r.access[idx] ?? "No access"]}>{r.access[idx] ?? "No access"}</Chip></li>)}
          </ul>
        </div>
      </Card>
    </>
  );
}
