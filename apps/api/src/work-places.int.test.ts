import { afterAll, beforeAll, describe, expect, it } from "vitest";
import type { EmployeeList, EmployeeLog, MyDay, TodayRow, WorkPlace } from "@dhagabook/shared";
import { bootApi, type TestApi } from "./testing/api";

let api: TestApi;
let o: Awaited<ReturnType<TestApi["newOwner"]>>, other: Awaited<ReturnType<TestApi["newOwner"]>>;
type Who = { token: string };
const call = <R = any>(method: string, path: string, body?: unknown, t: Who = o) => api.call<R>(method, `/teams/${o.teamId}${path}`, { token: t.token, body }); // eslint-disable-line @typescript-eslint/no-explicit-any
const shop = { lat: 21.17, lng: 72.83 };
/** A phone this many metres north of the shop. */
const at = (m: number, more: object = {}) => ({ lat: shop.lat + m / 111_195, lng: shop.lng, accuracyM: 15, ...more });
const month = new Date().toLocaleDateString("en-CA", { timeZone: "Asia/Kolkata" }).slice(0, 7);

async function person(name: string, role: string, more: object = {}): Promise<Who & { id: string }> {
  const email = api.uniqueEmail(name.toLowerCase()), password = "work-place-pass-1";
  const id = (await call("POST", "/employees", { name, basic: 1000, login: { email, password, role }, ...more })).body.id as string;
  const li = await api.call<{ accessToken: string }>("POST", "/auth/login", { body: { email, password } });
  return { id, token: (await api.call<{ accessToken: string }>("POST", `/teams/${o.teamId}/switch`, { token: li.body.accessToken })).body.accessToken };
}
const punch = (who: Who, kind: string, where?: object) => call("POST", "/me/attendance/punch", { kind, at: where }, who);

beforeAll(async () => { api = await bootApi(); o = await api.newOwner("wplace"); other = await api.newOwner("wplace2"); });
afterAll(async () => { await api.app.close(); });

