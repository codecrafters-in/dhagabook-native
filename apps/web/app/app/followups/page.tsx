"use client";
import { ArchiveRows, useArchive } from "../../components/archive-list";
import { toArchive } from "../../lib/archive-words";
import { Suspense, useEffect, useMemo, useState } from "react";
import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { whatsappLink, type AgeingRow, type FollowupRow } from "@dhagabook/shared";
import { Pick } from "../../components/acct-ui";
import { Btn, Card, Chip, Empty, Ico, Input, Kpi, PageHead, Sel, SkelBlock, TabsBar, Tbl, ListSkel, ListToolbar } from "../../components/ds";
import { EnquiriesPanel } from "../leads/page";
import { parties, whatsapp } from "../../lib/api";
import { receivableAgeing } from "../../lib/alerts";
import { crm } from "../../lib/ext-api";
import { useSession } from "../session";
import { CheckAll, CheckRow, ConfirmDelete, Err, ExportPrint, FSel, Modal, RowMenu, dm, errMsg, exportRows, rs, useLoad, useSelection } from "../_ext/ui";

type Tab = "dues" | "today" | "week" | "overdue" | "done";
const day = (d: Date) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
const hm = (d: Date) => `${String(d.getHours()).padStart(2, "0")}:${String(d.getMinutes()).padStart(2, "0")}`;
const when = (iso: string) => { const d = new Date(iso); return day(d) === day(new Date()) ? `Today ${hm(d)}` : `${dm(day(d))} ${hm(d)}`; };
/** Each open call is in exactly one tab: Overdue (its time has passed), Today (later today), This week (tomorrow to 7 days). */
function inTab(r: FollowupRow, tab: Tab, now: Date): boolean {
  const due = new Date(r.dueAt), d = day(due), t0 = day(now), wk = day(new Date(now.getTime() + 7 * 86400_000));
  if (tab === "overdue") return due.getTime() < now.getTime();
  if (tab === "today") return d === t0 && due.getTime() >= now.getTime();
  return d > t0 && d <= wk;
}
const local = (iso?: string) => { const d = iso ? new Date(iso) : new Date(Date.now() + 3600_000); return `${day(d)}T${hm(d)}`; };

type View = "collections" | "enquiries" | "tasks";

/** One place for who to call: Collections (customers who owe), Enquiries (leads) and Tasks (calls and reminders you set yourself). */
export default function Followups() { return <Suspense><FollowupsView /></Suspense>; }

