import { BadGatewayException, BadRequestException } from "@nestjs/common";
import { findMapLink, mapLinkName, parsePoint, type FoundPlace } from "@dhagabook/shared";

/** Only Google's own map addresses are ever opened, at every step, so a link cannot make the server call anything else. */
const HOSTS = /^(maps\.app\.goo\.gl|goo\.gl|(www\.|maps\.)?google\.(com|co\.in))$/;

/** Follows a short Google Maps link to the place it stands for. Reads only where it leads, never the page. */
export async function openMapLink(text: string, get: typeof fetch = fetch): Promise<FoundPlace> {
  let at = findMapLink(text), name = "";
  for (let hop = 0; at && hop < 5; hop++) {
    const point = parsePoint(at);
    name = mapLinkName(at) || name;
    if (point) return { point, name };
    const u: URL = new URL(at);
    if (!HOSTS.test(u.hostname) || u.port || u.username) break;
    u.protocol = "https:";
    let r: Response;
    try { r = await get(u, { redirect: "manual", signal: AbortSignal.timeout(8000) }); } catch { throw new BadGatewayException("Could not reach Google Maps. Try again in a minute."); }
    void r.body?.cancel().catch(() => undefined);
    const to = r.status >= 300 && r.status < 400 ? r.headers.get("location") : null;
    if (r.status >= 400 && !name) throw new BadRequestException("That link did not open. Copy it again from Google Maps.");
    at = to && URL.canParse(to, u) ? new URL(to, u).href : null;
  }
  if (!name) throw new BadRequestException("That is not a link to a place in Google Maps.");
  return { point: null, name };
}