describe("work locations", () => {
  let place: string;
  it("are kept by people who may edit staff, and checked", async () => {
    expect((await call("POST", "/work-places", { name: "Shop", ...shop, radiusM: 20 })).status).toBe(400);
    expect((await call("POST", "/work-places", { name: "Shop", lat: 95, lng: 1 })).status).toBe(400);
    place = (await call("POST", "/work-places", { name: "Shop", ...shop, roles: ["salesperson", "employee"] })).body.id;
    expect((await call("POST", "/work-places", { name: "shop", ...shop })).status).toBe(409);
    expect((await call("POST", "/work-places", { name: "Mill", ...shop, roles: ["00000000-0000-4000-8000-000000000000"] })).status).toBe(400);
    expect((await call<WorkPlace[]>("GET", "/work-places")).body).toEqual([{ id: place, name: "Shop", ...shop, radiusM: 500, roles: ["salesperson", "employee"], people: 0 }]);
    const worker = await person("Peon", "employee");
    expect((await call("GET", "/work-places", undefined, worker)).status).toBe(403);
    expect((await call("DELETE", `/work-places/${place}`, undefined, worker)).status).toBe(403);
    // a pasted map link: only people who edit staff may have it opened, and only Google Maps links count
    expect((await call("POST", "/work-places/find", { link: "https://www.google.com/maps/@21.17,72.83,17z" }, worker)).status).toBe(403);
    expect((await call("POST", "/work-places/find", { link: "https://www.google.com/maps/place/Asha/@21.17,72.83,17z" })).body).toEqual({ point: shop, name: "Asha" });
    expect((await call("POST", "/work-places/find", { link: "http://169.254.169.254/" })).status).toBe(400);
    // another company neither sees it nor can touch it
    const theirs = (m: string, p: string, body?: unknown) => api.call(m, `/teams/${other.teamId}${p}`, { token: other.token, body });
    expect((await theirs("GET", "/work-places")).body).toEqual([]);
    expect((await theirs("PUT", `/work-places/${place}`, { name: "X", ...shop })).status).toBe(404);
    expect((await theirs("DELETE", `/work-places/${place}`)).status).toBe(404);
    expect((await theirs("POST", "/employees", { name: "Thief", workPlaceId: place })).status).toBe(400);
  });

  it("the role's place: only from inside it, and punching out works from anywhere", async () => {
    const sam = await person("Sam", "salesperson");
    expect((await call<MyDay>("GET", "/me/attendance", undefined, sam)).body.punchPlaces).toEqual([{ name: "Shop", radiusM: 500 }]);
    for (const [where, why] of [[undefined, /Turn on location/], [at(620), /620 m from Shop/], [at(0, { mocked: true }), /fake location/i], [at(0, { accuracyM: 3000 }), /not exact enough/]] as const) {
      const r = await punch(sam, "in", where);
      expect(r.status).toBe(400); expect(JSON.stringify(r.body)).toMatch(why);
    }
    expect((await call<MyDay>("GET", "/me/attendance", undefined, sam)).body.status).toBe("not_in");
    expect((await punch(sam, "in", at(120))).body.status).toBe("working");
    expect((await punch(sam, "out", at(2500))).body.status).toBe("out");
    const row = (await call<TodayRow[]>("GET", "/attendance/today")).body.find((r) => r.id === sam.id)!;
    expect(row.inSpot).toMatchObject({ place: "Shop", distanceM: 120, inside: true, accuracyM: 15 });
    expect(row.outSpot).toMatchObject({ place: "Shop", distanceM: 2500, inside: false });
    expect(row.inSpot!.lat).toBeCloseTo(at(120).lat, 6);
    expect((await call<EmployeeLog>("GET", `/employees/${sam.id}/attendance-log?month=${month}`)).body.rows[0]!.inSpot).toMatchObject({ place: "Shop", inside: true });
  });

  it("a role with no place punches in from anywhere, and it is noted where", async () => {
    const acc = await person("Asha", "accountant");
    expect((await call<MyDay>("GET", "/me/attendance", undefined, acc)).body.punchPlaces).toEqual([]);
    expect((await punch(acc, "in", at(5000))).status).toBe(200);
    expect((await punch(acc, "out")).status).toBe(200); // an app that sends no location still works
    const row = (await call<TodayRow[]>("GET", "/attendance/today")).body.find((r) => r.id === acc.id)!;
    expect(row.inSpot).toMatchObject({ place: "Shop", distanceM: 5000, inside: false });
    expect(row.outSpot).toBeNull();
  });

  it("what is set on a person comes before their role", async () => {
    const free = await person("Field", "salesperson", { punchAnywhere: true });
    expect((await punch(free, "in", at(40_000))).status).toBe(200);
    const mill = (await call("POST", "/work-places", { name: "Mill", lat: at(9000).lat, lng: shop.lng, radiusM: 200 })).body.id as string;
    const one = await person("Miller", "salesperson", { workPlaceId: mill });
    expect((await punch(one, "in", at(0))).status).toBe(400);
    expect((await call<WorkPlace[]>("GET", "/work-places")).body.find((p) => p.id === mill)!.people).toBe(1);
    // the place goes: back to the role's place
    expect((await call("DELETE", `/work-places/${mill}`)).status).toBe(204);
    expect((await call<EmployeeList>("GET", "/employees")).body.rows.find((r) => r.id === one.id)).toMatchObject({ workPlaceId: null, punchAnywhere: false });
    expect((await punch(one, "in", at(0))).status).toBe(200);
  });

  it("an own role can have a place; deleting the role takes it off the place", async () => {
    const role = (await call("POST", "/roles", { name: "Cashier", access: { sales: "view" } })).body.id as string;
    expect((await call("PUT", `/work-places/${place}`, { name: "Shop", ...shop, radiusM: 1000, roles: ["employee", role] })).status).toBe(200);
    const c = await person("Cash", role);
    expect((await punch(c, "in", at(1200))).status).toBe(400);
    expect((await punch(c, "in", at(900))).status).toBe(200);
    await call("DELETE", `/employees/${c.id}/login`);
    expect((await call("DELETE", `/roles/${role}`)).status).toBeLessThan(300);
    expect((await call<WorkPlace[]>("GET", "/work-places")).body[0]!.roles).toEqual(["employee"]);
  });

  it("the shop link asks for the same place of staff with no login", async () => {
    const id = (await call("POST", "/employees", { name: "Link", phone: "9123400099", basic: 1 })).body.id as string;
    await call("PUT", `/employees/${id}/pin`, { pin: "4821" });
    const key = (await call("POST", "/punch-link", {})).body.key as string;
    const go = (kind?: string, where?: object) => api.call("POST", `/public/punch/${key}`, { body: { employeeId: id, pin: "4821", kind, at: where, photo: "data:image/jpeg;base64,/9j/4AAQSkZJRgABAQ==" } });
    const day = (await go()).body;
    expect(day.punchPlaces).toEqual([{ name: "Shop", radiusM: 1000 }]);
    expect(JSON.stringify(day)).not.toContain("72.83"); // the exact point of the place is not given out
    expect((await go("in")).status).toBe(400);
    expect((await go("in", at(3000))).status).toBe(400);
    expect((await go("in", at(300))).body.status).toBe("working");
  });
});