function FollowupsView() {
  const s = useSession();
  const { data, error, reload } = useLoad(() => crm.followups(s.team.id), [s.team.id]);
  const start = useSearchParams().get("tab");
  const dues = s.can("reports", "view"); // who owes what comes from the reports
  const [view, setView] = useState<View>(start === "enquiries" ? "enquiries" : start === "tasks" ? "tasks" : dues ? "collections" : "enquiries");
  const [tab, setTab] = useState<Tab>(view === "tasks" ? "today" : "dues"), [q, setQ] = useState(""), [owner, setOwner] = useState("");
  const { sel, toggle, all } = useSelection();
  const [edit, setEdit] = useState<FollowupRow | "new" | null>(null), [err, setErr] = useState<string>(), [del, setDel] = useState<FollowupRow | null>(null);
  const rows = (data ?? []).filter((r) => !r.done);
  const shown = useMemo(() => {
    const now = new Date();
    if (tab === "done") return (data ?? []).filter((r) => r.done && (!owner || r.ownerName === owner) && (!q || `${r.partyName} ${r.about}`.toLowerCase().includes(q.toLowerCase()))).sort((a, b) => b.dueAt.localeCompare(a.dueAt)).slice(0, 200);
    return rows.filter((r) => inTab(r, tab, now) && (!owner || r.ownerName === owner) && (!q || `${r.partyName} ${r.about}`.toLowerCase().includes(q.toLowerCase())));
  }, [rows, data, tab, owner, q]);
  const count = (t: Tab) => { const now = new Date(); return rows.filter((r) => inTab(r, t, now)).length; };
  const [undo, setUndo] = useState<FollowupRow | null>(null);
  const done = async (r: FollowupRow) => { try { await crm.setFollowup(s.team.id, r.id, { done: true }); setUndo(r); setTimeout(() => setUndo((u) => (u?.id === r.id ? null : u)), 8000); await reload(); } catch (e) { setErr(errMsg(e)); } };
  const arc = useArchive("followup", reload);
  return (
    <>
      <PageHead title="Follow-ups" sub="Who to call today: customers who owe, enquiries and your tasks" primary={{ label: "Add follow-up", onClick: () => setEdit("new"), hidden: !(view === "tasks" && s.can("crm", "create")) }} />
      <Err>{error ?? err}</Err>
      <TabsBar items={[...(dues ? [{ id: "collections", label: "Collections" }] : []), { id: "enquiries", label: "Enquiries" }, { id: "tasks", label: "Tasks" }]} value={view} onChange={(v) => { setView(v as View); setTab(v === "collections" ? "dues" : tab === "dues" ? "today" : tab); }} />
      {view === "enquiries" ? <EnquiriesPanel /> : view === "collections" ? <PaymentDues all={data ?? []} reload={reload} /> : <>
      <TabsBar items={[{ id: "today", label: `Today ${count("today")}` }, { id: "week", label: `This week ${count("week")}` }, { id: "overdue", label: `Overdue ${count("overdue")}` }, { id: "done", label: "Done" }]} value={tab} onChange={(v) => setTab(v as Tab)} />
      <ListToolbar archive={arc} search={{ value: q, onChange: setQ, placeholder: "Search party or lead" }} active={owner ? 1 : 0} filters={<FSel label="Owner" value={owner} onChange={setOwner} options={[{ v: "", label: "All people" }, ...[...new Set(rows.map((r) => r.ownerName).filter(Boolean))].sort().map((p) => ({ v: p, label: p }))]} />} actions={<ExportPrint onExport={() => exportRows("follow-ups.csv", ["When", "Party", "About", "Owner"], shown.map((r) => [r.dueAt, r.partyName, r.about, r.ownerName]))} />} />
      {arc.on ? <ArchiveRows a={arc} q={q} /> : <>
      {!data && !error ? <ListSkel cols={[4,14,22,26,14,8,8]} /> : shown.length === 0 ? <Card><Empty>Nothing due here.</Empty></Card> : (
        <Tbl cards compact={{ t: "Party", s: "When", u: "Owner", v: "About" }} min={760} head={[{ label: <CheckAll ids={shown.map((r) => r.id)} sel={sel} all={all} />, w: 44 }, { label: "When" }, { label: "Party" }, { label: "About" }, { label: "Owner" }, { label: <span className="sr">Call</span> }, { label: <span className="sr">Actions</span>, w: 56 }]}>
          {shown.map((r) => (
            <tr key={r.id} className={sel.has(r.id) ? "sel" : undefined}>
              <td><CheckRow id={r.id} sel={sel} toggle={toggle} /></td><td className="b">{when(r.dueAt)}</td><td>{r.partyName}</td><td>{r.about}</td><td>{r.ownerName}</td>
              <td>{r.done ? <button type="button" className="xt-act" onClick={() => void crm.setFollowup(s.team.id, r.id, { done: false }).then(reload, (e) => setErr(errMsg(e)))}>Reopen</button> : <button type="button" className="xt-act" onClick={() => void done(r)}>{r.kind === "reminder" ? "Remind" : "Call"} done</button>}</td>
              <td className="r">{(s.can("crm", "edit") || s.can("crm", "delete")) && <RowMenu items={[...(s.can("crm", "edit") ? [{ label: "Edit", onClick: () => setEdit(r) }, { label: "Mark done", onClick: () => void done(r) }] : []), ...(s.can("crm", "delete") ? [{ label: "Delete follow-up", danger: true, onClick: () => setDel(r) }] : [])]} />}</td>
            </tr>
          ))}
        </Tbl>
      )}
      </>}
      </>}
      {undo && <p role="status" style={{ position: "fixed", insetInline: 0, bottom: 20, margin: "0 auto", width: "fit-content", background: "#16302A", color: "#fff", padding: "8px 16px", borderRadius: 999, zIndex: 60 }}>Marked done. <button type="button" className="lnk" style={{ color: "#fff", textDecoration: "underline" }} onClick={() => { const u = undo; setUndo(null); void crm.setFollowup(s.team.id, u.id, { done: false }).then(() => reload()); }}>Undo</button></p>}
      {del && <ConfirmDelete title="Delete this follow-up?" text={`${del.partyName}: ${del.about || "follow-up"}. ${toArchive()}`} onClose={() => setDel(null)} onConfirm={async () => { await crm.deleteFollowup(s.team.id, del.id); setDel(null); await reload(); }} />}
      {edit && <FuForm row={edit === "new" ? undefined : edit} onClose={() => setEdit(null)} onSaved={() => { setEdit(null); void reload(); }} />}
    </>
  );
}

