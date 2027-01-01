import type { CreateTeam, DeletionPlan, TeamSummary, TokenPair } from "@dhagabook/shared";

export interface Tokens { accessToken: string; refreshToken: string }
/** Where tokens live between launches. Memory by default; plug SecureStore/AsyncStorage in client.ts once installed. */
export interface TokenStore { load(): Promise<Tokens | null>; save(t: Tokens | null): Promise<void> }
export interface Me { userId: string; email: string; emailVerified: boolean; teamId: string | null; name?: string; phone?: string; /** The profile photo as a data URL. */ avatar?: string | null }
export type Query = Record<string, string | number | boolean | undefined>;

export class ApiError extends Error {
  constructor(readonly status: number, message: string) { super(message); }
}

export function memoryStore(): TokenStore {
  let t: Tokens | null = null;
  return { load: async () => t, save: async (n) => { t = n; } };
}

/** Parse what was saved; anything that is not a token pair counts as signed out. */
export function parseTokens(raw: string | null | undefined): Tokens | null {
  if (!raw) return null;
  try {
    const v = JSON.parse(raw) as Partial<Tokens>;
    return typeof v.accessToken === "string" && typeof v.refreshToken === "string" ? { accessToken: v.accessToken, refreshToken: v.refreshToken } : null;
  } catch { return null; }
}

export function queryString(q?: Query): string {
  const parts = Object.entries(q ?? {}).filter(([, v]) => v !== undefined && v !== "").map(([k, v]) => `${encodeURIComponent(k)}=${encodeURIComponent(String(v))}`);
  return parts.length ? `?${parts.join("&")}` : "";
}

interface Options { baseUrl: string; store?: TokenStore; fetchImpl?: typeof fetch }

