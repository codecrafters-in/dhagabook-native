"use client";
import { useRouter } from "next/navigation";
import { useCallback, useEffect, useState } from "react";
import { ROLES, type MemberInfo } from "@dhagabook/shared";
import { teams } from "../../lib/api";
import { Avatar, Btn, Card, Chip, Input, PageHead, Sel, Tbl } from "../../components/ds";
import { ErrorText, Notice, Skeleton } from "../../components/ui";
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
      <PageHead title="Team" sub="People who share this set of books" />
      <div className="mset">
        <Card title={t("team.members")}>
          {!members ? <Skeleton h={80} /> : (
            <Tbl head={[{ label: "Name" }, { label: "Role" }, { label: "" }]} min={420}>
              {members.map((m) => (
                <tr key={m.userId}>
                  <td><span className="flex"><Avatar name={m.name} /><span className="two"><strong>{m.name}{m.userId === s.userId ? " (you)" : ""}</strong><small>{m.email}</small></span></span></td>
                  <td>
                    {s.team.role === "owner" && m.role !== "owner" ? (
                      <span className="flex">
                        <select aria-label={`Role of ${m.name}`} value={m.role} onChange={(e) => void teams.updateMember(s.team.id, m.userId, { role: e.target.value }).then(load)}>{ROLES.filter((x) => x !== "owner").map((x) => <option key={x} value={x}>{x}</option>)}</select>
                        <label className="chk"><input type="checkbox" checked={m.chAccess} disabled={m.chManager} onChange={(e) => void teams.updateMember(s.team.id, m.userId, { chAccess: e.target.checked }).then(load)} />{t("team.ch")}</label>
                        <label className="chk"><input type="checkbox" checked={m.chManager} onChange={(e) => void teams.updateMember(s.team.id, m.userId, { chManager: e.target.checked }).then(load)} />{t("team.chManager")}</label>
                      </span>
                    ) : <Chip tone={m.role === "owner" ? "green" : "grey"}>{m.role}</Chip>}
                  </td>
                  <td style={{ textAlign: "end" }}>{canManage && m.role !== "owner" && m.userId !== s.userId && <Btn kind="danger" aria-label={`Remove ${m.name}`} onClick={() => void teams.removeMember(s.team.id, m.userId).then(load)}>Remove</Btn>}</td>
                </tr>
              ))}
            </Tbl>
          )}
          {s.team.role !== "owner" && <><ErrorText>{leave.error}</ErrorText><div style={{ marginTop: 12 }}><Btn kind="danger" busy={leave.busy} onClick={() => void leave.submit()}>Leave team</Btn></div></>}
        </Card>
        {canManage && (
          <Card title={t("team.invite")}>
            <form onSubmit={invite.submit} style={{ display: "flex", flexDirection: "column", gap: 14 }}>
              <Input label="Email" type="email" required value={inv.email} onChange={(e) => setInv({ ...inv, email: e.target.value })} />
              <Sel label={t("team.role")} value={inv.role} onChange={(e) => setInv({ ...inv, role: e.target.value })}>{ROLES.filter((x) => x !== "owner").map((x) => <option key={x} value={x}>{x}</option>)}</Sel>
              <ErrorText>{invite.error}</ErrorText>
              {done && <Notice>Invite sent to {done}. They must sign in with that email.</Notice>}
              <Btn type="submit" block busy={invite.busy}>Send invite</Btn>
            </form>
          </Card>
        )}
      </div>
    </>
  );
}
