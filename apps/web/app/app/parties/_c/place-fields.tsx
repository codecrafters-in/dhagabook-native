"use client";
import type { PartyPlace, PartyPlaceInput } from "@dhagabook/shared";
import { api } from "../../../lib/api";
import { Btn, Card, Input } from "../../../components/ds";

/** One extra address or contact on the party form. `id` is set once it is saved; `dirty` means it was changed since. */
export interface PlaceRow extends PartyPlaceInput { key: string; id?: string; dirty?: boolean }

let n = 0;
export const newPlace = (kind: PartyPlaceInput["kind"], label = ""): PlaceRow => ({ key: `n${++n}`, kind, label, contactName: "", phone: "", address: "", city: "", pincode: "", dirty: true });
export const fromPlace = ({ id, ...p }: PartyPlace): PlaceRow => ({ ...p, id, key: id });
export const placeText = (p: Pick<PartyPlaceInput, "address" | "city" | "pincode">) => [p.address, p.city, p.pincode].map((x) => x.trim()).filter(Boolean).join(", ").slice(0, 300);
/** A box that was opened and left empty is not an error, it is simply not saved. */
export const isBlank = (p: PlaceRow) => !p.id && !p.contactName.trim() && !p.phone.trim() && !p.address.trim() && !p.city.trim() && !p.pincode.trim();

/** What stops these from being saved, in words, or nothing. */
export function placesProblem(rows: PlaceRow[]): string | undefined {
  for (const p of rows.filter((x) => !isBlank(x))) {
    const who = p.label.trim() || p.contactName.trim() || (p.kind === "address" ? "the extra address" : "the contact");
    if (p.kind === "address" && !p.address.trim() && !p.city.trim()) return `Write the address for ${who}, or remove it.`;
    if (p.kind === "contact" && !p.contactName.trim() && !p.phone.trim()) return `Write a name or phone number for ${who}, or remove it.`;
    const d = p.phone.replace(/\D/g, "");
    if (d && d.length < 10) return `The phone number for ${who} should have at least 10 digits.`;
  }
}

/** Saves new and changed rows and deletes removed ones. `onStep` hears every finished step, so a retry after a lost connection does not save anything twice. */
export async function syncPlaces(teamId: string, partyId: string, rows: PlaceRow[], gone: string[], onStep: (rows: PlaceRow[], gone: string[]) => void) {
  const base = `/teams/${teamId}/parties/${partyId}/places`, drop = async (id: string) => { await api(`${base}/${id}`, { method: "DELETE", auth: true }); };
  let list = rows, left = gone;
  const known = new Set(rows.flatMap((r) => (r.id ? [r.id] : [])).concat(gone));
  const todo = rows.filter((r) => r.dirty && !isBlank(r));
  if (todo.length) for (const x of await api<PartyPlace[]>(base, { auth: true })) known.add(x.id);
  for (const r of todo) {
    const { key, id, kind, label, contactName, phone, address, city, pincode } = r, body = { kind, label, contactName, phone, address, city, pincode };
    const id2 = (await api<PartyPlace[]>(base, { body, auth: true })).find((x) => !known.has(x.id))?.id;
    if (id2) known.add(id2);
    list = list.map((x) => (x.key === key ? { ...x, id: id2, dirty: false } : x));
    if (id) left = [...left, id]; // the changed one is saved first, then the old one goes
    onStep(list, left);
  }
  for (const id of left) { await drop(id); left = left.filter((x) => x !== id); onStep(list, left); }
}

type Set = (rows: PlaceRow[]) => void;
const change = (rows: PlaceRow[], set: Set, key: string, p: Partial<PlaceRow>) => set(rows.map((x) => (x.key === key ? { ...x, ...p, dirty: true } : x)));

/** Shop, godown, office: as many addresses as the party has. */
export function AddressFields({ rows, set, remove }: { rows: PlaceRow[]; set: Set; remove: (r: PlaceRow) => void }) {
  const mine = rows.filter((r) => r.kind === "address");
  const add = (l: string) => { const same = mine.filter((r) => r.label === l || r.label.startsWith(`${l} `)).length; set([...rows, newPlace("address", l && same ? `${l} ${same + 1}` : l)]); };
  return (
    <>
      {mine.map((r) => (
        <section className="plc" key={r.key} aria-label={r.label || "Another address"}>
          <div className="plc-h"><strong>{r.label || "Another address"}</strong><button type="button" className="lnk plc-x" onClick={() => remove(r)}>Remove</button></div>
          <div className="fgrid">
            <div className="span2"><Input label="Address line" value={r.address} maxLength={300} onChange={(e) => change(rows, set, r.key, { address: e.target.value })} /></div>
            <Input label="City" value={r.city} maxLength={80} onChange={(e) => change(rows, set, r.key, { city: e.target.value })} />
            <Input label="Pincode" inputMode="numeric" value={r.pincode} maxLength={10} onChange={(e) => change(rows, set, r.key, { pincode: e.target.value })} />
            <Input label="Person there" value={r.contactName} maxLength={80} onChange={(e) => change(rows, set, r.key, { contactName: e.target.value })} />
            <Input label="Phone there" type="tel" value={r.phone} maxLength={30} onChange={(e) => change(rows, set, r.key, { phone: e.target.value })} />
            <Input label="Name of this address" value={r.label} maxLength={60} placeholder="Shop, godown 2" onChange={(e) => change(rows, set, r.key, { label: e.target.value })} />
          </div>
        </section>))}
      <div className="plc-add" role="group" aria-label="Add another address">
        {([["Shop", "Shop address"], ["Godown", "Godown address"], ["Office", "Office address"], ["", "Other address"]] as const).map(([l, t]) => <Btn key={t} kind="soft" icon="plus" onClick={() => add(l)}>{t}</Btn>)}
      </div>
    </>
  );
}

/** The people to call: owner, accounts, godown keeper. */
export function ContactFields({ rows, set, remove }: { rows: PlaceRow[]; set: Set; remove: (r: PlaceRow) => void }) {
  const mine = rows.filter((r) => r.kind === "contact");
  return (
    <Card title="More contacts" sub="Other people you talk to there: accounts, purchase, godown">
      {mine.map((r) => (
        <section className="plc" key={r.key} aria-label={r.contactName || "New contact"}>
          <div className="plc-h"><strong>{r.contactName || "New contact"}</strong><button type="button" className="lnk plc-x" onClick={() => remove(r)}>Remove</button></div>
          <div className="fgrid c3">
            <Input label="Name" value={r.contactName} maxLength={80} onChange={(e) => change(rows, set, r.key, { contactName: e.target.value })} />
            <Input label="Phone" type="tel" value={r.phone} maxLength={30} onChange={(e) => change(rows, set, r.key, { phone: e.target.value })} />
            <Input label="Work" value={r.label} maxLength={60} placeholder="Accounts" onChange={(e) => change(rows, set, r.key, { label: e.target.value })} />
          </div>
        </section>))}
      <div className="plc-add"><Btn kind="soft" icon="plus" onClick={() => set([...rows, newPlace("contact")])}>Add a contact</Btn></div>
    </Card>
  );
}
