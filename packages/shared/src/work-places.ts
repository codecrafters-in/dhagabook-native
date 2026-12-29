import { z } from "zod";
import { RoleChoiceSchema } from "./teams";

/** Where staff may punch in: a point on the map, how far around it counts, and the roles that must be there. */
export const WorkPlaceSchema = z.object({
  name: z.string().trim().min(1, "Enter a name").max(60),
  lat: z.number({ message: "Set the location" }).min(-90).max(90), lng: z.number({ message: "Set the location" }).min(-180).max(180),
  radiusM: z.number().int().min(100, "At least 100 m: a phone is not more exact than that").max(10_000, "At most 10 km").default(500),
  /** Ready-made roles or ids of own roles. "employee" also covers staff with no login. */ roles: z.array(RoleChoiceSchema).max(100).default([]),
});
export type WorkPlaceInput = z.infer<typeof WorkPlaceSchema>;
export interface WorkPlace extends WorkPlaceInput { id: string; /** People set to this place by name, whatever their role. */ people: number }

/** What the phone says about where it is. */
export const PunchAtSchema = z.object({ lat: z.number().min(-90).max(90), lng: z.number().min(-180).max(180), accuracyM: z.number().min(0).max(100_000_000).default(0), /** Android says a fake-location app is in use. */ mocked: z.boolean().default(false) });
export type PunchAt = z.infer<typeof PunchAtSchema>;
/** Where a punch was made. The exact point is dropped after 60 days; the place and distance stay. */
export interface PunchSpot { place: string | null; distanceM: number | null; inside: boolean; lat: number | null; lng: number | null; accuracyM: number | null }
/** A place someone must be at to punch in, as they are told it (never the exact point). */
export interface PunchPlace { name: string; radiusM: number }

type Point = { lat: number; lng: number };
/** Metres between two points on the earth. */
export function metersBetween(a: Point, b: Point): number {
  const r = Math.PI / 180, dLat = (b.lat - a.lat) * r, dLng = (b.lng - a.lng) * r;
  const h = Math.sin(dLat / 2) ** 2 + Math.cos(a.lat * r) * Math.cos(b.lat * r) * Math.sin(dLng / 2) ** 2;
  return 2 * 6_371_000 * Math.asin(Math.min(1, Math.sqrt(h)));
}
export const distanceText = (m: number): string => (m < 1000 ? `${Math.round(m)} m` : `${(m / 1000).toFixed(m < 10_000 ? 1 : 0).replace(/\.0$/, "")} km`);
export const placesText = (p: PunchPlace[]): string => p.map((x) => `${distanceText(x.radiusM)} of ${x.name}`).join(", or ");

/** The nearest place to a point; a place it is inside of wins over one that is only closer. */
export function nearestPlace<P extends Point & { radiusM: number }>(at: Point, places: P[]): { place: P; distanceM: number; inside: boolean } | null {
  const all = places.map((place) => { const d = metersBetween(at, place); return { place, distanceM: Math.round(d), inside: d <= place.radiusM }; });
  return all.sort((a, b) => Number(b.inside) - Number(a.inside) || a.distanceM - b.distanceM)[0] ?? null;
}

/** Why this person cannot punch in from here, in words for them; null when they can. No places = they may punch in anywhere. */
export function punchInProblem(at: PunchAt | undefined, places: (Point & PunchPlace)[]): string | null {
  if (!places.length) return null;
  const near = at && nearestPlace(at, places);
  if (!at || !near) return `Turn on location and allow it, then punch in again. You can punch in only within ${placesText(places)}.`;
  if (at.mocked) return "A fake location app is on. Turn it off, then punch in again.";
  if (at.accuracyM > near.place.radiusM) return `Your location is not exact enough (it can be off by ${distanceText(at.accuracyM)}). Allow precise location, use a phone, and try near a window or outside.`;
  return near.inside ? null : `You are ${distanceText(near.distanceM)} from ${near.place.name}. You can punch in only within ${placesText(places)}.`;
}

/** A punch's place in a few words. */
export const spotText = (s: PunchSpot | null | undefined): string => (!s ? "" : s.place && s.distanceM !== null ? (s.inside ? `At ${s.place}` : `${distanceText(s.distanceM)} from ${s.place}`) : "Location saved");
export const mapUrl = (p: { lat: number | null; lng: number | null }): string | null => (p.lat === null || p.lng === null ? null : `https://www.google.com/maps/search/?api=1&query=${p.lat},${p.lng}`);

/** The point in a pasted "21.17, 72.83" or a long Google Maps link (short links hold no numbers: the server opens those). */
export function parsePoint(text: string): Point | null {
  let s = text.trim();
  try { s = decodeURIComponent(s); } catch { /* keep it as typed */ }
  const n = "(-?\\d{1,3}\\.\\d+)";
  const m = new RegExp(`!3d${n}!4d${n}`).exec(s) ?? new RegExp(`[?&](?:q|query|ll|destination)=(?:loc:)?${n},\\s*\\+?${n}`).exec(s) ?? new RegExp(`/maps/(?:search|place)/${n},\\s*\\+?${n}`).exec(s) ?? new RegExp(`@${n},${n}`).exec(s) ?? new RegExp(`^\\(?${n}\\s*[, ]\\s*${n}\\)?$`).exec(s);
  if (!m) return null;
  const lat = Number(m[1]), lng = Number(m[2]);
  return Math.abs(lat) <= 90 && Math.abs(lng) <= 180 ? { lat, lng } : null;
}

/** What a Google Maps link turned out to be. Some links shared from the phone app hold only the name, so the point can be missing. */
export interface FoundPlace { point: Point | null; name: string }
export const MapLinkSchema = z.object({ link: z.string().trim().min(1, "Paste a Google Maps link").max(3000) });
/** The web address in a pasted text (Google's Share gives the name and the link together). */
export const findMapLink = (text: string): string | null => { const u = /https?:\/\/\S+/i.exec(text)?.[0]; return u && URL.canParse(u) ? u : null; };
/** The place name a long Google Maps link carries, if any. */
export function mapLinkName(link: string): string {
  if (!URL.canParse(link)) return "";
  const u = new URL(link), raw = /\/maps\/place\/([^/@]+)/.exec(u.pathname)?.[1];
  let name = u.searchParams.get("q") ?? u.searchParams.get("query") ?? "";
  if (raw) try { name = decodeURIComponent(raw.replace(/\+/g, " ")); } catch { name = ""; }
  return parsePoint(name) ? "" : name.trim().slice(0, 200);
}
