"use client";
import { ArchiveFold } from "../../components/archive-list";
import { useEffect, useState } from "react";
import { ApiError, stock } from "../../lib/api";
import { useSession } from "../session";
import { Btn, Card, Input, PageHead, Tbl, SkelRows } from "../../components/ds";
import { Modal, useMasters, RenameBtn } from "./ui";

/** Whether a sale may take stock below zero (selling before the purchase is entered). */
function NegativeStock() {
  const s = useSession();
  const [on, setOn] = useState<boolean | null>(null), [err, setErr] = useState<string>(), [saving, setSaving] = useState(false);
  useEffect(() => { void stock.settings(s.team.id).then((r) => setOn(r.allowNegative), () => setOn(null)); }, [s.team.id]);
  if (on === null) return null;
  const toggle = async (v: boolean) => { setSaving(true); setErr(undefined); try { setOn((await stock.setSettings(s.team.id, v)).allowNegative); } catch (e) { setErr(e instanceof ApiError ? e.message : "Could not save. Try again."); } finally { setSaving(false); } };
  return (
    <Card title="Selling more than you have">
      <label className="chk"><input type="checkbox" checked={on} disabled={saving || !s.can("settings", "edit")} onChange={(e) => void toggle(e.target.checked)} />Let a bill go through even when stock is not enough</label>
      <p className="sub" style={{ margin: 0 }}>{on ? "On: a sale can take stock below zero. Enter the purchase later and the count comes right. Stock shows as negative until then." : "Off: a sale is stopped with 'Not enough stock'. Add stock first, or turn this on."}</p>
      {err && <p className="set-err" role="alert">{err}</p>}
    </Card>
  );
}

export function Units() {
  const m = useMasters("units");
  const [open, setOpen] = useState(false);
  const [f, setF] = useState({ name: "", code: "", usedFor: "", convertsTo: "" });
  const close = () => { setOpen(false); setF({ name: "", code: "", usedFor: "", convertsTo: "" }); };
  return (
    <>
      <PageHead title="Units" sub="How you count and sell" crumbs={[{ href: "/app/settings", label: "Settings" }]} primary={{ label: "Add unit", onClick: () => setOpen(true), hidden: !m.canCreate }} />
      {m.error && <p className="set-err" role="alert">{m.error}</p>}
      <NegativeStock />
      <Card>
        <Tbl head={[{ label: "Unit" }, { label: "Short" }, { label: "Used for" }, { label: "Converts to" }, { label: "" }]} min={560}>
          {!m.items && !m.error && <SkelRows cols={5} rows={6} />}
          {(m.items ?? []).map((u) => (
            <tr key={u.id}><td className="b">{u.name}</td><td>{String(u.code)}</td><td>{String(u.usedFor || "–")}</td><td>{String(u.convertsTo || "–")}</td>
              <td className="r">{m.canEdit && <RenameBtn name={u.name} onSave={(n) => m.update(u.id, { name: n })} />}{m.canDelete && <Btn kind="danger" className="sm" aria-label={`Delete ${u.name}`} onClick={() => void m.remove(u.id)}>Delete</Btn>}</td></tr>
          ))}
        </Tbl>
        {m.items?.length === 0 && <p className="empty">No units yet.</p>}
      </Card>
      <ArchiveFold kinds="unit" reload={m.load} />
      {open && (
        <Modal title="Add unit" onClose={close} footer={<><Btn kind="secondary" onClick={close}>Cancel</Btn><Btn disabled={!f.name.trim() || !f.code.trim()} onClick={() => void m.add({ name: f.name, code: f.code, usedFor: f.usedFor, convertsTo: f.convertsTo }).then((ok) => ok && close())}>Save</Btn></>}>
          <div className="set-mb">
            <Input label="Unit" value={f.name} onChange={(e) => setF({ ...f, name: e.target.value })} /><Input label="Short" value={f.code} maxLength={10} onChange={(e) => setF({ ...f, code: e.target.value })} />
            <Input label="Used for" value={f.usedFor} onChange={(e) => setF({ ...f, usedFor: e.target.value })} /><Input label="Converts to" value={f.convertsTo} onChange={(e) => setF({ ...f, convertsTo: e.target.value })} />
          </div>
        </Modal>
      )}
    </>
  );
}
