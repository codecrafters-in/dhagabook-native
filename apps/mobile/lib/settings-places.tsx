import { useRef, useState } from "react";
import { Linking, View } from "react-native";
import { distanceText, findMapLink, mapUrl, parsePoint, roleChoices, type FoundPlace, type TeamRole, type WorkPlace } from "@dhagabook/shared";
import { useAccess } from "./access";
import { api } from "./client";
import { friendlyError } from "./errors";
import { useLoad } from "./hooks";
import { AddButton } from "./list";
import { PlaceMap } from "./place-map";
import { Intro } from "./settings-ui";
import { ConfirmSheet } from "./sheets";
import { SheetFrame } from "./ui-forms";
import { MultiChips } from "./ui-items";
import { Async, Button, Card, Chips, Empty, Field, Note, Row, Screen, Txt, t } from "./ui";
import { searchPlace, whereNow, whyText } from "./where";

const RADII = [100, 200, 500, 1000, 2000];

/** Work locations: from where each role may punch in. */
export function PlacesSection({ title }: { title: string }) {
  const a = useAccess(), edit = a.can("hr", "edit"), load = useLoad(() => api.get<WorkPlace[]>("/work-places"));
  const own = useLoad(() => api.get<TeamRole[]>("/roles").catch(() => [] as TeamRole[])).data ?? [], roles = roleChoices(own);
  const [open, setOpen] = useState<WorkPlace | "new" | null>(null), [gone, setGone] = useState<WorkPlace | null>(null);
  const who = (p: WorkPlace) => [...p.roles.map((r) => roles.find((c) => c.value === r)?.label).filter(Boolean), ...(p.people ? [`${p.people} by name`] : [])].join(", ") || "Nobody has to be here";
  return (
    <Screen title={title} back="/settings" refresh={load} right={edit ? <AddButton label="Add work location" onPress={() => setOpen("new")} /> : undefined}>
      <Intro>Set where people must be to punch in. A role with no location can punch in from anywhere, and you still see from where.</Intro>
      <Async load={load}>{(l) => l.length === 0 ? <Empty title="No work locations yet" hint={edit ? "Press Add at the top, then search your shop or mark it on the map." : "The owner or a manager can add one."} /> : (
        <Card>{l.map((p, i) => <Row key={p.id} first={i === 0} title={p.name} sub={who(p)} right={distanceText(p.radiusM)} onPress={edit ? () => setOpen(p) : undefined} next={edit} />)}</Card>
      )}</Async>
      <Card title="For one person">
        <Note>Someone who works elsewhere, like a field salesman, can be given another location or be free to punch in from anywhere: open the employee, Edit details, Punch in from.</Note>
      </Card>
      {open ? <PlaceSheet key={open === "new" ? "new" : open.id} place={open === "new" ? undefined : open} roles={roles} onClose={() => setOpen(null)} onDone={() => { setOpen(null); load.reload(); }} onDelete={(p) => { setOpen(null); setGone(p); }} /> : null}
      <ConfirmSheet visible={!!gone} title={`Delete ${gone?.name ?? ""}?`} message="People who had to be here can then punch in from anywhere, unless their role has another location. Past punches stay as they are." confirmLabel="Delete" onConfirm={async () => { if (gone) await api.del(`/work-places/${gone.id}`); load.reload(); }} onClose={() => setGone(null)} />
    </Screen>
  );
}

