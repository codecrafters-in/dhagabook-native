import type { Company, MasterItem, MasterKind, MemberInfo, NumberingSeries, SessionInfo, TeamSummary, TokenPair } from "@dhagabook/shared";

const API_URL = process.env.NEXT_PUBLIC_API_URL ?? "http://localhost:4000";
const KEY = "dhagabook.tokens";

export class ApiError extends Error {
  constructor(public status: number, message: string) { super(message); }
}

// Test-phase storage. Moves to httpOnly cookies behind the same-site proxy before real customers use it.
export const tokens = {
  get(): TokenPair | null { try { return JSON.parse(localStorage.getItem(KEY) ?? "null"); } catch { return null; } },
  set(t: TokenPair) { localStorage.setItem(KEY, JSON.stringify(t)); },
  clear() { localStorage.removeItem(KEY); },
};

async function raw(path: string, init: RequestInit, token?: string): Promise<Response> {
  return fetch(`${API_URL}${path}`, {
    ...init,
    signal: AbortSignal.timeout(15_000),
    headers: { ...(init.body ? { "content-type": "application/json" } : {}), ...(token ? { authorization: `Bearer ${token}` } : {}) },
  });
}

async function parse<T>(r: Response): Promise<T> {
  if (r.status === 204) return undefined as T;
  const body = await r.json().catch(() => ({}));
  if (!r.ok) {
    const m = (body as { message?: unknown }).message;
    throw new ApiError(r.status, typeof m === "string" ? m : r.status === 429 ? "Too many attempts. Try again in a minute." : "Something went wrong");
  }
  return body as T;
}

let refreshing: Promise<TokenPair | null> | null = null;
function refresh(): Promise<TokenPair | null> {
  // One refresh at a time: refresh tokens rotate, so parallel calls would trip reuse detection.
  refreshing ??= (async () => {
    const t = tokens.get();
    if (!t) return null;
    try {
      const n = await parse<TokenPair>(await raw("/auth/refresh", { method: "POST", body: JSON.stringify({ refreshToken: t.refreshToken }) }));
      tokens.set(n);
      return n;
    } catch { tokens.clear(); return null; }
  })().finally(() => { refreshing = null; });
  return refreshing;
}

export async function api<T = void>(path: string, opts: { method?: string; body?: unknown; auth?: boolean } = {}): Promise<T> {
  const init = { method: opts.method ?? (opts.body ? "POST" : "GET"), body: opts.body ? JSON.stringify(opts.body) : undefined };
  if (!opts.auth) return parse<T>(await raw(path, init));
  let t = tokens.get();
  if (!t) throw new ApiError(401, "Please sign in");
  let r = await raw(path, init, t.accessToken);
  if (r.status === 401 && (t = await refresh())) r = await raw(path, init, t.accessToken);
  return parse<T>(r);
}

export const auth = {
  async signUp(b: { email: string; password: string; name: string }) { tokens.set(await api<TokenPair>("/auth/signup", { body: b })); },
  async logIn(b: { email: string; password: string }) { tokens.set(await api<TokenPair>("/auth/login", { body: b })); },
  async otpLogIn(b: { email: string; code: string }) { tokens.set(await api<TokenPair>("/auth/otp/verify", { body: b })); },
  requestOtp: (email: string) => api("/auth/otp/request", { body: { email } }),
  verifyEmail: (b: { email: string; code: string }) => api("/auth/verify-email", { body: b }),
  resendVerification: () => api("/auth/resend-verification", { method: "POST", auth: true }),
  sessions: () => api<SessionInfo[]>("/auth/sessions", { auth: true }),
  async logOutAll() { try { await api("/auth/logout-all", { method: "POST", auth: true }); } finally { tokens.clear(); } },
  async logOut() { try { await api("/auth/logout", { method: "POST", auth: true }); } finally { tokens.clear(); } },
  me: () => api<{ userId: string; email: string; emailVerified: boolean; teamId: string | null }>("/auth/me", { auth: true }),
};

export const teams = {
  list: () => api<TeamSummary[]>("/teams", { auth: true }),
  async create(name: string) {
    const r = await api<TokenPair & { team: TeamSummary }>("/teams", { body: { name }, auth: true });
    tokens.set({ accessToken: r.accessToken, refreshToken: r.refreshToken, expiresIn: r.expiresIn });
    return r.team;
  },
  members: (id: string) => api<MemberInfo[]>(`/teams/${id}/members`, { auth: true }),
  invite: (id: string, b: { email: string; role: string }) => api(`/teams/${id}/invites`, { body: b, auth: true }),
  removeMember: (id: string, userId: string) => api(`/teams/${id}/members/${userId}`, { method: "DELETE", auth: true }),
  leave: (id: string) => api(`/teams/${id}/leave`, { method: "POST", auth: true }),
  async acceptInvite(token: string) { tokens.set(await api<TokenPair>("/invites/accept", { body: { token }, auth: true })); },
  updateMember: (id: string, userId: string, b: { role?: string; chAccess?: boolean; chManager?: boolean }) => api<MemberInfo>(`/teams/${id}/members/${userId}`, { method: "PATCH", body: b, auth: true }),
  async switchTo(id: string) { tokens.set(await api<TokenPair>(`/teams/${id}/switch`, { method: "POST", auth: true })); },
};

export const devMailbox = (email: string) => api<{ subject: string; body: string; created_at: string }[]>(`/dev/mailbox?email=${encodeURIComponent(email)}`);

/** Where to go after signing in: a pending invite link if there is one, else the app. */
export function afterAuthPath(): string {
  const n = sessionStorage.getItem("dhagabook.next");
  sessionStorage.removeItem("dhagabook.next");
  return n && n.startsWith("/") && !n.startsWith("//") ? n : "/app";
}

export const settings = {
  masters: (tid: string, kind: MasterKind, archived = false) => api<MasterItem[]>(`/teams/${tid}/masters/${kind}${archived ? "?archived=1" : ""}`, { auth: true }),
  addMaster: (tid: string, kind: MasterKind, body: Record<string, unknown>) => api<MasterItem>(`/teams/${tid}/masters/${kind}`, { body, auth: true }),
  updateMaster: (tid: string, kind: MasterKind, id: string, body: Record<string, unknown>) => api<MasterItem>(`/teams/${tid}/masters/${kind}/${id}`, { method: "PATCH", body, auth: true }),
  deleteMaster: (tid: string, kind: MasterKind, id: string) => api(`/teams/${tid}/masters/${kind}/${id}`, { method: "DELETE", auth: true }),
  company: (tid: string) => api<Company>(`/teams/${tid}/company`, { auth: true }),
  saveCompany: (tid: string, body: Company) => api<Company>(`/teams/${tid}/company`, { method: "PUT", body, auth: true }),
  numbering: (tid: string) => api<NumberingSeries[]>(`/teams/${tid}/numbering`, { auth: true }),
  patchNumbering: (tid: string, id: string, body: { pattern?: string; resetFy?: boolean }) => api<NumberingSeries>(`/teams/${tid}/numbering/${id}`, { method: "PATCH", body, auth: true }),
  chNumbering: (tid: string) => api<NumberingSeries[]>(`/teams/${tid}/ch/numbering`, { auth: true }),
};
