"use client";
import { ArchiveRows, useArchive } from "../../components/archive-list";
import { toArchive } from "../../lib/archive-words";
import { useRouter } from "next/navigation";
import { useEffect, useMemo, useState } from "react";
import { LEAD_STAGES, whatsappLink, type LeadRow } from "@dhagabook/shared";
import { Avatar, Btn, Fab, Card, Chip, Empty, Input, ListToolbar, Sel, TabsBar, Tbl, ListSkel } from "../../components/ds";
import { crm } from "../../lib/ext-api";
import { parties } from "../../lib/api";
import { useSession } from "../session";
import { CheckAll, CheckRow, ConfirmDelete, Err, ExportPrint, FSel, Modal, RowMenu, dmy, errMsg, exportRows, useLoad, useSelection } from "../_ext/ui";

type Tab = "open" | "won" | "lost" | "all";
const TONE = { new: "blue", contacted: "yellow", quote: "purple", won: "green", lost: "grey" } as const;
const LABEL = { new: "New", contacted: "Contacted", quote: "Estimate sent", won: "Won", lost: "Lost" } as const;

/** Old address: enquiries now live on the Follow-ups page, under Enquiries. */
export default function LeadsRedirect() {
  const r = useRouter();
  useEffect(() => { r.replace("/app/followups?tab=enquiries"); }, [r]);
  return null;
}

/** Enquiries (leads): one list with filters, shown inside Follow-ups. */
export function EnquiriesPanel() {
  const s = useSession();
  const { data, error, reload } = useLoad(() => crm.leads(s.team.id), [s.team.id]);
  const [tab, setTab] = useState<Tab>("open"), [q, setQ] = useState(""), [owner, setOwner] = useState(""), [src, setSrc] = useState("");
  const { sel, toggle, all } = useSelection();
  const [edit, setEdit] = useState<LeadRow | "new" | null>(null), [del, setDel] = useState<LeadRow | null>(null);
  const rows = data ?? [];
  const [msg, setMsg] = useState<string>();
  const makeCustomer = async (r: LeadRow) => { setMsg(undefined); try { await parties.create(s.team.id, { name: r.name, kinds: ["customer"], phone: r.phone } as never); await crm.setLead(s.team.id, r.id, { stage: "won" }); setMsg(`${r.name} is now a customer.`); await reload(); } catch (e) { setMsg(errMsg(e)); } };
  const shown = useMemo(() => rows.filter((r) => (tab === "all" || (tab === "open" ? !["won", "lost"].includes(r.stage) : r.stage === tab)) && (!owner || r.ownerName === owner) && (!src || r.source === src) && (!q || `${r.name} ${r.phone}`.toLowerCase().includes(q.toLowerCase()))), [rows, tab, owner, src, q]);
  const uniq = (k: "ownerName" | "source") => [...new Set(rows.map((r) => r[k]).filter(Boolean))].sort();
  const arc = useArchive("lead", reload);
  return (
    <>
      {s.can("crm", "create") && <Fab label="Add lead" onClick={() => setEdit("new")} />}
      <Err>{error}</Err>
      {s.can("crm", "create") && <div className="flex" style={{ justifyContent: "flex-end" }}><Btn icon="plus" className="hide-sm" onClick={() => setEdit("new")}>Add lead</Btn></div>}
      <TabsBar items={[{ id: "open", label: "Open" }, { id: "won", label: "Won" }, { id: "lost", label: "Lost" }, { id: "all", label: "All" }]} value={tab} onChange={(v) => setTab(v as Tab)} />
      <ListToolbar archive={arc} search={{ value: q, onChange: setQ, placeholder: "Search name or phone" }} active={(owner ? 1 : 0) + (src ? 1 : 0)} onClear={() => { setOwner(""); setSrc(""); }}
        filters={<>
          <FSel label="Owner" value={owner} onChange={setOwner} options={[{ v: "", label: "All people" }, ...uniq("ownerName").map((p) => ({ v: p, label: p }))]} />
          <FSel label="Source" value={src} onChange={setSrc} options={[{ v: "", label: "All sources" }, ...uniq("source").map((p) => ({ v: p, label: p }))]} />
        </>} actions={<ExportPrint onExport={() => exportRows("leads.csv", ["Name", "Phone", "Source", "Interest", "Stage", "Owner", "Added"], shown.map((r) => [r.name, r.phone, r.source, r.interest, LABEL[r.stage], r.ownerName, r.createdAt]))} />} />
      {msg && <p className="muted" role="status">{msg}</p>}
      {arc.on ? <ArchiveRows a={arc} q={q} /> : <>
      {!data && !error ? <ListSkel cols={[4,22,14,14,14,12,10]} /> : shown.length === 0 ? <Card><Empty icon="target" add={{ label: "Add a lead", onClick: () => setEdit("new"), hidden: !s.can("crm", "create") }}>No leads here yet.</Empty></Card> : (
        <Tbl cards compact={{ t: "Name", a: "Stage", s: "Phone", d: "Added", u: "Source", v: "Interested in" }} min={860} head={[{ label: shown.length > 1 ? <CheckAll ids={shown.map((r) => r.id)} sel={sel} all={all} /> : "", w: 44 }, { label: "Name" }, { label: "Phone" }, { label: "Source" }, { label: "Interested in" }, { label: "Owner" }, { label: "Added" }, { label: "Stage" }, { label: <span className="sr">Actions</span>, w: 56 }]}>
          {shown.map((r) => (
            <tr key={r.id} className={`clk${sel.has(r.id) ? " sel" : ""}`} onClick={(e) => { if (!s.can("crm", "edit") || (e.target as HTMLElement).closest("a,button,input,select,textarea,label,[role=menu],[role=menuitem],[role=button]")) return; setEdit(r); }}>
              <td><CheckRow id={r.id} sel={sel} toggle={toggle} /></td><td className="b"><span className="cellp"><Avatar name={r.name} />{r.name}</span></td><td>{r.phone}</td><td>{r.source}</td><td>{r.interest}<span className="sz-inline">{r.ownerName ? `${r.interest ? " · " : ""}${r.ownerName}` : ""}</span></td><td>{r.ownerName}</td><td>{dmy(r.createdAt)}</td>
              <td><Chip tone={TONE[r.stage]}>{LABEL[r.stage]}</Chip></td>
              <td className="r">{(s.can("crm", "edit") || s.can("crm", "delete")) && <RowMenu items={[...(s.can("crm", "edit") && s.can("parties", "create") && r.stage !== "won" && r.stage !== "lost" ? [{ label: "Make customer", onClick: () => void makeCustomer(r) }] : []), ...(s.can("crm", "edit") ? [{ label: "Edit", onClick: () => setEdit(r) }] : []), ...LEAD_STAGES.filter((x) => x !== r.stage).map((x) => ({ label: `Move to ${LABEL[x]}`, onClick: () => void crm.setLead(s.team.id, r.id, { stage: x }).then(reload) })).filter(() => s.can("crm", "edit")), ...(s.can("crm", "delete") ? [{ label: "Delete lead", danger: true, onClick: () => setDel(r) }] : [])]} />}</td>
            </tr>
          ))}
        </Tbl>
      )}
      </>}
      {del && <ConfirmDelete title={`Delete ${del.name}?`} text={toArchive("Its follow-ups stay.")} onClose={() => setDel(null)} onConfirm={async () => { await crm.deleteLead(s.team.id, del.id); setDel(null); await reload(); }} />}
      {edit && <LeadForm row={edit === "new" ? undefined : edit} onClose={() => setEdit(null)} onSaved={() => { setEdit(null); void reload(); }} />}
    </>
  );
}

