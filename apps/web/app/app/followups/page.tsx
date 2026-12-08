"use client";
import { useEffect, useMemo, useState } from "react";
import type { AgeingRow, FollowupRow } from "@dhagabook/shared";
import { Pick } from "../../components/acct-ui";
import { Btn, Card, Chip, Empty, Input, Kpi, PageHead, SearchBox, Sel, TabsBar, Tbl } from "../../components/ds";
import { parties } from "../../lib/api";
import { crm } from "../../lib/ext-api";
import { useSession } from "../session";
import { CheckAll, CheckRow, Err, ExportPrint, FSel, Modal, RowMenu, dm, errMsg, exportRows, rs, useLoad, useSelection } from "../_ext/ui";

type Tab = "dues" | "today" | "week" | "overdue";
const day = (d: Date) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
const hm = (d: Date) => `${String(d.getHours()).padStart(2, "0")}:${String(d.getMinutes()).padStart(2, "0")}`;
const when = (iso: string) => { const d = new Date(iso); return day(d) === day(new Date()) ? `Today ${hm(d)}` : `${dm(day(d))} ${hm(d)}`; };
const local = (iso?: string) => { const d = iso ? new Date(iso) : new Date(Date.now() + 3600_000); return `${day(d)}T${hm(d)}`; };

export default function Followups() {
  const s = useSession();
  const { data, error, reload } = useLoad(() => crm.followups(s.team.id), [s.team.id]);
  const [tab, setTab] = useState<Tab>("dues"), [q, setQ] = useState(""), [owner, setOwner] = useState("");
  const { sel, toggle, all } = useSelection();
  const [edit, setEdit] = useState<FollowupRow | "new" | null>(null), [err, setErr] = useState<string>();
  const rows = (data ?? []).filter((r) => !r.done);
  const shown = useMemo(() => {
    const now = new Date(), t0 = day(now), wk = day(new Date(now.getTime() + 7 * 86400_000));
    return rows.filter((r) => { const d = day(new Date(r.dueAt)); return (tab === "today" ? d === t0 : tab === "week" ? d >= t0 && d <= wk : d < t0) && (!owner || r.ownerName === owner) && (!q || `${r.partyName} ${r.about}`.toLowerCase().includes(q.toLowerCase())); });
  }, [rows, tab, owner, q]);
  const done = async (r: FollowupRow) => { try { await crm.setFollowup(s.team.id, r.id, { done: true }); await reload(); } catch (e) { setErr(errMsg(e)); } };
  return (
    <>
      <PageHead title="Follow-ups" sub="Calls and payment reminders due">{s.can("crm", "create") && <Btn icon="plus" onClick={() => setEdit("new")}>Add follow-up</Btn>}</PageHead>
      <Err>{error ?? err}</Err>
      <TabsBar items={[{ id: "dues", label: "Payment dues" }, { id: "today", label: "Today" }, { id: "week", label: "This week" }, { id: "overdue", label: "Overdue" }]} value={tab} onChange={(v) => setTab(v as Tab)} />
      {tab === "dues" ? <PaymentDues all={data ?? []} reload={reload} /> : <>
      <div className="xt-bar">
        <div className="l"><SearchBox value={q} onChange={setQ} placeholder="Search party or lead" />
          <FSel label="Owner" value={owner} onChange={setOwner} options={[{ v: "", label: "All people" }, ...[...new Set(rows.map((r) => r.ownerName).filter(Boolean))].sort().map((p) => ({ v: p, label: p }))]} /></div>
        <ExportPrint onExport={() => exportRows("follow-ups.csv", ["When", "Party", "About", "Owner"], shown.map((r) => [r.dueAt, r.partyName, r.about, r.ownerName]))} />
      </div>
      {shown.length === 0 ? <Card><Empty>Nothing due here.</Empty></Card> : (
        <Tbl min={760} head={[{ label: <CheckAll ids={shown.map((r) => r.id)} sel={sel} all={all} />, w: 44 }, { label: "When" }, { label: "Party" }, { label: "About" }, { label: "Owner" }, { label: <span className="sr">Call</span> }, { label: <span className="sr">Actions</span>, w: 56 }]}>
          {shown.map((r) => (
            <tr key={r.id} className={sel.has(r.id) ? "sel" : undefined}>
              <td><CheckRow id={r.id} sel={sel} toggle={toggle} /></td><td className="b">{when(r.dueAt)}</td><td>{r.partyName}</td><td>{r.about}</td><td>{r.ownerName}</td>
              <td><button type="button" className="xt-act" onClick={() => void done(r)}>{r.kind === "reminder" ? "Remind" : "Call"} done</button></td>
              <td className="r">{s.can("crm", "edit") && <RowMenu items={[{ label: "Edit", onClick: () => setEdit(r) }, { label: "Mark done", onClick: () => void done(r) }]} />}</td>
            </tr>
          ))}
        </Tbl>
      )}
      </>}
      {edit && <FuForm row={edit === "new" ? undefined : edit} onClose={() => setEdit(null)} onSaved={() => { setEdit(null); void reload(); }} />}
    </>
  );
}

