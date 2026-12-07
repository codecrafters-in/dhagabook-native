"use client";
import { useRouter } from "next/navigation";
import { useCallback, useEffect, useState } from "react";
import { ROLES, type MemberInfo } from "@dhagabook/shared";
import { teams } from "../../lib/api";
import { Button, ErrorText, Field, Notice, Select, Skeleton } from "../../components/ui";
import { useSubmit } from "../../components/use-form";
import { useI18n } from "../../lib/i18n";
import { useSession } from "../session";

export default function Team() {
  const s = useSession();
  const { t } = useI18n();
  const r = useRouter();
  const [members, setMembers] = useState<MemberInfo[] | null>(null);
  const [inv, setInv] = useState({ email: "", role: "staff" });
  const [done, setDone] = useState<string>();
  const canManage = s.team.role === "owner" || s.team.role === "manager";
  const load = useCallback(async () => { setMembers(await teams.members(s.team.id)); }, [s.team.id]);
  useEffect(() => { void load(); }, [load]);

  const invite = useSubmit(async () => { await teams.invite(s.team.id, inv); setDone(inv.email); setInv({ ...inv, email: "" }); });
  const leave = useSubmit(async () => { await teams.leave(s.team.id); await s.reload(); r.replace("/app"); });

  return (
    <>
      <div className="page-h"><h1>Team</h1></div>
      <div className="grid c2" style={{ alignItems: "start" }}>
        <section className="card" aria-labelledby="m">
          <h2 id="m" style={{ fontSize: 17, marginBottom: 8 }}>{t("team.members")}</h2>
          {!members ? <Skeleton h={80} /> : (
            <ul className="list">
              {members.map((m) => (
                <li key={m.userId} className="row">
                  <div className="who"><span className="avatar" aria-hidden="true">{m.name.slice(0, 1).toUpperCase()}</span><div><b>{m.name}{m.userId === s.userId ? " (you)" : ""}</b><span className="muted">{m.email}</span></div></div>
                  <span style={{ display: "flex", gap: 8, alignItems: "center" }}>
                    {s.team.role === "owner" && m.role !== "owner" ? (
                      <span className="inline">
                        <select aria-label={`Role of ${m.name}`} value={m.role} onChange={(e) => void teams.updateMember(s.team.id, m.userId, { role: e.target.value }).then(load)}>{ROLES.filter((x) => x !== "owner").map((x) => <option key={x} value={x}>{x}</option>)}</select>
                        <label className="chk"><input type="checkbox" checked={m.chAccess} disabled={m.chManager} onChange={(e) => void teams.updateMember(s.team.id, m.userId, { chAccess: e.target.checked }).then(load)} />{t("team.ch")}</label>
                        <label className="chk"><input type="checkbox" checked={m.chManager} onChange={(e) => void teams.updateMember(s.team.id, m.userId, { chManager: e.target.checked }).then(load)} />{t("team.chManager")}</label>
                      </span>
                    ) : <span className="badge">{m.role}</span>}
                    {canManage && m.role !== "owner" && m.userId !== s.userId && <Button size="sm" variant="danger" aria-label={`Remove ${m.name}`} onClick={() => void teams.removeMember(s.team.id, m.userId).then(load)}>Remove</Button>}
                  </span>
                </li>
              ))}
            </ul>
          )}
          {s.team.role !== "owner" && <><ErrorText>{leave.error}</ErrorText><div style={{ marginTop: 12 }}><Button variant="danger" size="sm" busy={leave.busy} onClick={() => void leave.submit()}>Leave team</Button></div></>}
        </section>
        {canManage && (
          <section className="card" aria-labelledby="i">
            <h2 id="i" style={{ fontSize: 17, marginBottom: 12 }}>{t("team.invite")}</h2>
            <form onSubmit={invite.submit}>
              <Field label="Email" type="email" required value={inv.email} onChange={(e) => setInv({ ...inv, email: e.target.value })} />
              <Select label={t("team.role")} value={inv.role} onChange={(e) => setInv({ ...inv, role: e.target.value })}>{ROLES.filter((x) => x !== "owner").map((x) => <option key={x} value={x}>{x}</option>)}</Select>
              <ErrorText>{invite.error}</ErrorText>
              {done && <Notice>Invite sent to {done}. They must sign in with that email.</Notice>}
              <Button block busy={invite.busy} type="submit">Send invite</Button>
            </form>
          </section>
        )}
      </div>
    </>
  );
}
