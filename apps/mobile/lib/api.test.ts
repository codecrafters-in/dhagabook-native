import { describe, expect, it } from "vitest";
import { ApiError, createApi, memoryStore, queryString } from "./api";

type Handler = (url: string, init: RequestInit) => { status?: number; body?: unknown };
function fake(h: Handler) {
  const calls: { url: string; init: RequestInit }[] = [];
  const fetchImpl = (async (url: string, init: RequestInit) => {
    calls.push({ url, init });
    const r = h(url, init);
    const status = r.status ?? 200;
    return { ok: status < 400, status, json: async () => r.body } as Response;
  }) as unknown as typeof fetch;
  return { calls, fetchImpl };
}
const pair = (n: string) => ({ accessToken: `a${n}`, refreshToken: `r${n}`, expiresIn: 900 });

describe("queryString", () => {
  it("skips empty values and encodes", () => expect(queryString({ q: "a b", x: undefined, y: "", n: 2 })).toBe("?q=a%20b&n=2"));
  it("is empty without params", () => expect(queryString()).toBe(""));
});

describe("api client", () => {
  it("signs in, picks the active team and prefixes team calls", async () => {
    const f = fake((url) => {
      if (url.endsWith("/auth/login")) return { body: pair("1") };
      if (url.endsWith("/auth/me")) return { body: { userId: "u", email: "e", emailVerified: true, teamId: "T1" } };
      return { body: [{ id: 1 }] };
    });
    const api = createApi({ baseUrl: "http://x", fetchImpl: f.fetchImpl });
    expect((await api.login("e", "p")).teamId).toBe("T1");
    await api.get("/products", { q: "cot" });
    const last = f.calls.at(-1)!;
    expect(last.url).toBe("http://x/teams/T1/products?q=cot");
    expect((last.init.headers as Record<string, string>).Authorization).toBe("Bearer a1");
  });

  it("switches to the first team when none is active", async () => {
    let me = 0;
    const f = fake((url) => {
      if (url.endsWith("/auth/otp/verify")) return { body: pair("1") };
      if (url.endsWith("/auth/me")) return { body: { userId: "u", email: "e", emailVerified: true, teamId: me++ ? "T9" : null } };
      if (url.endsWith("/teams")) return { body: [{ id: "T9" }] };
      if (url.endsWith("/switch")) return { body: pair("2") };
      return { body: {} };
    });
    const api = createApi({ baseUrl: "http://x", fetchImpl: f.fetchImpl });
    expect((await api.verifyOtp("e", "123456")).teamId).toBe("T9");
    expect(f.calls.some((c) => c.url.endsWith("/teams/T9/switch"))).toBe(true);
  });

  it("refreshes once on 401 and retries", async () => {
    let first = true;
    const f = fake((url) => {
      if (url.endsWith("/auth/login")) return { body: pair("1") };
      if (url.endsWith("/auth/me")) return { body: { userId: "u", email: "e", emailVerified: true, teamId: "T" } };
      if (url.endsWith("/auth/refresh")) return { body: pair("2") };
      if (first) { first = false; return { status: 401, body: {} }; }
      return { body: { ok: true } };
    });
    const store = memoryStore();
    const api = createApi({ baseUrl: "http://x", fetchImpl: f.fetchImpl, store });
    await api.login("e", "p");
    expect(await api.get("/stock/summary")).toEqual({ ok: true });
    expect((await store.load())?.accessToken).toBe("a2");
  });

  it("turns error bodies into ApiError and sends idempotency keys", async () => {
    const f = fake((url) => (url.endsWith("/auth/me") ? { body: { userId: "u", email: "e", emailVerified: true, teamId: "T" } } : url.endsWith("/auth/login") ? { body: pair("1") } : { status: 422, body: { message: ["Add at least one item"] } }));
    const api = createApi({ baseUrl: "http://x", fetchImpl: f.fetchImpl });
    await api.login("e", "p");
    const err = await api.post("/sales/invoices", {}, "key-12345678").catch((e: unknown) => e);
    expect(err).toBeInstanceOf(ApiError);
    expect((err as ApiError).message).toBe("Add at least one item");
    expect((err as ApiError).status).toBe(422);
    expect((f.calls.at(-1)!.init.headers as Record<string, string>)["Idempotency-Key"]).toBe("key-12345678");
  });

  it("opens a new account with no business, then makes the business once", async () => {
    let made = false;
    const f = fake((url, init) => {
      if (url.endsWith("/auth/signup")) return { body: pair("1") };
      if (url.endsWith("/auth/me")) return { body: { userId: "u", email: "e", emailVerified: false, teamId: made ? "T1" : null } };
      if (url.endsWith("/teams") && init.method === "POST") { made = true; return { body: { ...pair("2"), team: { id: "T1" } } }; }
      return { body: [] };
    });
    const store = memoryStore(), api = createApi({ baseUrl: "http://x", fetchImpl: f.fetchImpl, store });
    expect((await api.signUp("Asha", "e", "ten-letters")).teamId).toBeNull();
    // Closed before finishing: opening the app again still knows the person, without a business.
    expect(await createApi({ baseUrl: "http://x", fetchImpl: f.fetchImpl, store }).restore()).toMatchObject({ userId: "u", teamId: null });
    const body = { name: "Asha Stores", gstin: "", state: "Gujarat", city: "Surat", phone: "9825012345" }, before = api.session();
    expect((await api.createBusiness(body)).teamId).toBe("T1");
    expect(api.session()).toBeGreaterThan(before);
    expect((await store.load())?.accessToken).toBe("a2");
    await api.createBusiness(body);
    expect(f.calls.filter((c) => c.url.endsWith("/teams") && c.init.method === "POST")).toHaveLength(1);
  });

  it("restore returns null when signed out and refuses team calls", async () => {
    const api = createApi({ baseUrl: "http://x", fetchImpl: fake(() => ({})).fetchImpl });
    expect(await api.restore()).toBeNull();
    await expect(api.get("/products")).rejects.toBeInstanceOf(ApiError);
  });

  it("finds the active company by itself after a reload with a saved session", async () => {
    const f = fake((url) => (url.endsWith("/auth/me") ? { body: { userId: "u", email: "e", emailVerified: true, teamId: "T9" } } : { body: [] }));
    const store = memoryStore();
    await store.save({ accessToken: "a", refreshToken: "r" });
    const api = createApi({ baseUrl: "http://x", fetchImpl: f.fetchImpl, store });
    await api.get("/parties");
    expect(f.calls.at(-1)!.url).toBe("http://x/teams/T9/parties");
  });
});
