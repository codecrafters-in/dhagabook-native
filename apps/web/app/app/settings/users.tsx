"use client";
import { useCallback, useEffect, useState } from "react";
import type { MasterItem, TeamUser } from "@dhagabook/shared";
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
  const canInvite = s.can("team", "create");
  const load = useCallback(() => { void sx.users(s.team.id).then(setList).catch((e) => { setError(errText(e)); setList([]); }); }, [s.team.id]);
  useEffect(() => { load(); void sx.masters(s.team.id, "godowns").then(setGodowns).catch(() => undefined); }, [load, s.team.id]);
  const close = () => { setOpen(false); setF(empty); setError(undefined); };
  const send = async () => {
    setBusy(true); setError(undefined);
    try { setList(await sx.invite(s.team.id, { ...f, godownId: f.godownId || null })); close(); } catch (e) { setError(errText(e)); } finally { setBusy(false); }
  };
  return (
    <>
      <PageHead title="Users" sub={`People who can sign in to ${s.team.name}`} crumbs={[{ href: "/app/settings", label: "Settings" }]}>
        {canInvite && <Btn icon="plus" onClick={() => setOpen(true)}>Add user</Btn>}
      </PageHead>
      {error && !open && <p className="set-err" role="alert">{error}</p>}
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
