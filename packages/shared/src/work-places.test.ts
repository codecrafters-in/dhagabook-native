import { describe, expect, it } from "vitest";
import { distanceText, findMapLink, mapLinkName, metersBetween, nearestPlace, parsePoint, punchInProblem, spotText } from "./work-places";

const shop = { name: "Shop", lat: 21.17, lng: 72.83, radiusM: 500 }, godown = { name: "Godown", lat: 21.2, lng: 72.83, radiusM: 1000 };
const north = (m: number) => ({ lat: shop.lat + m / 111_195, lng: shop.lng, accuracyM: 20, mocked: false });

describe("work places", () => {
  it("measures distance", () => {
    expect(metersBetween(shop, north(500))).toBeCloseTo(500, 0);
    // Surat to Mumbai, about 230 km
    expect(metersBetween({ lat: 21.1702, lng: 72.8311 }, { lat: 19.076, lng: 72.8777 }) / 1000).toBeGreaterThan(228);
    expect(metersBetween({ lat: 21.1702, lng: 72.8311 }, { lat: 19.076, lng: 72.8777 }) / 1000).toBeLessThan(236);
    expect([499.6, 1200, 2000, 15_400].map(distanceText)).toEqual(["500 m", "1.2 km", "2 km", "15 km"]);
  });
  it("lets people in inside the circle and not outside it", () => {
    expect(punchInProblem(north(499), [shop])).toBeNull();
    expect(punchInProblem(north(510), [shop])).toContain("510 m from Shop");
    expect(punchInProblem(north(3000), [shop, godown])).toBeNull(); // near the other place
    expect(punchInProblem(undefined, [])).toBeNull();
  });
  it("refuses no location, a fake one and one too rough to tell", () => {
    expect(punchInProblem(undefined, [shop])).toContain("Turn on location");
    expect(punchInProblem({ ...north(0), mocked: true }, [shop])).toContain("fake location");
    expect(punchInProblem({ ...north(0), accuracyM: 2000 }, [shop])).toContain("2 km");
  });
  it("prefers the place someone is inside of", () => {
    expect(nearestPlace(north(600), [shop, { ...shop, name: "Mill", lat: shop.lat + 1500 / 111_195, radiusM: 1000 }])).toMatchObject({ place: { name: "Mill" }, inside: true });
  });
  it("says where a punch was", () => {
    const s = { place: "Shop", distanceM: 40, inside: true, lat: 1, lng: 1, accuracyM: 5 };
    expect(spotText(s)).toBe("At Shop");
    expect(spotText({ ...s, inside: false, distanceM: 1200 })).toBe("1.2 km from Shop");
    expect(spotText({ ...s, place: null, distanceM: null })).toBe("Location saved");
    expect(spotText(null)).toBe("");
  });
  it("reads a pasted point or Google Maps link", () => {
    const p = { lat: 21.17, lng: 72.83 };
    for (const x of ["21.17, 72.83", "(21.17,72.83)", "https://www.google.com/maps?q=21.17,72.83", "https://www.google.com/maps/@21.17,72.83,17z", "https://www.google.com/maps/place/X/@1.5,2.5,17z/data=!3m1!3d21.17!4d72.83", "https://www.google.com/maps/search/?api=1&query=21.17%2C72.83", "https://www.google.com/maps/search/21.17,+72.83?entry=tts"]) expect(parsePoint(x)).toEqual(p);
    for (const x of ["", "Surat", "https://maps.app.goo.gl/AbC123", "121.17, 72.83"]) expect(parsePoint(x)).toBeNull();
  });
  it("finds the link and the name in what Google Maps shares", () => {
    expect(findMapLink("Asha Textiles\nhttps://maps.app.goo.gl/AbC?g_st=ac")).toBe("https://maps.app.goo.gl/AbC?g_st=ac");
    expect(findMapLink("Ring Road, Surat")).toBeNull();
    expect(mapLinkName("https://www.google.com/maps/place/Asha+Textiles,+Surat/data=!4m2")).toBe("Asha Textiles, Surat");
    expect(mapLinkName("https://maps.google.com/?q=Asha+Textiles&ftid=0x1:0x2")).toBe("Asha Textiles");
    expect(mapLinkName("https://www.google.com/maps?q=21.17,72.83")).toBe("");
  });
});