function FuForm({ row, onClose, onSaved }: { row?: FollowupRow; onClose: () => void; onSaved: () => void }) {
  const s = useSession();
  const leads = useLoad(() => crm.leads(s.team.id), [s.team.id]);
  const [f, setF] = useState({ partyName: row?.partyName ?? "", leadId: row?.leadId ?? "", dueAt: local(row?.dueAt), about: row?.about ?? "", ownerName: row?.ownerName ?? "", kind: row?.kind ?? "call" });
  const [err, setErr] = useState<string>(), [busy, setBusy] = useState(false);
  const save = async () => {
    setBusy(true); setErr(undefined);
    const b = { ...f, leadId: f.leadId || null, dueAt: new Date(f.dueAt).toISOString() };
    try { if (row) await crm.setFollowup(s.team.id, row.id, b); else await crm.addFollowup(s.team.id, b); onSaved(); } catch (e) { setErr(errMsg(e)); } finally { setBusy(false); }
  };
  return (
    <Modal title={row ? "Edit follow-up" : "Add follow-up"} onClose={onClose} footer={<><Btn kind="secondary" onClick={onClose}>Cancel</Btn><Btn busy={busy} onClick={() => void save()}>Save</Btn></>}>
      <div className="fgrid">
        <Pick label="Party" value={f.partyName} placeholder="Type a customer or lead name" text={(n: string) => n} onText={(t) => setF((x) => ({ ...x, partyName: t }))} onPick={(n: string) => setF((x) => ({ ...x, partyName: n }))}
          load={async (t, sig) => { const k = t.trim().toLowerCase(); const ps = (await parties.list(s.team.id, { q: t.trim() }, sig)).items.map((p) => p.name); const ls = (leads.data ?? []).map((l) => l.name).filter((n) => !k || n.toLowerCase().includes(k)); return [...new Set([...ps, ...ls])].slice(0, 8); }} />
        <Sel label="Lead" value={f.leadId} onChange={(e) => { const l = leads.data?.find((x) => x.id === e.target.value); setF({ ...f, leadId: e.target.value, partyName: f.partyName || l?.name || "" }); }}><option value="">Not a lead</option>{leads.data?.map((l) => <option key={l.id} value={l.id}>{l.name}</option>)}</Sel>
        <Input label="When" type="datetime-local" value={f.dueAt} onChange={(e) => setF({ ...f, dueAt: e.target.value })} />
        <Sel label="Type" value={f.kind} onChange={(e) => setF({ ...f, kind: e.target.value as "call" | "reminder" })}><option value="call">Call</option><option value="reminder">Payment reminder</option></Sel>
        <Input label="About" value={f.about} maxLength={200} onChange={(e) => setF({ ...f, about: e.target.value })} />
        <Input label="Owner" value={f.ownerName} maxLength={60} placeholder="You" onChange={(e) => setF({ ...f, ownerName: e.target.value })} />
      </div>
      <Err>{err}</Err>
    </Modal>
  );
}