function LeadForm({ row, onClose, onSaved }: { row?: LeadRow; onClose: () => void; onSaved: () => void }) {
  const s = useSession();
  const [f, setF] = useState({ name: row?.name ?? "", phone: row?.phone ?? "", source: row?.source ?? "", interest: row?.interest ?? "", stage: row?.stage ?? "new", ownerName: row?.ownerName ?? "", note: row?.note ?? "" });
  const [err, setErr] = useState<string>(), [busy, setBusy] = useState(false);
  const save = async () => { setBusy(true); setErr(undefined); try { if (row) await crm.setLead(s.team.id, row.id, f); else await crm.addLead(s.team.id, f); onSaved(); } catch (e) { setErr(errMsg(e)); } finally { setBusy(false); } };
  return (
    <Modal title={row ? `Edit ${row.name}` : "Add lead"} onClose={onClose} footer={<><Btn kind="secondary" onClick={onClose}>Cancel</Btn><Btn busy={busy} onClick={() => void save()}>Save</Btn></>}>
      {row && f.phone.trim() && <div className="lead-acts"><a className="btn secondary" href={`tel:${f.phone.trim()}`}>Call</a><a className="btn secondary" target="_blank" rel="noreferrer" href={whatsappLink(f.phone.trim(), `Hello ${f.name || ""}`.trim())}>WhatsApp</a></div>}
      {row && <div className="lead-stages" role="group" aria-label="Stage">{LEAD_STAGES.map((x) => <button type="button" key={x} className={`chipbtn${f.stage === x ? " on" : ""}`} aria-pressed={f.stage === x} onClick={() => setF({ ...f, stage: x })}>{LABEL[x]}</button>)}</div>}
      <div className="fgrid">
        <Input label="Name" value={f.name} maxLength={120} onChange={(e) => setF({ ...f, name: e.target.value })} />
        <Input label="Phone" type="tel" value={f.phone} maxLength={20} onChange={(e) => setF({ ...f, phone: e.target.value })} />
        <Input label="Source" value={f.source} maxLength={60} placeholder="Cash sale, Instagram, Agent" onChange={(e) => setF({ ...f, source: e.target.value })} />
        <Input label="Interested in" value={f.interest} maxLength={120} onChange={(e) => setF({ ...f, interest: e.target.value })} />
        <Sel label="Stage" value={f.stage} onChange={(e) => setF({ ...f, stage: e.target.value as LeadRow["stage"] })}>{LEAD_STAGES.map((x) => <option key={x} value={x}>{LABEL[x]}</option>)}</Sel>
        <Input label="Owner" value={f.ownerName} maxLength={60} onChange={(e) => setF({ ...f, ownerName: e.target.value })} />
        <Input label="Note" value={f.note} maxLength={300} onChange={(e) => setF({ ...f, note: e.target.value })} />
      </div>
      <Err>{err}</Err>
    </Modal>
  );
}