export function createApi({ baseUrl, store = memoryStore(), fetchImpl = fetch }: Options) {
  let tokens: Tokens | null = null;
  let loaded = false;
  let teamId: string | null = null;
  let session = 0;
  let changes = 0;
  let refreshing: Promise<boolean> | null = null;

  const setTokens = async (t: Tokens | null) => { tokens = t; await store.save(t); };
  const adopt = (p: TokenPair) => setTokens({ accessToken: p.accessToken, refreshToken: p.refreshToken });

  async function send(method: string, path: string, body?: unknown, headers: Record<string, string> = {}, auth = true): Promise<Response> {
    const h: Record<string, string> = { Accept: "application/json", ...headers };
    if (body !== undefined) h["Content-Type"] = "application/json";
    if (auth && tokens) h.Authorization = `Bearer ${tokens.accessToken}`;
    return fetchImpl(`${baseUrl}${path}`, { method, headers: h, body: body === undefined ? undefined : JSON.stringify(body) });
  }

  function refresh(): Promise<boolean> {
    refreshing ??= (async () => {
      if (!tokens) return false;
      const res = await send("POST", "/auth/refresh", { refreshToken: tokens.refreshToken }, {}, false);
      if (!res.ok) { await setTokens(null); return false; }
      await adopt((await res.json()) as TokenPair);
      return true;
    })().finally(() => { refreshing = null; });
    return refreshing;
  }

  async function request<T>(method: string, path: string, body?: unknown, headers?: Record<string, string>, auth = true): Promise<T> {
    await load();
    let res = await send(method, path, body, headers, auth);
    if (res.status === 401 && auth && tokens && (await refresh())) res = await send(method, path, body, headers, auth);
    if (!res.ok) {
      const j = (await res.json().catch(() => ({}))) as { message?: string | string[] };
      throw new ApiError(res.status, (Array.isArray(j.message) ? j.message[0] : j.message) ?? `Request failed (${res.status})`);
    }
    if (method !== "GET") changes++;
    return res.status === 204 ? (undefined as T) : ((await res.json()) as T);
  }

  async function load() {
    if (loaded) return;
    loaded = true;
    tokens = await store.load();
  }

  /** Make sure the session has an active team (the team routes need one). `teamId` stays null for someone who has no business yet: they go to Set up your business. */
  async function pickTeam(): Promise<Me> {
    let me = await request<Me>("GET", "/auth/me");
    if (!me.teamId) {
      const teams = await request<TeamSummary[]>("GET", "/teams");
      const first = teams[0];
      if (first) {
        await adopt(await request<TokenPair>("POST", `/teams/${first.id}/switch`));
        me = await request<Me>("GET", "/auth/me");
      }
    }
    teamId = me.teamId;
    return me;
  }
  /** After sign-in. */
  async function settle(p: TokenPair): Promise<Me> {
    await adopt(p);
    const me = await pickTeam();
    session++;
    return me;
  }

  /** Team routes need the active company: after a reload or deep link, learn it from the saved session first. */
  const team = async (path: string): Promise<string> => {
    await load();
    if (!teamId && tokens) {
      try { teamId = (await request<Me>("GET", "/auth/me")).teamId; } catch { /* handled below */ }
    }
    if (!teamId) throw new ApiError(401, "Sign in first");
    return `/teams/${teamId}${path}`;
  };

  return {
    /** Restore a saved session; null when signed out. `teamId` is null when the business was never set up. */
    async restore(): Promise<Me | null> {
      await load();
      if (!tokens) return null;
      try {
        return await pickTeam();
      } catch { return null; }
    },
    login: async (email: string, password: string, device = "mobile") => settle(await request<TokenPair>("POST", "/auth/login", { email, password, device }, undefined, false)),
    /** A new account is signed in at once, with no business yet. */
    signUp: async (name: string, email: string, password: string) => settle(await request<TokenPair>("POST", "/auth/signup", { name, email, password }, undefined, false)),
    /** The first business of a new account. If an earlier try did reach the server, that business is opened instead of making a second one. */
    async createBusiness(body: CreateTeam): Promise<Me> {
      const had = await pickTeam();
      if (had.teamId) { session++; return had; }
      return settle(await request<TokenPair>("POST", "/teams", body));
    },
    requestOtp: (email: string) => request<void>("POST", "/auth/otp/request", { email }, undefined, false),
    verifyOtp: async (email: string, code: string, device = "mobile") => settle(await request<TokenPair>("POST", "/auth/otp/verify", { email, code, device }, undefined, false)),
    forgotPassword: (email: string) => request<void>("POST", "/auth/forgot-password", { email }, undefined, false),
    resetPassword: (email: string, code: string, newPassword: string) => request<void>("POST", "/auth/reset-password", { email, code, newPassword }, undefined, false),
    async logout() {
      try { await request<void>("POST", "/auth/logout"); } catch { /* already signed out */ }
      teamId = null; session++;
      await setTokens(null);
    },
    me: () => request<Me>("GET", "/auth/me"),
    deletionPlan: () => request<DeletionPlan>("GET", "/auth/delete-account"),
    /** Deletes the account for good, then forgets the login on this phone. */
    async deleteAccount(body: { password: string; confirm: string }) {
      await request<void>("POST", "/auth/delete-account", body);
      teamId = null; session++;
      await setTokens(null);
    },
    /** Change my own name, mobile number or photo (null takes the photo off). */
    updateMe: (body: Partial<Pick<Me, "name" | "phone" | "avatar">>) => request<unknown>("PATCH", "/auth/me", body),
    teams: () => request<TeamSummary[]>("GET", "/teams"),
    /** Calls under the active team: /teams/:tid + path. */
    get: async <T>(path: string, q?: Query) => request<T>("GET", (await team(path)) + queryString(q)),
    post: async <T>(path: string, body?: unknown, idempotencyKey?: string) => request<T>("POST", await team(path), body ?? {}, idempotencyKey ? { "Idempotency-Key": idempotencyKey } : undefined),
    put: async <T>(path: string, body: unknown) => request<T>("PUT", await team(path), body),
    patch: async <T>(path: string, body: unknown) => request<T>("PATCH", await team(path), body),
    del: async <T = void>(path: string) => request<T>("DELETE", await team(path)),
    /** Send a file as the raw request body (product photos), like the web app does. */
    upload: async <T>(path: string, body: Uint8Array, contentType: string): Promise<T> => {
      await load();
      const url = `${baseUrl}${await team(path)}`;
      const run = () => fetchImpl(url, { method: "POST", body: body as unknown as BodyInit, headers: { "content-type": contentType, accept: "application/json", ...(tokens ? { authorization: `Bearer ${tokens.accessToken}` } : {}) } });
      let res = await run();
      if (res.status === 401 && tokens && (await refresh())) res = await run();
      if (!res.ok) { const j = (await res.json().catch(() => ({}))) as { message?: string | string[] }; throw new ApiError(res.status, (Array.isArray(j.message) ? j.message[0] : j.message) ?? `Upload failed (${res.status})`); }
      changes++;
      return (await res.json()) as T;
    },
    /** A file under the active team (a PDF): raw bytes, content type and the file name the server suggested. */
    async bytes(path: string, q?: Query): Promise<{ data: ArrayBuffer; type: string; name: string }> {
      const url = (await team(path)) + queryString(q);
      let res = await send("GET", url, undefined, { Accept: "*/*" });
      if (res.status === 401 && tokens && (await refresh())) res = await send("GET", url, undefined, { Accept: "*/*" });
      if (!res.ok) {
        const j = (await res.json().catch(() => ({}))) as { message?: string | string[] };
        throw new ApiError(res.status, (Array.isArray(j.message) ? j.message[0] : j.message) ?? `Request failed (${res.status})`);
      }
      return { data: await res.arrayBuffer(), type: res.headers.get("content-type") ?? "application/octet-stream", name: /filename="?([^";]+)/.exec(res.headers.get("content-disposition") ?? "")?.[1] ?? "file" };
    },
    /** Make another company the active one. */
    async switchTeam(id: string): Promise<Me> {
      await adopt(await request<TokenPair>("POST", `/teams/${id}/switch`));
      const me = await request<Me>("GET", "/auth/me");
      teamId = me.teamId; session++;
      return me;
    },
    /** Changes on every sign in, sign out and change of team, so anything kept about the person is read again. */
    session: () => session,
    /** Goes up each time something is saved, so a screen that shows again knows its data may be out of date. */
    changes: () => changes,
  };
}
