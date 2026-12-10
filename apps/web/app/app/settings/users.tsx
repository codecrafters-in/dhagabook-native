"use client";
import Link from "next/link";
import { useCallback, useEffect, useState } from "react";
import { whatsappLink, type MasterItem, type TeamUser } from "@dhagabook/shared";
import { Btn, Card, Chip, Input, PageHead, Sel, Tbl } from "../../components/ds";
import { useSession } from "../session";
import { sx } from "./api";
import { errText, Modal } from "./ui";

const ROLE_LABEL: Record<string, string> = { owner: "Owner", manager: "Manager", accountant: "Accountant", salesperson: "Salesman", staff: "Godown keeper" };
const ago = (iso: string | null) => {
  if (!iso) return "-";
  const m = (Date.now() - new Date(iso).getTime()) / 60000;
  if (m < 10) return "Now";
  const d = Math.floor(m / 1440);
  return d < 1 ? "Today" : d === 1 ? "Yesterday" : `${d} days ago`;
};
const empty = { name: "", email: "", phone: "", role: "salesperson", godownId: "" };

export function Users() {
  const s = useSession();
  const [list, setList] = useState<TeamUser[] | null>(null);
  const [godowns, setGodowns] = useState<MasterItem[]>([]);
  const [open, setOpen] = useState(false);
  const [f, setF] = useState(empty);
  const [error, setError] = useState<string>();
  const [busy, setBusy] = useState(false);
  const [sent, setSent] = useState<{ name: string; phone: string; email: string; link: string; mailed: boolean }>();
  const [copied, setCopied] = useState(false);
  const canInvite = s.can("team", "create");
  const load = useCallback(() => { void sx.users(s.team.id).then(setList).catch((e) => { setError(errText(e)); setList([]); }); }, [s.team.id]);
  useEffect(() => { load(); void sx.masters(s.team.id, "godowns").then(setGodowns).catch(() => undefined); }, [load, s.team.id]);
  const close = () => { setOpen(false); setF(empty); setError(undefined); };
  const send = async () => {
    setBusy(true); setError(undefined);
    try { const r = await sx.invite(s.team.id, { ...f, godownId: f.godownId || null }); setList(r.users); setSent({ name: f.name, phone: f.phone, email: f.email, link: r.link, mailed: r.mailed }); close(); } catch (e) { setError(errText(e)); } finally { setBusy(false); }
  };
  return (
    <>
      <PageHead title="Users" sub={`People who can sign in to ${s.team.name}`} crumbs={[{ href: "/app/settings", label: "Settings" }]}>
        {canInvite && <Btn icon="plus" onClick={() => setOpen(true)}>Add user</Btn>}
      </PageHead>
      {error && !open && <p className="set-err" role="alert">{error}</p>}
      <p className="sub" style={{ margin: 0 }}>To change a role, give CH access, remove someone or leave the team, use the <Link href="/app/team" style={{ textDecoration: "underline" }}>Team page</Link>.</p>
      <Card>
        <Tbl head={[{ label: "Name" }, { label: "Phone" }, { label: "Role" }, { label: "Godown" }, { label: "Last seen" }, { label: "Status" }]} min={720}>
          {(list ?? []).map((u) => (
            <tr key={`${u.kind}${u.id}`}>
              <td className="b">{u.name}{u.id === s.userId ? " (you)" : ""}<div className="sub" style={{ fontWeight: 400 }}>{u.email}</div></td>
              <td>{u.phone || "-"}</td><td>{ROLE_LABEL[u.role] ?? u.role}</td><td>{u.godown}</td><td>{ago(u.lastSeen)}</td>
              <td><Chip tone={u.status === "Active" ? "green" : "yellow"}>{u.status}</Chip></td>
            </tr>
          ))}
        </Tbl>
        {list?.length === 0 && <p className="empty">No users yet.</p>}
      </Card>
      {sent && (
        <Modal title="Invite ready" onClose={() => { setSent(undefined); setCopied(false); }} footer={<Btn onClick={() => { setSent(undefined); setCopied(false); }}>Done</Btn>}>
          <p style={{ margin: 0 }}>{sent.mailed ? `An email with the invite was sent to ${sent.email}.` : `No email was sent: email sending is not switched on for this server. Send ${sent.name} this link yourself.`}</p>
          <div className="set-mb">
            <Input label="Invite link" readOnly value={sent.link} onFocus={(e) => e.currentTarget.select()} />
            <div className="stack" style={{ gap: 8, alignSelf: "end" }}>
              <Btn kind="secondary" onClick={() => { void navigator.clipboard?.writeText(sent.link); setCopied(true); }}>{copied ? "Link copied" : "Copy link"}</Btn>
              <a className="btn secondary" target="_blank" rel="noreferrer" href={whatsappLink(sent.phone, `Hello ${sent.name}, you are invited to join ${s.team.name} on Dhagabook. Sign in with ${sent.email} and open: ${sent.link}`)}>Send on WhatsApp</a>
            </div>
          </div>
          <p className="sub" style={{ margin: 0 }}>The link works only for {sent.email}, once, for 7 days.</p>
        </Modal>
      )}
      {open && (
        <Modal title="Add user" onClose={close} footer={<><Btn kind="secondary" onClick={close}>Cancel</Btn><Btn busy={busy} disabled={!f.name.trim() || !f.email.trim()} onClick={() => void send()}>Send invite</Btn></>}>
          <div className="set-mb">
            <Input label="Name" placeholder="Meena Joshi" value={f.name} onChange={(e) => setF({ ...f, name: e.target.value })} />
            <Input label="Mobile number" placeholder="+91 98XXX XXXXX" value={f.phone} onChange={(e) => setF({ ...f, phone: e.target.value })} />
            <Input label="Email" type="email" placeholder="meena@example.com" value={f.email} onChange={(e) => setF({ ...f, email: e.target.value })} />
            <Sel label="Role" value={f.role} onChange={(e) => setF({ ...f, role: e.target.value })}>{["salesperson", "accountant", "staff", "manager"].map((r) => <option key={r} value={r}>{ROLE_LABEL[r]}</option>)}</Sel>
            <Sel label="Godown access" value={f.godownId} onChange={(e) => setF({ ...f, godownId: e.target.value })}><option value="">All</option>{godowns.map((g) => <option key={g.id} value={g.id}>{g.name}</option>)}</Sel>
            <p className="sub" style={{ margin: 0, alignSelf: "end" }}>The user gets an email invite to join. No password to remember.</p>
            {error && <p className="set-err" role="alert" style={{ gridColumn: "1 / -1" }}>{error}</p>}
          </div>
        </Modal>
      )}
    </>
  );
}