function PlaceSheet({ place, roles, onClose, onDone, onDelete }: { place?: WorkPlace; roles: ReturnType<typeof roleChoices>; onClose: () => void; onDone: () => void; onDelete: (p: WorkPlace) => void }) {
  const [name, setName] = useState(place?.name ?? ""), [at, setAt] = useState<{ lat: number; lng: number; off?: number } | null>(place ?? null), [radius, setRadius] = useState(place?.radiusM ?? 500);
  const [picked, setPicked] = useState<string[]>(place ? place.roles.filter((r) => roles.some((c) => c.value === r)) : ["employee"]), [q, setQ] = useState(""), [told, setTold] = useState(""), run = useRef(0);
  const [err, setErr] = useState(""), [busy, setBusy] = useState(false), [finding, setFinding] = useState(false), url = at ? mapUrl(at) : null;
  async function here() {
    const me = ++run.current; setErr(""); setTold(""); setFinding(true);
    try { const w = await whereNow(); if (me !== run.current) return; if ("at" in w) { setAt({ lat: w.at.lat, lng: w.at.lng, off: Math.round(w.at.accuracyM) }); setQ(""); } else setErr(whyText(w)); } finally { if (me === run.current) setFinding(false); }
  }
  /** Numbers, a Google Maps link (the server opens short ones), or a name or address to look up. Only the latest search counts. */
  async function find(v: string) {
    if (!v.trim()) return;
    const me = ++run.current; setErr(""); setTold(""); setFinding(true);
    try {
      let p = parsePoint(v), words = v.trim();
      if (!p && findMapLink(v)) {
        const f = await api.post<FoundPlace>("/work-places/find", { link: v });
        p = f.point; words = f.name;
        if (f.name && me === run.current) setName((n) => n || f.name.split(",")[0]!.slice(0, 60));
      }
      const sure = !!p;
      p ??= await searchPlace(words);
      if (me !== run.current) return;
      if (!p) return setErr(`Could not find "${words.slice(0, 80)}". Add the area and city, or move the map and tap your shop.`);
      setAt({ lat: p.lat, lng: p.lng }); setQ(""); setTold(sure ? "Found. Check the pin on the map." : "This is the nearest match and can be wrong. Check the pin, and tap the exact place on the map.");
    } catch (x) { if (me === run.current) setErr(friendlyError(x)); } finally { if (me === run.current) setFinding(false); }
  }
  function typed(v: string) { run.current++; setFinding(false); setQ(v); setErr(""); if (parsePoint(v) || findMapLink(v)) void find(v); }
  function moved(p: { lat: number; lng: number }) { run.current++; setFinding(false); setAt(p); setQ(""); setTold(""); setErr(""); }
  async function save() {
    if (!name.trim()) return setErr("Enter a name, like Shop.");
    if (q.trim()) return setErr("Press Find for what you typed, or clear it.");
    if (!at) return setErr("Set the location first: search it, or tap it on the map.");
    setBusy(true); setErr("");
    const body = { name: name.trim(), lat: at.lat, lng: at.lng, radiusM: radius, roles: picked };
    try { await (place ? api.put(`/work-places/${place.id}`, body) : api.post("/work-places", body)); onDone(); } catch (x) { setErr(friendlyError(x)); } finally { setBusy(false); }
  }
  return (
    <SheetFrame visible title={place ? `Edit ${place.name}` : "New work location"} onClose={onClose} footer={<View style={{ gap: 8 }}>{err ? <Note bad>{err}</Note> : null}<Button label="Save location" onPress={() => void save()} busy={busy} disabled={finding} /></View>}>
      <Field label="Name" value={name} onChangeText={setName} placeholder="Shop, Surat godown" autoCapitalize="words" maxLength={60} />
      <View style={{ gap: 8 }}>
        <Txt size={13} weight="600" tone={t.muted}>Where is it?</Txt>
        <Field accessibilityLabel="Search a place or paste a Google Maps link" value={q} onChangeText={typed} placeholder="Name and area, or Google Maps link" autoCorrect={false} onSubmitEditing={() => void find(q)} />
        {q.trim() ? <Button label={finding ? "Finding…" : "Find"} busy={finding} onPress={() => void find(q)} /> : null}
        {told ? <Note>{told}</Note> : null}
        <PlaceMap at={at} radiusM={radius} onMove={moved} />
        <Note>Tap the map to put the pin on your shop. The circle is how near people must be.</Note>
        <Button kind="ghost" label={finding && !q ? "Finding…" : "I am there now, use this place"} busy={finding} onPress={() => void here()} />
        {at ? <Row first title={`${at.lat.toFixed(5)}, ${at.lng.toFixed(5)}`} sub={at.off !== undefined ? `Exact to about ${distanceText(at.off)}` : "Location is set"} right="See on map" onPress={() => { if (url) void Linking.openURL(url); }} /> : null}
        {at?.off !== undefined && at.off > 100 ? <Note bad>This is not very exact. Stand outside the shop and try again.</Note> : null}
      </View>
      <View style={{ gap: 6 }}>
        <Txt size={13} weight="600" tone={t.muted}>How near must they be?</Txt>
        <Chips value={String(radius)} onChange={(v) => setRadius(Number(v))} items={[...new Set([...RADII, radius])].sort((x, y) => x - y).map((m) => ({ value: String(m), label: distanceText(m) }))} />
      </View>
      <View style={{ gap: 6 }}>
        <Txt size={13} weight="600" tone={t.muted}>Which roles must punch in here?</Txt>
        <MultiChips items={roles.map((r) => ({ value: r.value, label: r.label }))} picked={picked} onChange={setPicked} />
        <Note>{`${picked.length ? "They can punch in only from here. A role with two locations can use either." : "No role chosen: nobody has to be here, except people you set to it by name."} ${roles.find((r) => r.value === "employee")?.label ?? "Employee"} also covers staff who use the shop link and have no login.`}</Note>
      </View>
      {place ? <Button kind="danger" label="Delete location" onPress={() => onDelete(place)} /> : null}
    </SheetFrame>
  );
}
