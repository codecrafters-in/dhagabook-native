import { useState } from "react";
import { Linking, Platform } from "react-native";
import * as Location from "expo-location";
import { mapUrl, placesText, spotText, type MyDay, type PunchAt, type PunchSpot } from "@dhagabook/shared";
import { api } from "./client";
import { friendlyError } from "./errors";
import { Button, Note, Row } from "./ui";

type Where = { at: PunchAt } | { why: "denied" | "off" };
const WHY = { denied: "Location is not allowed for this app. Allow it in your phone's settings.", off: "Your phone could not find where you are. Turn on location (GPS), go near a window or outside, and try again." };

/** Where the phone is now. It is asked for only when someone presses a button that needs it, never in the background. */
export async function whereNow(): Promise<Where> {
  try { if (!(await Location.requestForegroundPermissionsAsync()).granted) return { why: "denied" }; } catch { return { why: "denied" }; }
  let timer: ReturnType<typeof setTimeout> | undefined;
  const slow = new Promise<null>((ok) => { timer = setTimeout(() => ok(null), 15_000); });
  const p = await Promise.race([Location.getCurrentPositionAsync({ accuracy: Location.Accuracy.High }).catch(() => null), slow]) ?? await Location.getLastKnownPositionAsync({ maxAge: 120_000, requiredAccuracy: 200 }).catch(() => null);
  clearTimeout(timer);
  return p ? { at: { lat: p.coords.latitude, lng: p.coords.longitude, accuracyM: Math.max(0, p.coords.accuracy ?? 0), mocked: !!p.mocked } } : { why: "off" };
}
/** Looks a name or address up with the phone's own search. Null when it finds nothing. */
export async function searchPlace(words: string): Promise<{ lat: number; lng: number } | null> {
  try {
    if (!(await Location.requestForegroundPermissionsAsync()).granted) return null; // Android looks up nothing without it
    const p = (await Location.geocodeAsync(words))[0];
    return p ? { lat: p.latitude, lng: p.longitude } : null;
  } catch { return null; }
}
export const whyText = (w: { why: keyof typeof WHY }): string => WHY[w.why];

/** Punching for myself: in and out go with the place they were made at. Without a place to be at, a phone with no location can still punch. */
export function usePunch(d: MyDay | null, reload: () => void) {
  const [busy, setBusy] = useState(false), [finding, setFinding] = useState(false), [err, setErr] = useState(""), [told, setTold] = useState(""), [denied, setDenied] = useState(false);
  async function punch(kind: string) {
    setBusy(true); setErr(""); setTold(""); setDenied(false);
    try {
      let at: PunchAt | undefined;
      if (kind === "in" || kind === "out") {
        setFinding(true);
        const w = await whereNow().finally(() => setFinding(false));
        if ("at" in w) at = w.at;
        else {
          setDenied(w.why === "denied");
          if (kind === "in" && d?.punchPlaces?.length) return setErr(whyText(w));
          setTold(`Saved without your location. ${whyText(w)}`);
        }
      }
      await api.post("/me/attendance/punch", { kind, at }); reload();
    } catch (x) { setTold(""); setErr(friendlyError(x)); } finally { setBusy(false); }
  }
  return { punch, busy, finding, err, told, denied };
}

/** Under the punch buttons: where they must be, what the phone is doing, and what went wrong. */
export function PunchNotes({ d, p }: { d: MyDay; p: ReturnType<typeof usePunch> }) {
  const places = d.punchPlaces ?? [], ask = d.status === "not_in";
  return (
    <>
      {ask && places.length ? <Note>{`You can punch in within ${placesText(places)}.`}</Note> : null}
      {p.finding ? <Note>Finding where you are…</Note> : ask || d.status === "working" ? <Note>Your location is taken only when you punch in or out.</Note> : null}
      {p.err ? <Note bad>{p.err}</Note> : p.told ? <Note>{p.told}</Note> : null}
      {p.denied && Platform.OS !== "web" ? <Button kind="ghost" label="Open phone settings" onPress={() => void Linking.openSettings()} /> : null}
    </>
  );
}

/** Where someone punched in and out, each opening on the map. Nothing when no location came with them. */
export function SpotRows({ inSpot, outSpot, inAt, outAt }: { inSpot?: PunchSpot | null; outSpot?: PunchSpot | null; inAt: string | null; outAt: string | null }) {
  const rows = ([["Punched in", inAt, inSpot], ["Punched out", outAt, outSpot]] as const).filter(([, at]) => at);
  return <>{rows.map(([label, at, s], i) => { const url = s ? mapUrl(s) : null; return <Row key={label} first={i === 0} title={`${label} ${at}`} sub={s ? `${spotText(s)}${s.accuracyM && s.accuracyM > 100 ? ` (may be off by ${s.accuracyM} m)` : ""}` : "No location"} right={url ? "Map" : undefined} onPress={url ? () => void Linking.openURL(url) : undefined} />; })}</>;
}
