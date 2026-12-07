import type { DashboardData, SalesByRow, StockSummaryDesign, AccountBalance, DayBook, ExpenseItem, LedgerRow, OpenBill, PaymentInfo, PaymentItem, SalesDoc, SalesDocPage, SalesItem, BundleInfo, StockDoc, StockDocItem, StockLevelPage, StockSummaryRow, AccountInfo, AgeingRow, OpeningBill, PartyDetail, PartyListItem, PartyPage, ImageInfo, ImportResult, ProductDetail, ProductPage, Company, MasterItem, MasterKind, MemberInfo, NumberingSeries, SessionInfo, TeamSummary, TokenPair } from "@dhagabook/shared";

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

async function raw(path: string, init: RequestInit, token?: string, extra: Record<string, string> = {}): Promise<Response> {
  return fetch(`${API_URL}${path}`, {
    ...init,
    signal: init.signal ? AbortSignal.any([init.signal, AbortSignal.timeout(15_000)]) : AbortSignal.timeout(15_000),
    headers: { ...extra, ...(init.body ? { "content-type": "application/json" } : {}), ...(token ? { authorization: `Bearer ${token}` } : {}) },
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

export async function api<T = void>(path: string, opts: { method?: string; body?: unknown; auth?: boolean; signal?: AbortSignal; headers?: Record<string, string> } = {}): Promise<T> {
  const init: RequestInit = { method: opts.method ?? (opts.body ? "POST" : "GET"), body: opts.body ? JSON.stringify(opts.body) : undefined, signal: opts.signal };
  if (!opts.auth) return parse<T>(await raw(path, init, undefined, opts.headers));
  let t = tokens.get();
  if (!t) throw new ApiError(401, "Please sign in");
  let r = await raw(path, init, t.accessToken, opts.headers);
  if (r.status === 401 && (t = await refresh())) r = await raw(path, init, t.accessToken, opts.headers);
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

/** Image links from the API are relative; they point at the API origin. */
export const imgSrc = (path: string) => `${API_URL}${path}`;

export interface ListFilter { q?: string; categoryId?: string; colourId?: string; cursor?: string }
export const catalog = {
  list: (tid: string, f: ListFilter, signal?: AbortSignal) => {
    const qs = new URLSearchParams(Object.entries(f).filter(([, v]) => v) as [string, string][]);
    qs.set("limit", "50");
    return api<ProductPage>(`/teams/${tid}/products?${qs}`, { auth: true, signal });
  },
  get: (tid: string, id: string) => api<ProductDetail>(`/teams/${tid}/products/${id}`, { auth: true }),
  create: (tid: string, body: Record<string, unknown>) => api<ProductDetail>(`/teams/${tid}/products`, { body, auth: true }),
  update: (tid: string, id: string, body: Record<string, unknown>) => api<ProductDetail>(`/teams/${tid}/products/${id}`, { method: "PATCH", body, auth: true }),
  remove: (tid: string, id: string) => api(`/teams/${tid}/products/${id}`, { method: "DELETE", auth: true }),
  addVariant: (tid: string, id: string, body: Record<string, unknown>) => api<ProductDetail>(`/teams/${tid}/products/${id}/variants`, { body, auth: true }),
  updateVariant: (tid: string, id: string, body: Record<string, unknown>) => api(`/teams/${tid}/variants/${id}`, { method: "PATCH", body, auth: true }),
  removeVariant: (tid: string, id: string) => api(`/teams/${tid}/variants/${id}`, { method: "DELETE", auth: true }),
  removeImage: (tid: string, id: string) => api(`/teams/${tid}/images/${id}`, { method: "DELETE", auth: true }),
  importRows: (tid: string, rows: unknown[], offset: number) => api<ImportResult>(`/teams/${tid}/products/import?offset=${offset}`, { body: { rows }, auth: true }),
  labels: (tid: string, variantIds: string[], pricelistId?: string) => api<LabelRow[]>(`/teams/${tid}/labels?variantIds=${variantIds.join(",")}${pricelistId ? `&pricelistId=${pricelistId}` : ""}`, { auth: true }),
  pricelists: (tid: string) => api<{ id: string; name: string; priceCode: string; itemCount: number }[]>(`/teams/${tid}/pricelists`, { auth: true }),
  createPricelist: (tid: string, body: { name: string; priceCode?: string }) => api(`/teams/${tid}/pricelists`, { body, auth: true }),
  pricelistItems: (tid: string, id: string) => api<{ productId: string; designNo: string; name: string; price: number }[]>(`/teams/${tid}/pricelists/${id}/items`, { auth: true }),
  setPricelistItems: (tid: string, id: string, items: { productId: string; price: number }[]) => api(`/teams/${tid}/pricelists/${id}/items`, { method: "PUT", body: { items }, auth: true }),
  /** Photos are shrunk in the browser first (saves mobile data, and Vercel caps request bodies at 4.5 MB). */
  async uploadImage(tid: string, productId: string, file: Blob): Promise<ImageInfo> {
    const shrunk = await shrinkImage(file);
    const run = async (token: string) => fetch(`${API_URL}/teams/${tid}/products/${productId}/images`, { method: "POST", body: shrunk, headers: { "content-type": shrunk.type, authorization: `Bearer ${token}` }, signal: AbortSignal.timeout(30_000) });
    let t = tokens.get();
    if (!t) throw new ApiError(401, "Please sign in");
    let r = await run(t.accessToken);
    if (r.status === 401 && (t = await refresh())) r = await run(t.accessToken);
    return parse<ImageInfo>(r);
  },
};
export interface LabelRow { variantId: string; sku: string; ean13: string; designNo: string; name: string; size: string; colour: string | null; price: number; priceCode: string }

async function shrinkImage(file: Blob, max = 2000): Promise<Blob> {
  const bmp = await createImageBitmap(file);
  const k = Math.min(1, max / Math.max(bmp.width, bmp.height));
  const c = document.createElement("canvas");
  c.width = Math.round(bmp.width * k); c.height = Math.round(bmp.height * k);
  c.getContext("2d")!.drawImage(bmp, 0, 0, c.width, c.height);
  for (const q of [0.85, 0.7, 0.55]) {
    const b = await new Promise<Blob | null>((res) => c.toBlob(res, "image/webp", q));
    if (b && b.size < 4_000_000) return b;
  }
  throw new ApiError(413, "That photo is too large even after shrinking");
}

export interface PartyInput { name: string; kinds: string[]; phone: string; email: string; gstin: string; address: string; city: string; pincode: string; creditDays: number; notes: string; agentId?: string | null; pricelistId?: string | null; force?: boolean }
export const parties = {
  list: (tid: string, f: { q?: string; kind?: string; cursor?: string }, signal?: AbortSignal) => {
    const qs = new URLSearchParams(Object.entries(f).filter(([, v]) => v) as [string, string][]); qs.set("limit", "50");
    return api<PartyPage>(`/teams/${tid}/parties?${qs}`, { auth: true, signal });
  },
  search: (tid: string, q: string, kind?: string, signal?: AbortSignal) => api<PartyListItem[]>(`/teams/${tid}/parties/search?q=${encodeURIComponent(q)}${kind ? `&kind=${kind}` : ""}`, { auth: true, signal }),
  get: (tid: string, id: string) => api<PartyDetail>(`/teams/${tid}/parties/${id}`, { auth: true }),
  create: (tid: string, body: PartyInput) => api<PartyDetail>(`/teams/${tid}/parties`, { body, auth: true }),
  update: (tid: string, id: string, body: Partial<PartyInput> & { archived?: boolean }) => api<PartyDetail>(`/teams/${tid}/parties/${id}`, { method: "PATCH", body, auth: true }),
  remove: (tid: string, id: string) => api(`/teams/${tid}/parties/${id}`, { method: "DELETE", auth: true }),
  addOpening: (tid: string, id: string, body: Omit<OpeningBill, "id" | "dueDate"> & { dueDate?: string | null }) => api<PartyDetail>(`/teams/${tid}/parties/${id}/openings`, { body, auth: true }),
  removeOpening: (tid: string, id: string) => api(`/teams/${tid}/openings/${id}`, { method: "DELETE", auth: true }),
  importRows: (tid: string, rows: unknown[], offset: number) => api<ImportResult>(`/teams/${tid}/parties/import?offset=${offset}`, { body: { rows }, auth: true }),
  summary: (tid: string) => api<{ book: string; type: string; total: number; bills: number }[]>(`/teams/${tid}/openings/summary`, { auth: true }),
  ageing: (tid: string, type: string, book: string, asOf: string) => api<AgeingRow[]>(`/teams/${tid}/reports/ageing?type=${type}&book=${book}&asOf=${asOf}`, { auth: true }),
  accounts: (tid: string) => api<AccountInfo[]>(`/teams/${tid}/accounts`, { auth: true }),
  createAccount: (tid: string, body: Record<string, unknown>) => api<AccountInfo[]>(`/teams/${tid}/accounts`, { body, auth: true }),
  updateAccount: (tid: string, id: string, body: Record<string, unknown>) => api<AccountInfo[]>(`/teams/${tid}/accounts/${id}`, { method: "PATCH", body, auth: true }),
  removeAccount: (tid: string, id: string) => api(`/teams/${tid}/accounts/${id}`, { method: "DELETE", auth: true }),
};

export const stock = {
  summary: (tid: string) => api<StockSummaryRow[]>(`/teams/${tid}/stock/summary`, { auth: true }),
  levels: (tid: string, f: { godownId?: string; q?: string; cursor?: string }, signal?: AbortSignal) => {
    const qs = new URLSearchParams(Object.entries(f).filter(([, v]) => v) as [string, string][]); qs.set("limit", "50");
    return api<StockLevelPage>(`/teams/${tid}/stock/levels?${qs}`, { auth: true, signal });
  },
  docs: (tid: string, cursor?: string) => api<{ items: StockDocItem[]; nextCursor: string | null }>(`/teams/${tid}/stock/docs${cursor ? `?cursor=${cursor}` : ""}`, { auth: true }),
  doc: (tid: string, id: string) => api<StockDoc>(`/teams/${tid}/stock/docs/${id}`, { auth: true }),
  post: (tid: string, kind: "adjust" | "transfer" | "count", body: Record<string, unknown>) => api<StockDoc>(`/teams/${tid}/stock/${kind}`, { body, auth: true }),
  settings: (tid: string) => api<{ allowNegative: boolean }>(`/teams/${tid}/stock/settings`, { auth: true }),
  setSettings: (tid: string, allowNegative: boolean) => api<{ allowNegative: boolean }>(`/teams/${tid}/stock/settings`, { method: "PUT", body: { allowNegative }, auth: true }),
  bundles: (tid: string) => api<BundleInfo[]>(`/teams/${tid}/bundles`, { auth: true }),
  createBundle: (tid: string, body: Record<string, unknown>) => api<BundleInfo[]>(`/teams/${tid}/bundles`, { body, auth: true }),
  bundleMove: (tid: string, id: string, kind: "make" | "open", body: { godownId: string; count: number }) => api<StockDoc>(`/teams/${tid}/bundles/${id}/${kind}`, { body, auth: true }),
};

export const sales = {
  list: (tid: string, f: { kind?: string; q?: string; cursor?: string }, signal?: AbortSignal) => {
    const qs = new URLSearchParams(Object.entries(f).filter(([, v]) => v) as [string, string][]); qs.set("limit", "30");
    return api<SalesDocPage>(`/teams/${tid}/sales/docs?${qs}`, { auth: true, signal });
  },
  get: (tid: string, id: string) => api<SalesDoc>(`/teams/${tid}/sales/docs/${id}`, { auth: true }),
  items: (tid: string, q: string, partyId?: string, signal?: AbortSignal, purchase = false) => api<SalesItem[]>(`/teams/${tid}/sales/items?q=${encodeURIComponent(q)}${partyId ? `&partyId=${partyId}` : ""}${purchase ? "&purchase=1" : ""}`, { auth: true, signal }),
  createDoc: (tid: string, body: Record<string, unknown>) => api<SalesDoc>(`/teams/${tid}/sales/docs`, { body, auth: true }),
  updateDoc: (tid: string, id: string, body: Record<string, unknown>) => api<SalesDoc>(`/teams/${tid}/sales/docs/${id}`, { method: "PUT", body, auth: true }),
  invoice: (tid: string, body: Record<string, unknown>, key: string) => api<SalesDoc>(`/teams/${tid}/sales/invoices`, { body, auth: true, headers: { "idempotency-key": key } }),
  convert: (tid: string, id: string, body: Record<string, unknown>, key: string) => api<SalesDoc>(`/teams/${tid}/sales/docs/${id}/convert`, { body, auth: true, headers: { "idempotency-key": key } }),
  bill: (tid: string, body: Record<string, unknown>, key: string) => api<SalesDoc>(`/teams/${tid}/purchase/bills`, { body, auth: true, headers: { "idempotency-key": key } }),
  cancel: (tid: string, id: string, reason: string) => api<SalesDoc>(`/teams/${tid}/sales/docs/${id}/cancel`, { body: { reason }, auth: true }),
  creditNote: (tid: string, id: string, body: Record<string, unknown>, key: string) => api<SalesDoc>(`/teams/${tid}/sales/docs/${id}/credit-note`, { body, auth: true, headers: { "idempotency-key": key } }),
};

export const payments = {
  list: (tid: string, f: { partyId?: string; cursor?: string }) => {
    const qs = new URLSearchParams(Object.entries(f).filter(([, v]) => v) as [string, string][]); qs.set("limit", "30");
    return api<{ items: PaymentItem[]; nextCursor: string | null }>(`/teams/${tid}/payments?${qs}`, { auth: true });
  },
  get: (tid: string, id: string) => api<PaymentInfo>(`/teams/${tid}/payments/${id}`, { auth: true }),
  create: (tid: string, body: Record<string, unknown>, key: string) => api<PaymentInfo>(`/teams/${tid}/payments`, { body, auth: true, headers: { "idempotency-key": key } }),
  cancel: (tid: string, id: string, reason: string) => api<PaymentInfo>(`/teams/${tid}/payments/${id}/cancel`, { body: { reason }, auth: true }),
  openBills: (tid: string, partyId: string, book: string, kind: string) => api<OpenBill[]>(`/teams/${tid}/parties/${partyId}/open-bills?book=${book}&kind=${kind}`, { auth: true }),
  applyAdvance: (tid: string, partyId: string, book: string) => api<{ applied: number }>(`/teams/${tid}/parties/${partyId}/apply-advance?book=${book}`, { method: "POST", body: {}, auth: true }),
  ledger: (tid: string, partyId: string, book: string) => api<{ rows: LedgerRow[]; closing: number }>(`/teams/${tid}/parties/${partyId}/ledger?book=${book}`, { auth: true }),
  balances: (tid: string) => api<AccountBalance[]>(`/teams/${tid}/accounts/balances`, { auth: true }),
  expenses: (tid: string) => api<ExpenseItem[]>(`/teams/${tid}/expenses`, { auth: true }),
  addExpense: (tid: string, body: Record<string, unknown>) => api<ExpenseItem[]>(`/teams/${tid}/expenses`, { body, auth: true }),
  transfer: (tid: string, body: Record<string, unknown>) => api<AccountBalance[]>(`/teams/${tid}/account-transfers`, { body, auth: true }),
  dayBook: (tid: string, from: string, to: string, book: string) => api<DayBook>(`/teams/${tid}/reports/daybook?from=${from}&to=${to}${book ? `&book=${book}` : ""}`, { auth: true }),
};

export const reports = {
  dashboard: (tid: string, book: string) => api<DashboardData>(`/teams/${tid}/reports/dashboard?book=${book}`, { auth: true }),
  salesBy: (tid: string, dim: string, from: string, to: string, book: string) => api<SalesByRow[]>(`/teams/${tid}/reports/sales-by?dim=${dim}&from=${from}&to=${to}&book=${book}`, { auth: true }),
  stock: (tid: string) => api<StockSummaryDesign[]>(`/teams/${tid}/reports/stock`, { auth: true }),
};
