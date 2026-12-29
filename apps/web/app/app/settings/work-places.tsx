"use client";
import { useCallback, useEffect, useRef, useState } from "react";
import { distanceText, findMapLink, mapUrl, parsePoint, roleChoices, type TeamRole, type WorkPlace } from "@dhagabook/shared";
import { Btn, Card, Input, PageHead, Sel, SkelRows, Tbl } from "../../components/ds";
import { hr } from "../../lib/ext-api";
import { whereNow } from "../../lib/where";
import { useSession } from "../session";
import { sx } from "./api";
import { errText, Modal } from "./ui";

const RADII = [100, 200, 500, 1000, 2000];

/** Work locations: from where each role may punch in. */
export function WorkPlaces() {
  const s = useSession(), edit = s.can("hr", "edit");
  const [list, setList] = useState<WorkPlace[] | null>(null), [own, setOwn] = useState<TeamRole[]>([]), [err, setErr] = useState<string>(), [open, setOpen] = useState<WorkPlace | "new" | null>(null), [gone, setGone] = useState<WorkPlace | null>(null);
  const load = useCallback(() => { void hr.places(s.team.id).then(setList, (e) => { setErr(errText(e)); setList([]); }); }, [s.team.id]);
  useEffect(load, [load]);
  useEffect(() => { void sx.roles(s.team.id).then(setOwn, () => undefined); }, [s.team.id]);
  const roles = roleChoices(own), who = (p: WorkPlace) => [...p.roles.map((r) => roles.find((c) => c.value === r)?.label).filter(Boolean), ...(p.people ? [`${p.people} by name`] : [])].join(", ") || "Nobody has to be here";
  const remove = (p: WorkPlace) => { setGone(null); setErr(undefined); void hr.deletePlace(s.team.id, p.id).then(load, (e) => setErr(errText(e))); };
  return (
    <>
      <PageHead title="Work locations" sub="Where people must be to punch in. A role with no location can punch in from anywhere, and you still see from where." crumbs={[{ href: "/app/settings", label: "Settings" }]} primary={{ label: "Add work location", onClick: () => setOpen("new"), hidden: !edit }} />
      {err && <p className="set-err" role="alert">{err}</p>}
      <Card>
        <Tbl head={[{ label: "Name" }, { label: "Within" }, { label: "Who must be here" }, { label: <span className="sr">Actions</span> }]} min={560}>
          {!list && <SkelRows cols={4} rows={3} />}
          {(list ?? []).map((p) => (
            <tr key={p.id}><td className="b">{p.name}</td><td>{distanceText(p.radiusM)}</td><td>{who(p)}</td>
              <td className="r"><a href={mapUrl(p)!} target="_blank" rel="noreferrer">Map</a>{" "}{edit && <><Btn kind="secondary" className="sm" aria-label={`Edit ${p.name}`} onClick={() => setOpen(p)}>Edit</Btn>{" "}<Btn kind="danger" className="sm" aria-label={`Delete ${p.name}`} onClick={() => setGone(p)}>Delete</Btn></>}</td></tr>
          ))}
        </Tbl>
        {list?.length === 0 && <p className="empty">No work locations yet.</p>}
      </Card>
      <p className="sub">Someone who works elsewhere, like a field salesman, can be given another location or be free to punch in from anywhere: Employees, Edit details, Punch in from.</p>
      {open && <PlaceForm place={open === "new" ? undefined : open} roles={roles} onClose={() => setOpen(null)} onSaved={() => { setOpen(null); setErr(undefined); load(); }} />}
      {gone && <Modal title={`Delete ${gone.name}?`} onClose={() => setGone(null)} footer={<><Btn kind="secondary" onClick={() => setGone(null)}>Keep</Btn><Btn kind="danger" onClick={() => remove(gone)}>Delete</Btn></>}>
        <p style={{ margin: 0 }}>People who had to be here can then punch in from anywhere, unless their role has another location. Past punches stay as they are.</p>
      </Modal>}
    </>
  );
}