type PartyHit = { name: string; sub: string; tag: string; leadId?: string };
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
        <Pick<PartyHit> label="Party" value={f.partyName} placeholder="Type a customer or lead name" onText={(t) => setF((x) => ({ ...x, partyName: t }))} onPick={(h) => setF((x) => ({ ...x, partyName: h.name, leadId: h.leadId ?? "" }))}
          text={(h) => <><span className="pk-main"><span className="pk-name">{h.name}</span>{h.sub && <span className="pk-sub">{h.sub}</span>}</span><span className="pk-tag">{h.tag}</span></>}
          load={async (t, sig) => { const k = t.trim().toLowerCase(); const ps: PartyHit[] = (await parties.list(s.team.id, { q: t.trim() }, sig)).items.map((p) => ({ name: p.name, sub: [p.phone, p.city].filter(Boolean).join(" · "), tag: p.kinds.includes("customer") ? "Customer" : p.kinds.includes("vendor") ? "Supplier" : "Party" })); const ls: PartyHit[] = (leads.data ?? []).filter((l) => !k || l.name.toLowerCase().includes(k)).map((l) => ({ name: l.name, sub: "", tag: "Lead", leadId: l.id })); const seen = new Set<string>(); return [...ps, ...ls].filter((h) => !seen.has(h.name) && seen.add(h.name)).slice(0, 12); }} />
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

