import type { PunchAt } from "@dhagabook/shared";

export type Where = { at: PunchAt } | { why: string };
/** Where this device is now. The browser asks the person first; nothing is read until they press a button that needs it. */
export function whereNow(): Promise<Where> {
  return new Promise((ok) => {
    if (!navigator.geolocation) return ok({ why: "This browser cannot tell where you are. Use your phone." });
    navigator.geolocation.getCurrentPosition(
      (p) => ok({ at: { lat: p.coords.latitude, lng: p.coords.longitude, accuracyM: Math.max(0, p.coords.accuracy), mocked: false } }),
      (e) => ok({ why: e.code === e.PERMISSION_DENIED ? "Location is not allowed. Allow it for this site in your browser, then try again." : "Could not find where you are. Turn on location (GPS), go near a window or outside, and try again." }),
      { enableHighAccuracy: true, timeout: 15_000, maximumAge: 30_000 },
    );
  });
}
/** The location to send with a punch. In and out carry it; someone who has to be at a place cannot punch in without it. */
export async function punchWhere(kind: string, mustBeAtPlace: boolean): Promise<{ at?: PunchAt; stop?: string; note?: string }> {
  if (kind !== "in" && kind !== "out") return {};
  const w = await whereNow();
  if ("at" in w) return { at: w.at };
  return kind === "in" && mustBeAtPlace ? { stop: w.why } : { note: `Saved without your location. ${w.why}` };
}
