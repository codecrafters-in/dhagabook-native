import type { PartyPlace, PartyPlaceInput } from "@dhagabook/shared";

/** One extra address or contact on the party form. `id` is set once it is saved; `dirty` means it was changed since. */
export interface PlaceRow extends PartyPlaceInput { key: string; id?: string; dirty?: boolean }

let n = 0;
export const newPlace = (kind: PartyPlaceInput["kind"], label = ""): PlaceRow => ({ key: `n${++n}`, kind, label, contactName: "", phone: "", address: "", city: "", pincode: "", dirty: true });
export const fromPlace = ({ id, ...p }: PartyPlace): PlaceRow => ({ ...p, id, key: id });
export const placeText = (p: Pick<PartyPlaceInput, "address" | "city" | "pincode">): string => [p.address, p.city, p.pincode].map((x) => x.trim()).filter(Boolean).join(", ").slice(0, 300);
/** A box that was opened and left empty is not an error, it is simply not saved. */
export const isBlank = (p: PlaceRow): boolean => !p.id && !p.contactName.trim() && !p.phone.trim() && !p.address.trim() && !p.city.trim() && !p.pincode.trim();
/** "Shop", and "Shop 2" when there is one already. */
export function nextLabel(rows: PlaceRow[], label: string): string {
  const same = rows.filter((r) => r.kind === "address" && (r.label === label || r.label.startsWith(`${label} `))).length;
  return label && same ? `${label} ${same + 1}` : label;
}

/** What stops these from being saved, in words, or "". */
export function placesProblem(rows: PlaceRow[]): string {
  for (const p of rows.filter((x) => !isBlank(x))) {
    const who = p.label.trim() || p.contactName.trim() || (p.kind === "address" ? "the extra address" : "the contact");
    if (p.kind === "address" && !p.address.trim() && !p.city.trim()) return `Write the address for ${who}, or remove it.`;
    if (p.kind === "contact" && !p.contactName.trim() && !p.phone.trim()) return `Write a name or phone number for ${who}, or remove it.`;
    const d = p.phone.replace(/\D/g, "");
    if (d && d.length < 10) return `The phone number for ${who} should have at least 10 digits.`;
  }
  return "";
}

export interface PlacesApi { list: () => Promise<PartyPlace[]>; add: (body: PartyPlaceInput) => Promise<PartyPlace[]>; remove: (id: string) => Promise<unknown> }
/** Saves new and changed rows and deletes removed ones. `onStep` hears every finished step, so a retry after a lost connection does not save anything twice. */
export async function syncPlaces(api: PlacesApi, rows: PlaceRow[], gone: string[], onStep: (rows: PlaceRow[], gone: string[]) => void): Promise<void> {
  let list = rows, left = gone;
  const known = new Set(rows.flatMap((r) => (r.id ? [r.id] : [])).concat(gone));
  const todo = rows.filter((r) => r.dirty && !isBlank(r));
  if (todo.length) for (const x of await api.list()) known.add(x.id);
  for (const { key, id, dirty: _d, ...body } of todo) { // eslint-disable-line @typescript-eslint/no-unused-vars -- the rest is what is sent
    const made = (await api.add(body)).find((x) => !known.has(x.id))?.id;
    if (made) known.add(made);
    list = list.map((x) => (x.key === key ? { ...x, id: made, dirty: false } : x));
    if (id) left = [...left, id]; // the changed one is saved first, then the old one goes
    onStep(list, left);
  }
  for (const id of left) { await api.remove(id); left = left.filter((x) => x !== id); onStep(list, left); }
}
