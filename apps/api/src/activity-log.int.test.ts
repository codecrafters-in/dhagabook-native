import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { bootApi, type TestApi } from "./testing/api";

let api: TestApi;
let o: Awaited<ReturnType<TestApi["newOwner"]>>;
const call = <R = any>(method: string, path: string, body?: unknown) => api.call<R>(method, `/teams/${o.teamId}${path}`, { token: o.token, body }); // eslint-disable-line @typescript-eslint/no-explicit-any

beforeAll(async () => { api = await bootApi(); o = await api.newOwner("activity"); });
afterAll(async () => { await api.app.close(); });

describe("activity log", () => {
  it("notes every successful write with who, what and which record, and can be filtered", async () => {
    const p = await call("POST", "/parties", { name: "Log Customer", kinds: ["customer"], phone: "9300000777" });
    expect(p.status).toBeLessThan(300);
    await call("GET", "/parties");
    const all = (await call<{ action: string; entity: string; entityId: string; who: string | null; detail: string }[]>("GET", "/audit?limit=100")).body;
    const made = all.find((r) => r.entity === "parties");
    expect(made).toMatchObject({ action: "Added or ran", detail: "POST /parties" });
    expect(made!.who).toBeTruthy();
    expect(all.some((r) => r.detail.startsWith("GET"))).toBe(false);   // reading is not logged
    expect((await call<unknown[]>("GET", "/audit?q=parties")).body.length).toBeGreaterThan(0);
    expect((await call<unknown[]>("GET", "/audit?q=zzzznothing")).body).toEqual([]);
    expect((await call<unknown[]>("GET", "/audit?from=2999-01-01")).body).toEqual([]);
  });
});

describe("double tap", () => {
  it("the same create request twice in a row saves once", async () => {
    const body = { name: "Twice Customer", kinds: ["customer"], phone: "9300000888" };
    const [a, b] = [await call("POST", "/parties", body), await call("POST", "/parties", body)];
    expect(a.status).toBeLessThan(300);
    expect(b.status).toBeGreaterThanOrEqual(400);
  });
});