/** Payment follow-ups, the way the books chase dues: customers with overdue GST invoices, a level by how late, last contact, and the date they promised. CH dues are included only for people who may see the second book. */
function PaymentDues({ all, reload }: { all: FollowupRow[]; reload: () => Promise<unknown> | void }) {
  const s = useSession();
  const today = day(new Date());
  const dues = useLoad(() => receivableAgeing(s.team.id, today, s.team.ch).then((r) => r.filter((x) => x.d1_30 + x.d31_60 + x.d61_90 + x.d90 > 0)), [s.team.id]);
  const archivedOwing = (dues.data ?? []).filter((x) => x.archived);
  const [phones, setPhones] = useState<Record<string, string>>({});
  const [connected, setConnected] = useState(false);
  useEffect(() => { void whatsapp.status(s.team.id).then((x) => setConnected(!!x.connected), () => setConnected(false)); }, [s.team.id]);
  useEffect(() => { void (async () => { const m: Record<string, string> = {}; let cur: string | undefined; for (let n = 0; n < 6; n++) { const r = await parties.list(s.team.id, { kind: "customer", hasBalance: "1", cursor: cur }).catch(() => null); if (!r) break; r.items.forEach((p) => { m[p.id] = p.phone; }); if (!r.nextCursor) break; cur = r.nextCursor; } setPhones(m); })(); }, [s.team.id]);
  const [q, setQ] = useState(""), [lvl, setLvl] = useState(""), [call, setCall] = useState<(AgeingRow & { lv: number }) | null>(null), [err, setErr] = useState<string>(), [picked, setPicked] = useState<Set<string>>(new Set()), [queue, setQueue] = useState<string[] | null>(null);
  const rows = useMemo(() => (dues.data ?? []).filter((x) => !x.archived).map((r) => {
    const mine = all.filter((f) => (f.partyId ? f.partyId === r.partyId : f.partyName === r.name));
    const broken = !mine.some((f) => !f.done && f.kind === "reminder" && f.about.startsWith("Promised to pay") && f.dueAt.slice(0, 10) >= today) && mine.find((f) => !f.done && f.kind === "reminder" && f.about.startsWith("Promised to pay") && f.dueAt.slice(0, 10) < today);
    const open = mine.filter((f) => !f.done && f.kind === "reminder" && f.about.startsWith("Promised to pay") && f.dueAt.slice(0, 10) >= today).sort((a, b) => a.dueAt.localeCompare(b.dueAt))[0];
    const said = !open && mine.find((f) => f.done && /^promised to pay/i.test(f.about) && f.dueAt.slice(0, 10) >= new Date(Date.now() - 7 * 86400_000).toLocaleDateString("en-CA", { timeZone: "Asia/Kolkata" }));
    const last = mine.filter((f) => f.done).sort((a, b) => b.dueAt.localeCompare(a.dueAt))[0];
    return { ...r, over: r.d1_30 + r.d31_60 + r.d61_90 + r.d90, lv: levelOf(r), open, said: !!said, last, broken: broken ? broken.dueAt.slice(0, 10) : "" };
  }).filter((r) => (!lvl || String(r.lv) === lvl) && (!q || r.name.toLowerCase().includes(q.toLowerCase()))), [dues.data, all, lvl, q, today]);
  const total = rows.reduce((a, r) => a + r.over, 0), toChase = rows.filter((r) => !r.open && !r.said).length, promised = rows.filter((r) => r.open || r.said).length;
  const log = async (r: { name: string; partyId: string; over: number; lv: number }, kind: "call" | "reminder", about: string, promise?: string) => {
    try {
      const now = new Date().toISOString();
      const made = await crm.addFollowup(s.team.id, { partyName: r.name, partyId: r.partyId, dueAt: now, about, kind, ownerName: "" }) as { id?: string } | undefined;
      if (made?.id) await crm.setFollowup(s.team.id, made.id, { done: true });
      if (promise) await crm.addFollowup(s.team.id, { partyName: r.name, partyId: r.partyId, dueAt: new Date(`${promise}T10:00`).toISOString(), about: `Promised to pay, ${rs(r.over)} overdue`, kind: "reminder", ownerName: "" });
      await reload();
    } catch (e) { setErr(errMsg(e)); }
  };
  return (
    <>
      <Err>{dues.error ?? err}</Err>
      <ListToolbar search={{ value: q, onChange: setQ, placeholder: "Search customer" }} active={lvl ? 1 : 0} filters={<FSel label="Level" value={lvl} onChange={setLvl} options={[{ v: "", label: "All levels" }, { v: "1", label: "Level 1, 1 to 30 days" }, { v: "2", label: "Level 2, 31 to 60 days" }, { v: "3", label: "Level 3, over 60 days" }]} />} actions={<ExportPrint onExport={() => exportRows("payment-dues.csv", ["Customer", "Overdue", "Oldest", "Level"], rows.map((r) => [r.name, String(r.over), oldest(r), LEVELS[r.lv]![0]]))} />} />
      {picked.size > 0 && <div className="selbar" role="status"><span><b>{picked.size}</b> selected</span><Btn onClick={() => setQueue([...picked])}>Send WhatsApp reminder to {picked.size}</Btn><Btn kind="secondary" onClick={() => setPicked(new Set())}>Clear</Btn></div>}
      {rows.length === 0 ? <Card>{dues.data ? <Empty>No overdue payments. Nothing to chase.</Empty> : <SkelBlock lines={5} />}</Card> : (
        <Tbl cards compact={{ t: "Customer", a: "Overdue", s: "Oldest", p: "Next action", v: "Last contact" }} min={900} head={[{ label: <input type="checkbox" aria-label="Select all" checked={picked.size > 0 && picked.size === rows.filter((r) => phones[r.partyId]).length} onChange={(e) => setPicked(e.target.checked ? new Set(rows.filter((r) => phones[r.partyId]).map((r) => r.partyId)) : new Set())} />, w: 44 }, { label: "Customer" }, { label: "Overdue", right: true }, { label: "Oldest" }, { label: "Level" }, { label: "Last contact" }, { label: "Next action" }, { label: <span className="sr">Actions</span> }]}>
          {rows.map((r) => (
            <tr key={r.partyId}>
              <td><input type="checkbox" aria-label={`Select ${r.name}`} disabled={!phones[r.partyId]} checked={picked.has(r.partyId)} onChange={(e) => setPicked((o) => { const n = new Set(o); if (e.target.checked) n.add(r.partyId); else n.delete(r.partyId); return n; })} /></td>
              <td className="b"><Link href={`/app/parties/${r.partyId}`}>{r.name}</Link><small style={{ display: "block", color: "var(--mut)", fontWeight: 400 }}>{phones[r.partyId] || "No phone saved"}</small></td>
              <td className="r">{rs(r.over)}</td><td>{oldest(r)}</td>
              <td><Chip tone={TONE[r.lv]}>{r.lv}. {LEVELS[r.lv]![1]}</Chip></td>
              <td>{r.last ? `${dm(r.last.dueAt.slice(0, 10))}: ${r.last.about}` : "Not contacted"}</td>
              <td>{r.open ? <Chip tone="green">Promised {dm(r.open.dueAt.slice(0, 10))}</Chip> : r.said ? <Chip tone="green">Promised, no date</Chip> : r.broken ? <Chip tone="red">Promise broken ({dm(r.broken)})</Chip> : <Chip tone="yellow">Needs action</Chip>}</td>
              <td className="r fu-acts">
                {phones[r.partyId] ? <>
                  <a className="tbtn icon" href={`tel:${phones[r.partyId]}`} aria-label={`Call ${r.name}`} title={`Call ${r.name}`}><Ico n="phone" /></a>
                  {connected
                    ? <Btn kind="secondary" onClick={() => { if (!window.confirm(`Send a payment reminder for ${rs(r.over)} to ${r.name} from your WhatsApp Business number?`)) return; setErr(undefined); void whatsapp.paymentReminder(s.team.id, { partyId: r.partyId, amount: r.over, dueText: new Date().toLocaleDateString("en-IN", { day: "2-digit", month: "short", year: "numeric" }) }).then((x) => { if (x.sent) { if (s.can("crm", "create")) void log(r, "reminder", "WhatsApp reminder sent from the business number"); } else setErr(x.error ?? "Could not send the reminder."); }, (e) => setErr(errMsg(e))); }}>WhatsApp</Btn>
                    : <a className="btn secondary" target="_blank" rel="noreferrer" aria-label={`WhatsApp reminder to ${r.name}`} href={whatsappLink(phones[r.partyId], `Dear ${r.name}, a gentle reminder: ${rs(r.over)} is overdue (oldest ${oldest(r)}). Please arrange the payment. Thank you.`)} onClick={() => { if (s.can("crm", "create")) void log(r, "reminder", "Opened WhatsApp to remind them (not confirmed as sent)"); }}>WhatsApp</a>}
                </> : null}
                {s.can("crm", "create") && <Btn kind="secondary" onClick={() => setCall(r)}>Log call</Btn>}
              </td>
            </tr>
          ))}
        </Tbl>
      )}
      <div className="kpis">
        <Kpi tone="red" label="Overdue in total" value={rs(total)} note={archivedOwing.length ? `Past due, including opening balances. ${archivedOwing.length} archived customer${archivedOwing.length === 1 ? "" : "s"} owing ${rs(archivedOwing.reduce((a, x) => a + x.d1_30 + x.d31_60 + x.d61_90 + x.d90, 0))} are not listed` : "Past due, including opening balances"} />
        <Kpi tone="orange" label="Customers to chase" value={toChase} note="no promise date yet" />
        <Kpi tone="green" label="Promised to pay" value={promised} note="waiting for their date" />
      </div>
      {queue && <ReminderQueue ids={queue} rows={rows} phones={phones} onDone={() => { setQueue(null); setPicked(new Set()); }} onSent={(r) => { if (s.can("crm", "create")) void log(r, "reminder", "Opened WhatsApp to remind them (not confirmed as sent)"); }} />}
      {call && <CallLog row={call} onClose={() => setCall(null)} onSave={async (note, promise) => { await log({ name: call.name, partyId: call.partyId, over: call.d1_30 + call.d31_60 + call.d61_90 + call.d90, lv: call.lv }, "call", note, promise); setCall(null); }} />}
    </>
  );
}