function PlaceForm({ place, roles, onClose, onSaved }: { place?: WorkPlace; roles: ReturnType<typeof roleChoices>; onClose: () => void; onSaved: () => void }) {
  const s = useSession();
  const [name, setName] = useState(place?.name ?? ""), [point, setPoint] = useState(place ? `${place.lat}, ${place.lng}` : ""), [off, setOff] = useState<number>(), [radius, setRadius] = useState(place?.radiusM ?? 500);
  const [picked, setPicked] = useState<string[]>(place ? place.roles.filter((r) => roles.some((c) => c.value === r)) : ["employee"]), [err, setErr] = useState<string>(), [busy, setBusy] = useState(false);
  const at = parsePoint(point) ?? (place && point === `${place.lat}, ${place.lng}` ? place : null);
  const here = async () => { setBusy(true); setErr(undefined); const w = await whereNow(); setBusy(false); if ("at" in w) { setPoint(`${w.at.lat.toFixed(6)}, ${w.at.lng.toFixed(6)}`); setOff(Math.round(w.at.accuracyM)); } else setErr(w.why); };
  const last = useRef("");
  /** A short link from Google's Share button holds no numbers, so the server opens it. */
  const typed = async (v: string) => {
    setPoint(v); setOff(undefined); setErr(undefined); last.current = v;
    if (parsePoint(v) || !findMapLink(v)) return setBusy(false);
    setBusy(true);
    try {
      const f = await hr.findPlace(s.team.id, v);
      if (last.current !== v) return;
      if (f.point) { setPoint(`${f.point.lat}, ${f.point.lng}`); if (f.name) setName((n) => n || f.name.split(",")[0]!.slice(0, 60)); }
      else setErr(`That link has only the name "${f.name}". In Google Maps, right-click the place and copy the numbers that show.`);
    } catch (e) { if (last.current === v) setErr(errText(e)); } finally { if (last.current === v) setBusy(false); }
  };
  const save = async () => {
    if (!name.trim()) return setErr("Enter a name, like Shop.");
    if (!at) return setErr(point.trim() ? "There is no location in that text. In Google Maps, right-click the place and copy the numbers that show." : "Set the location first.");
    setBusy(true); setErr(undefined);
    try { await hr.savePlace(s.team.id, place?.id, { name: name.trim(), lat: at.lat, lng: at.lng, radiusM: radius, roles: picked }); onSaved(); } catch (e) { setErr(errText(e)); setBusy(false); }
  };
  return (
    <Modal title={place ? `Edit ${place.name}` : "Add work location"} onClose={onClose} footer={<><Btn kind="secondary" onClick={onClose}>Cancel</Btn><Btn busy={busy} onClick={() => void save()}>Save</Btn></>}>
      <div className="set-mb">
        <Input label="Name" value={name} maxLength={60} placeholder="Shop, Surat godown" onChange={(e) => setName(e.target.value)} />
        <Input label="Location" value={point} placeholder="21.1702, 72.8311 or a Google Maps link" hint={at ? <>{off !== undefined ? `Exact to about ${distanceText(off)}. ` : ""}<a href={mapUrl(at)!} target="_blank" rel="noreferrer">Check it on the map</a></> : "In Google Maps, press Share and paste the link, or right-click the place and copy the numbers"} onChange={(e) => void typed(e.target.value)} />
        <Btn kind="secondary" busy={busy} onClick={() => void here()}>I am there now, use this place</Btn>
        {off !== undefined && off > 100 && <p className="set-err" role="alert">This is not very exact. A computer often cannot tell; use a phone at the place, or paste it from Google Maps.</p>}
        <Sel label="How near must they be?" value={radius} onChange={(e) => setRadius(Number(e.target.value))}>{[...new Set([...RADII, radius])].sort((a, b) => a - b).map((m) => <option key={m} value={m}>{distanceText(m)}</option>)}</Sel>
        <fieldset style={{ border: 0, padding: 0, margin: 0 }}>
          <legend className="sub" style={{ padding: 0, marginBottom: 6 }}>Which roles must punch in here?</legend>
          <div style={{ display: "flex", flexWrap: "wrap", gap: "8px 16px" }}>
            {roles.map((r) => <label key={r.value} style={{ display: "inline-flex", alignItems: "center", gap: 8, minHeight: 32 }}><input type="checkbox" className="chk2" checked={picked.includes(r.value)} onChange={(e) => setPicked(e.target.checked ? [...picked, r.value] : picked.filter((x) => x !== r.value))} />{r.label}</label>)}
          </div>
        </fieldset>
        <p className="sub" style={{ margin: 0 }}>{roles.find((r) => r.value === "employee")?.label ?? "Employee"} also covers staff who use the attendance link and have no login. With no role chosen, only people you set to it by name must be here.</p>
        {err && <p className="set-err" role="alert">{err}</p>}
      </div>
    </Modal>
  );
}
