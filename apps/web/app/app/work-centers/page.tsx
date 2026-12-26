"use client";
import { ArchiveFold } from "../../components/archive-list";
import { toArchive } from "../../lib/archive-words";
import { useState } from "react";
import type { WorkCenterRow } from "@dhagabook/shared";
import { Btn, Card, Chip, Input, PageHead, Tbl } from "../../components/ds";
import { production } from "../../lib/ext-api";
import { useSession } from "../session";
import { PeopleDialog } from "./people";
import { Err, Modal, RowMenu, errMsg, useLoad } from "../_ext/ui";

const SUGGEST = ["Cutting", "Stitching", "Dyeing", "Printing", "Embroidery", "Washing", "Finishing and packing"];

/** The sections of your own place: cutting, dyeing, stitching. A bill of materials lists the steps; each step goes to a section, and the people who work there see only its orders. */
export default function WorkCenters() {
  const s = useSession();
  const { data, error, reload } = useLoad(() => production.workCenters(s.team.id), [s.team.id]);
  const [edit, setEdit] = useState<WorkCenterRow | "new" | null>(null), [msg, setMsg] = useState<string>(), [people, setPeople] = useState<WorkCenterRow>();
  const manage = s.can("hr", "edit");
  const rows = (data ?? []).filter((x) => !x.archived), can = s.can("production", "edit");
  const archive = (r: WorkCenterRow) => { if (!window.confirm(`Delete ${r.name}? ${toArchive()}`)) return; setMsg(undefined); void production.setWorkCenter(s.team.id, r.id, { archived: true }).then(reload, (e) => setMsg(errMsg(e))); };
  return (
    <>
      <PageHead title="Work centers" sub="The sections where the work is done: cutting, dyeing, stitching" primary={{ label: "New work center", onClick: () => setEdit("new"), hidden: !s.can("production", "create") }} />
      <Err>{error ?? msg}</Err>
      {rows.length === 0 && data ? (
        <Card title="Start with your sections">
          <p className="sub" style={{ marginTop: 0 }}>Add each place where a step of the work is done. Then give each step of a bill of materials its section, and tell each worker which section they work in.</p>
          {s.can("production", "create") && <div style={{ display: "flex", gap: 8, flexWrap: "wrap" }}>{SUGGEST.map((n) => <Btn key={n} kind="secondary" onClick={() => void production.addWorkCenter(s.team.id, { name: n }).then(reload, (e) => setMsg(errMsg(e)))}>{n}</Btn>)}</div>}
        </Card>
      ) : (
        <Card>
          <Tbl cards compact={{ t: "Work center", a: "Status", v: "People" }} min={460} head={[{ label: "Work center" }, { label: "People" }, { label: "Status" }, { label: <span className="sr">Actions</span>, w: 56 }]}>
            {rows.map((r) => (
              <tr key={r.id}><td className="b">{r.name}{r.note && <span className="sub" style={{ display: "block" }}>{r.note}</span>}</td><td>{r.staff.length ? r.staff.map((p) => p.name).join(", ") : <span className="sub">Nobody yet</span>}{r.staff.some((p) => !p.hasPin) && <span className="sub late" style={{ display: "block" }}>No PIN: {r.staff.filter((p) => !p.hasPin).map((p) => p.name).join(", ")}</span>}{manage && !r.archived && <button type="button" className="lnk" style={{ display: "block", marginTop: 4 }} onClick={() => setPeople(r)}>{r.staff.length ? "Change people and PINs" : "Add people"}</button>}</td><td>{r.archived ? <Chip tone="grey">Not used</Chip> : <Chip tone="green">In use</Chip>}</td>
                <td className="r">{can && <RowMenu items={[{ label: "Rename", onClick: () => setEdit(r) }, { label: "Delete", danger: true, onClick: () => archive(r) }]} />}</td></tr>
            ))}
          </Tbl>
          <p className="sub" style={{ margin: "10px 0 0" }}>Only the people of a section can start and finish its work, each with their own PIN.</p>
        </Card>
      )}
      <ArchiveFold kinds="section" reload={reload} />
      {people && <PeopleDialog center={people} onClose={() => { setPeople(undefined); void reload(); }} />}
      {edit && <CenterForm row={edit === "new" ? undefined : edit} onClose={() => setEdit(null)} onSaved={() => { setEdit(null); void reload(); }} />}
    </>
  );
}

function CenterForm({ row, onClose, onSaved }: { row?: WorkCenterRow; onClose: () => void; onSaved: () => void }) {
  const s = useSession();
  const [name, setName] = useState(row?.name ?? ""), [note, setNote] = useState(row?.note ?? ""), [err, setErr] = useState<string>(), [busy, setBusy] = useState(false);
  const save = async () => {
    if (!name.trim()) return setErr("Enter a name.");
    setBusy(true); setErr(undefined);
    try { if (row) await production.setWorkCenter(s.team.id, row.id, { name: name.trim(), note }); else await production.addWorkCenter(s.team.id, { name: name.trim(), note }); onSaved(); } catch (e) { setErr(errMsg(e)); setBusy(false); }
  };
  return (
    <Modal title={row ? `Rename ${row.name}` : "New work center"} onClose={onClose} footer={<><Btn kind="secondary" onClick={onClose}>Cancel</Btn><Btn busy={busy} onClick={() => void save()}>Save</Btn></>}>
      <Input label="Name" list="wc-names" value={name} maxLength={80} placeholder="Cutting" onChange={(e) => setName(e.target.value)} />
      <datalist id="wc-names">{SUGGEST.map((n) => <option key={n} value={n} />)}</datalist>
      <Input label="Note (optional)" value={note} maxLength={200} onChange={(e) => setNote(e.target.value)} />
      <Err>{err}</Err>
    </Modal>
  );
}
