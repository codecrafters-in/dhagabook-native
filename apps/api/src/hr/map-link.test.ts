import { describe, expect, it } from "vitest";
import { openMapLink } from "./map-link";

const web = (pages: Record<string, string | number>) => { const asked: string[] = []; return { asked, get: (async (u: URL) => { asked.push(u.href); const to = pages[u.href]; return typeof to === "string" ? new Response(null, { status: 302, headers: { location: to } }) : new Response("", { status: to ?? 200 }); }) as unknown as typeof fetch }; };
const short = "https://maps.app.goo.gl/AbC";

describe("opening a Google Maps link", () => {
  it("follows a short link to the numbers, also inside shared text", async () => {
    const w = web({ [short]: "https://www.google.com/maps/place/Asha+Textiles/@1.5,2.5,17z/data=!3d21.17!4d72.83" });
    expect(await openMapLink(`Asha Textiles\n${short}`, w.get)).toEqual({ point: { lat: 21.17, lng: 72.83 }, name: "Asha Textiles" });
    expect(w.asked).toEqual([short]);
  });
  it("gives the name when the link holds no numbers", async () => {
    expect(await openMapLink(short, web({ [short]: "https://maps.google.com/?q=Asha+Textiles,+Surat&ftid=0x1:0x2" }).get)).toEqual({ point: null, name: "Asha Textiles, Surat" });
  });
  it("never opens anything but Google Maps", async () => {
    for (const bad of ["http://169.254.169.254/latest", "https://evil.example/maps/place/X", "https://maps.app.goo.gl.evil.example/x", "https://maps.app.goo.gl:8443/x", "https://a@maps.app.goo.gl/x"]) {
      const direct = web({}); await openMapLink(bad, direct.get).catch(() => null); expect(direct.asked).toEqual([]);
      const w = web({ [short]: bad }); await openMapLink(short, w.get).catch(() => null); expect(w.asked).toEqual([short]);
    }
  });
  it("stops at dead links, loops and other text", async () => {
    await expect(openMapLink(short, web({ [short]: 404 }).get)).rejects.toThrow("did not open");
    const loop = web({ [short]: short }); await expect(openMapLink(short, loop.get)).rejects.toThrow("not a link"); expect(loop.asked).toHaveLength(5);
    await expect(openMapLink("Surat", web({}).get)).rejects.toThrow("not a link");
    await expect(openMapLink(short, (() => Promise.reject(new Error("x"))) as never)).rejects.toThrow("Could not reach");
  });
});