/** WhatsApp opens one chat at a time (a browser will not open many at once): this steps through the chosen customers, Send opens the chat with the reminder filled in. */
function ReminderQueue({ ids, rows, phones, onDone, onSent }: { ids: string[]; rows: (AgeingRow & { over: number; lv: number })[]; phones: Record<string, string>; onDone: () => void; onSent: (r: { name: string; partyId: string; over: number; lv: number }) => void }) {
  const list = ids.map((id) => rows.find((r) => r.partyId === id)).filter((r): r is NonNullable<typeof r> => !!r && !!phones[r.partyId]);
  const [i, setI] = useState(0);
  const r = list[i];
  const msg = r ? `Dear ${r.name}, a gentle reminder: ${rs(r.over)} is overdue (oldest ${oldest(r)}). Please arrange the payment. Thank you.` : "";
  return (
    <Modal title={`Reminders, ${Math.min(i + 1, list.length)} of ${list.length}`} onClose={onDone} footer={<><Btn kind="secondary" onClick={onDone}>Stop</Btn>{r && <Btn kind="secondary" onClick={() => setI(i + 1)}>Skip</Btn>}</>}>
      {!r ? <><p style={{ margin: 0 }}>All done. {list.length} reminder{list.length === 1 ? "" : "s"} opened.</p><Btn onClick={onDone}>Close</Btn></> : (
        <>
          <p style={{ margin: 0 }}><b>{r.name}</b>, {phones[r.partyId]}</p>
          <p className="hint" style={{ margin: "6px 0" }}>{msg}</p>
          <a className="btn" target="_blank" rel="noreferrer" href={whatsappLink(phones[r.partyId]!, msg)} onClick={() => { onSent(r); setI(i + 1); }}>Open WhatsApp and go to next</a>
        </>)}
    </Modal>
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