const LEVELS = [["", ""], ["Level 1", "Friendly reminder"], ["Level 2", "Second reminder"], ["Level 3", "Final notice"]] as const;
const TONE = ["grey", "yellow", "yellow", "red"] as const;
const levelOf = (r: AgeingRow) => (r.d61_90 + r.d90 > 0 ? 3 : r.d31_60 > 0 ? 2 : 1);
const oldest = (r: AgeingRow) => (r.d90 > 0 ? "Over 90 days" : r.d61_90 > 0 ? "61 to 90 days" : r.d31_60 > 0 ? "31 to 60 days" : "1 to 30 days");
const text = (name: string, co: string, amt: number, lv: number) => lv === 1 ? `Hello ${name}, a gentle reminder from ${co}: ${rs(amt)} on your account is overdue. Please arrange the payment. Thank you.`
  : lv === 2 ? `Hello ${name}, ${rs(amt)} on your account with ${co} is overdue by more than 30 days. Please pay this week, or tell us the date you will pay.`
  : `Hello ${name}, final reminder from ${co}: ${rs(amt)} has been overdue for more than 60 days. Please clear it now. Further supplies may be held until it is paid.`;
const digits = (p: string) => p.replace(/\D/g, "").slice(-10);

/** Payment follow-ups, the way the books chase dues: customers with overdue GST invoices, a level by how late, last contact, and the date they promised. CH dues are never chased here. */
function PaymentDues({ all, reload }: { all: FollowupRow[]; reload: () => Promise<unknown> | void }) {
  const s = useSession();
  const today = day(new Date());
  const dues = useLoad(() => parties.ageing(s.team.id, "receivable", "gst", today).then((r) => r.filter((x) => x.d1_30 + x.d31_60 + x.d61_90 + x.d90 > 0)), [s.team.id]);
  const [phones, setPhones] = useState<Record<string, string>>({});
  useEffect(() => { void (async () => { const m: Record<string, string> = {}; let cur: string | undefined; for (let n = 0; n < 6; n++) { const r = await parties.list(s.team.id, { kind: "customer", hasBalance: "1", cursor: cur }).catch(() => null); if (!r) break; r.items.forEach((p) => { m[p.id] = p.phone; }); if (!r.nextCursor) break; cur = r.nextCursor; } setPhones(m); })(); }, [s.team.id]);
  const [q, setQ] = useState(""), [lvl, setLvl] = useState(""), [call, setCall] = useState<(AgeingRow & { lv: number }) | null>(null), [err, setErr] = useState<string>();
  const rows = useMemo(() => (dues.data ?? []).map((r) => {
    const mine = all.filter((f) => f.partyName === r.name);
    const open = mine.filter((f) => !f.done && f.dueAt.slice(0, 10) >= today).sort((a, b) => a.dueAt.localeCompare(b.dueAt))[0];
    const last = mine.filter((f) => f.done).sort((a, b) => b.dueAt.localeCompare(a.dueAt))[0];
    return { ...r, over: r.d1_30 + r.d31_60 + r.d61_90 + r.d90, lv: levelOf(r), open, last };
  }).filter((r) => (!lvl || String(r.lv) === lvl) && (!q || r.name.toLowerCase().includes(q.toLowerCase()))), [dues.data, all, lvl, q, today]);
  const total = rows.reduce((a, r) => a + r.over, 0), toChase = rows.filter((r) => !r.open).length, promised = rows.filter((r) => r.open).length;
  const log = async (r: { name: string; over: number; lv: number }, kind: "call" | "reminder", about: string, promise?: string) => {
    try {
      const now = new Date().toISOString();
      const made = await crm.addFollowup(s.team.id, { partyName: r.name, dueAt: now, about, kind, ownerName: "" }) as { id?: string } | undefined;
      if (made?.id) await crm.setFollowup(s.team.id, made.id, { done: true });
      if (promise) await crm.addFollowup(s.team.id, { partyName: r.name, dueAt: new Date(`${promise}T10:00`).toISOString(), about: `Promised to pay, ${rs(r.over)} overdue`, kind: "reminder", ownerName: "" });
      await reload();
    } catch (e) { setErr(errMsg(e)); }
  };
  const wa = (r: (typeof rows)[number]) => {
    const ph = digits(phones[r.partyId] ?? "");
    window.open(`https://wa.me/${ph ? `91${ph}` : ""}?text=${encodeURIComponent(text(r.name, s.team.name, r.over, r.lv))}`, "_blank", "noopener");
    void log(r, "reminder", `${LEVELS[r.lv]![0]} reminder sent on WhatsApp, ${rs(r.over)} overdue`);
  };
  return (
    <>
      <Err>{dues.error ?? err}</Err>
      <div className="kpis">
        <Kpi tone="red" label="Overdue in total" value={rs(total)} note="GST invoices past their due date" />
        <Kpi tone="orange" label="Customers to chase" value={toChase} note="no promise date yet" />
        <Kpi tone="green" label="Promised to pay" value={promised} note="waiting for their date" />
      </div>
      <div className="xt-bar">
        <div className="l"><SearchBox value={q} onChange={setQ} placeholder="Search customer" />
          <FSel label="Level" value={lvl} onChange={setLvl} options={[{ v: "", label: "All levels" }, { v: "1", label: "Level 1, 1 to 30 days" }, { v: "2", label: "Level 2, 31 to 60 days" }, { v: "3", label: "Level 3, over 60 days" }]} /></div>
        <ExportPrint onExport={() => exportRows("payment-dues.csv", ["Customer", "Overdue", "Oldest", "Level"], rows.map((r) => [r.name, String(r.over), oldest(r), LEVELS[r.lv]![0]]))} />
      </div>
      {rows.length === 0 ? <Card><Empty>{dues.data ? "No overdue payments. Nothing to chase." : "Loading…"}</Empty></Card> : (
        <Tbl min={900} head={[{ label: "Customer" }, { label: "Overdue", right: true }, { label: "Oldest" }, { label: "Level" }, { label: "Last contact" }, { label: "Next action" }, { label: <span className="sr">Actions</span> }]}>
          {rows.map((r) => (
            <tr key={r.partyId}>
              <td className="b">{r.name}<small style={{ display: "block", color: "var(--mut)", fontWeight: 400 }}>{phones[r.partyId] || "No phone saved"}</small></td>
              <td className="r">{rs(r.over)}</td><td>{oldest(r)}</td>
              <td><Chip tone={TONE[r.lv]}>{LEVELS[r.lv]![0]}, {LEVELS[r.lv]![1]}</Chip></td>
              <td>{r.last ? `${dm(r.last.dueAt.slice(0, 10))}: ${r.last.about}` : "Not contacted"}</td>
              <td>{r.open ? <Chip tone="green">Promised {dm(r.open.dueAt.slice(0, 10))}</Chip> : <Chip tone="yellow">Needs action</Chip>}</td>
              <td className="r" style={{ whiteSpace: "nowrap" }}>{s.can("crm", "create") && <><Btn kind="secondary" onClick={() => wa(r)}>WhatsApp</Btn>{" "}<Btn kind="secondary" onClick={() => setCall(r)}>Log call</Btn></>}</td>
            </tr>
          ))}
        </Tbl>
      )}
      {call && <CallLog row={call} onClose={() => setCall(null)} onSave={async (note, promise) => { await log({ name: call.name, over: call.d1_30 + call.d31_60 + call.d61_90 + call.d90, lv: call.lv }, "call", note, promise); setCall(null); }} />}
    </>
  );
}

function CallLog({ row, onClose, onSave }: { row: AgeingRow & { lv: number }; onClose: () => void; onSave: (note: string, promise?: string) => Promise<void> }) {
  const [note, setNote] = useState(""), [promise, setPromise] = useState(""), [busy, setBusy] = useState(false);
  const over = row.d1_30 + row.d31_60 + row.d61_90 + row.d90;
  return (
    <Modal title={`Call with ${row.name}`} onClose={onClose} footer={<><Btn kind="secondary" onClick={onClose}>Cancel</Btn><Btn busy={busy} onClick={() => { setBusy(true); void onSave(note.trim() || `Called, ${rs(over)} overdue`, promise || undefined); }}>Save call</Btn></>}>
      <p style={{ margin: 0 }} className="muted">{rs(over)} is overdue. Write what they said, and the date they promised to pay.</p>
      <div className="fgrid">
        <Input label="What they said" value={note} maxLength={200} placeholder="Will pay after the market opens" onChange={(e) => setNote(e.target.value)} />
        <Input label="Promised to pay on" type="date" value={promise} min={day(new Date())} onChange={(e) => setPromise(e.target.value)} hint="We will remind you on this date" />
      </div>
    </Modal>
  );
}
