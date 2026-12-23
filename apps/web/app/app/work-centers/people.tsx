"use client";
import { useState } from "react";
import type { EmployeeRow } from "@dhagabook/shared";
import { Avatar, Btn, Input } from "../../components/ds";
import { hr } from "../../lib/ext-api";
import { useSession } from "../session";
import { Err, Modal, errMsg, useLoad } from "../_ext/ui";

const digits = (v: string) => v.replace(/\D/g, "");
const PIN = /^\d{4,6}$/;

/** Who works in a section, and the PIN each of them starts and finishes work with. A new person can be added here with just a name and a PIN. */
export function PeopleDialog({ center, onClose }: { center: { id: string; name: string }; onClose: () => void }) {
  const s = useSession(), { data, error, reload } = useLoad(() => hr.employees(s.team.id), [s.team.id]);
  const [err, setErr] = useState<string>(), [busy, setBusy] = useState(false), [pinFor, setPinFor] = useState<string>(), [pin, setPin] = useState(""), [name, setName] = useState(""), [newPin, setNewPin] = useState("");
  const rows = (data?.rows ?? []).filter((r) => r.active), here = rows.filter((r) => r.workCenterId === center.id), others = rows.filter((r) => r.workCenterId !== center.id), canPin = s.can("team", "create");
  const run = async (f: () => Promise<unknown>) => { setBusy(true); setErr(undefined); try { await f(); await reload(); return true; } catch (e) { setErr(errMsg(e)); return false; } finally { setBusy(false); } };
  const move = (r: EmployeeRow, to: string | null) => run(() => hr.setEmployee(s.team.id, r.id, { workCenterId: to }));
  const savePin = async (id: string) => { if (!PIN.test(pin)) return setErr("The PIN is 4 to 6 digits."); if (await run(() => hr.setPin(s.team.id, id, pin))) { setPinFor(undefined); setPin(""); } };
  const add = async () => {
    if (!name.trim()) return setErr("Enter the name.");
    if (canPin && !PIN.test(newPin)) return setErr("The PIN is 4 to 6 digits.");
    const ok = await run(async () => { const made = await hr.addEmployee(s.team.id, { name: name.trim(), workCenterId: center.id }) as { id: string }; if (canPin) await hr.setPin(s.team.id, made.id, newPin); });
    if (ok) { setName(""); setNewPin(""); } else void reload();
  };
  return (
    <Modal title={`People of ${center.name}`} onClose={onClose} footer={<Btn onClick={onClose}>Done</Btn>}>
      <p className="sub" style={{ margin: 0 }}>Only they can start and finish the work of {center.name}, each with their own PIN. It is the same PIN they use for attendance.</p>
      <Err>{err ?? error}</Err>
      {data && here.length === 0 && <p className="warnbox" role="note" style={{ margin: 0 }}>Nobody is in this section yet, so any employee with a PIN can do its work.</p>}
      {here.map((r) => (
        <div key={r.id} className="sf-person">
          <Avatar name={r.name} /><span><b>{r.name}</b><span className={r.hasPin ? "sub" : "sub late"}>{r.hasPin ? "PIN is set" : "No PIN, cannot work yet"}</span></span>
          {pinFor === r.id
            ? <form onSubmit={(e) => { e.preventDefault(); void savePin(r.id); }}><Input label={`New PIN for ${r.name}`} inputMode="numeric" autoComplete="off" maxLength={6} autoFocus value={pin} onChange={(e) => setPin(digits(e.target.value))} /><Btn type="submit" busy={busy}>Save PIN</Btn></form>
            : <div className="sf-btns">{canPin && <Btn kind="secondary" onClick={() => { setPinFor(r.id); setPin(""); }}>{r.hasPin ? "Change PIN" : "Set PIN"}</Btn>}<Btn kind="secondary" busy={busy} onClick={() => void move(r, null)}>Remove</Btn></div>}
        </div>
      ))}
      {others.length > 0 && <div><b>Your other employees</b>{others.map((r) => <div key={r.id} className="sf-person"><Avatar name={r.name} /><span><b>{r.name}</b><span className="sub">{r.workCenter ? `Now in ${r.workCenter}` : r.role || "Not in a section"}</span></span><Btn kind="secondary" busy={busy} onClick={() => void move(r, center.id)}>{r.workCenter ? "Move here" : "Add here"}</Btn></div>)}</div>}
      {s.can("hr", "create") && <form className="sf-new" onSubmit={(e) => { e.preventDefault(); void add(); }}><b>New employee</b><div><Input label="Name" value={name} maxLength={120} onChange={(e) => setName(e.target.value)} />{canPin && <Input label="PIN (4 to 6 digits)" inputMode="numeric" autoComplete="off" maxLength={6} value={newPin} onChange={(e) => setNewPin(digits(e.target.value))} />}<Btn type="submit" busy={busy}>Add</Btn></div></form>}
    </Modal>
  );
}
