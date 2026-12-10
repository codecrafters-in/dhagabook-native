"use client";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useCallback, useEffect, useState } from "react";
import { ROLES, ROLE_INFO, ROLE_LABEL, whatsappLink, type MemberInfo, type PendingInvite, type Role } from "@dhagabook/shared";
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
  const [done, setDone] = useState<{ email: string; link: string; mailed: boolean }>(), [pending, setPending] = useState<PendingInvite[]>([]), [copied, setCopied] = useState(false);
  const canManage = s.team.role === "owner" || s.team.role === "manager";
  const load = useCallback(async () => { setMembers(await teams.members(s.team.id)); }, [s.team.id]);
  const loadPending = useCallback(async () => { if (s.team.role === "owner" || s.team.role === "manager") setPending(await teams.pendingInvites(s.team.id).catch(() => [])); }, [s.team.id, s.team.role]);
  useEffect(() => { void load(); void loadPending(); }, [load, loadPending]);

  const invite = useSubmit(async () => { const r2 = await teams.invite(s.team.id, inv); setDone({ email: inv.email, link: r2.link, mailed: r2.mailed }); setCopied(false); setInv({ ...inv, email: "" }); await loadPending(); });
  const leave = useSubmit(async () => { await teams.leave(s.team.id); await s.reload(); r.replace("/app"); });

  return (
    <>
      <PageHead title="Team" sub="People who share this set of books" crumbs={[{ href: "/app/settings", label: "Settings" }]} />
      {canManage && <p className="sub">To add someone with their phone number and godown, use <Link href="/app/settings/users" style={{ textDecoration: "underline" }}>Settings, Users</Link>.</p>}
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
                        <select aria-label={`Role of ${m.name}`} value={m.role} onChange={(e) => void teams.updateMember(s.team.id, m.userId, { role: e.target.value }).then(load)}>{ROLES.filter((x) => x !== "owner").map((x) => <option key={x} value={x}>{ROLE_LABEL[x]}</option>)}</select>
                        <label className="chk"><input type="checkbox" checked={m.chAccess} disabled={m.chManager} onChange={(e) => void teams.updateMember(s.team.id, m.userId, { chAccess: e.target.checked }).then(load)} />{t("team.ch")}</label>
                        <label className="chk"><input type="checkbox" checked={m.chManager} onChange={(e) => void teams.updateMember(s.team.id, m.userId, { chManager: e.target.checked }).then(load)} />{t("team.chManager")}</label>
                      </span>
                    ) : <Chip tone={m.role === "owner" ? "green" : "grey"}>{ROLE_LABEL[m.role]}</Chip>}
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
              <Sel label={t("team.role")} value={inv.role} onChange={(e) => setInv({ ...inv, role: e.target.value })} hint={ROLE_INFO[inv.role as Role]}>{ROLES.filter((x) => x !== "owner").map((x) => <option key={x} value={x}>{ROLE_LABEL[x]}</option>)}</Sel>
              <ErrorText>{invite.error}</ErrorText>
              {done && (
                <Notice>
                  {done.mailed ? `Invite emailed to ${done.email}. ` : `The email could not be sent to ${done.email}. `}They must sign in with that email. You can also send them the link yourself:
                  <span className="inv-link">{done.link}</span>
                  <span className="inv-acts">
                    <Btn kind="secondary" onClick={() => void navigator.clipboard.writeText(done.link).then(() => setCopied(true))}>{copied ? "Copied" : "Copy link"}</Btn>
                    <a className="btn secondary" target="_blank" rel="noreferrer" href={whatsappLink("", `You are invited to join ${s.team.name} on Dhagabook. Sign in with ${done.email} and open: ${done.link}`)}>Send on WhatsApp</a>
                  </span>
                </Notice>)}
              <Btn type="submit" block busy={invite.busy}>Send invite</Btn>
            </form>
            {pending.length > 0 && (
              <div className="inv-pending">
                <h3>Waiting to join</h3>
                <ul>{pending.map((p) => (
                  <li key={p.id}><span><strong>{p.email}</strong><small>{ROLE_LABEL[p.role]} · expires {p.expiresAt.slice(0, 10)}</small></span>
                    <Btn kind="secondary" aria-label={`Cancel invite for ${p.email}`} onClick={() => void teams.revokeInvite(s.team.id, p.id).then(loadPending)}>Cancel</Btn></li>))}</ul>
              </div>)}
          </Card>
        )}
      </div>
    </>
  );
}
