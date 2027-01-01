import type { Lang } from "./i18n";
import type { AdminCompanies, AdminCompany, PlanChange, ArchivePage, DeletionPlan, ShipTo, CashFlow, ChallanCover, ChallanDoc, ChallanInput, ChallanRow, Prefs } from "@dhagabook/shared";
import type { SetInfo, PendingInvite, ProfitLoss, Register, OpenProduction, UndoPlan, DashboardExtra, ItemBought, LedgerGroup, LedgerTotals, PartySummary, SalesByDesignColour, StockByCategory, DashboardData, SalesByRow, StockSummaryDesign, AccountBalance, ExpenseItem, LedgerRow, OpenBill, PaymentInfo, PaymentItem, SalesDoc, SalesDocPage, SalesItem, DocSummary, DraftInfo, PartyContext, BundleInfo, StockDoc, StockDocItem, StockLevelPage, StockSummaryRow, AccountInfo, AgeingRow, OpeningBill, PartyDetail, PartyListItem, PartyPage, ImageInfo, ImportResult, ProductDetail, ProductPage, CategoryRow, OptionGroup, Company, MasterItem, MasterKind, MemberInfo, NumberingSeries, SessionInfo, TeamSummary, TokenPair } from "@dhagabook/shared";

import type { BooksState, WhatsappUsage, WhatsappLog, WhatsappHealth, WhatsappAudienceEstimate, WhatsappBroadcast, WhatsappBroadcastDetail, AutoEvent, WhatsappAutoRule, WhatsappAutoRun, WhatsappAutoState, WhatsappConversation, WhatsappStatus, WhatsappTemplate, WhatsappThread } from "@dhagabook/shared";
import type { Gstr2bResult, Gstr2bRow, TransferItem, StockMoveRow, ProductMoveRow, BankEntry, CountDetail, CountSummary, DayEntries, ExpenseReport, PaymentSummary, RollRow, StockOverview, StockVariantHit, TransferDetail, TransferRow } from "@dhagabook/shared";

export const API_URL = process.env.NEXT_PUBLIC_API_URL ?? "http://localhost:4000";
const KEY = "dhagabook.tokens";

export class ApiError extends Error {
  constructor(public status: number, message: string) { super(message); }
}

// The access token lives only in memory; the refresh token is in an httpOnly cookie set by this site (/api/auth/*), so a script injected into a page cannot steal a long-lived login.
// A plain flag in localStorage only says "someone is signed in", so pages know to refresh instead of redirecting.
const FLAG = "dhagabook.session";
let mem: TokenPair | null = null;
const json = { "content-type": "application/json" };
export const tokens = {
  get(): TokenPair | null {
    if (mem) return mem;
    try {
      const old = localStorage.getItem(KEY);   // a login saved by an older version: move its refresh token into the cookie, once
      if (old) { const t = JSON.parse(old) as TokenPair; localStorage.removeItem(KEY); localStorage.setItem(FLAG, "1"); mem = { ...t, refreshToken: "" }; void fetch("/api/auth/store", { method: "POST", headers: json, body: JSON.stringify({ refreshToken: t.refreshToken }) }).catch(() => undefined); return mem; }
      return localStorage.getItem(FLAG) ? { accessToken: "", refreshToken: "", expiresIn: 0 } : null;
    } catch { return null; }
  },
  async set(t: TokenPair) {
    mem = { ...t, refreshToken: "" };
    try { localStorage.setItem(FLAG, "1"); } catch { /* private mode */ }
    await fetch("/api/auth/store", { method: "POST", headers: json, body: JSON.stringify({ refreshToken: t.refreshToken }) }).catch(() => undefined);
  },
  clear() { mem = null; try { localStorage.removeItem(FLAG); localStorage.removeItem(KEY); } catch { /* ignore */ } void fetch("/api/auth/store", { method: "DELETE" }).catch(() => undefined); },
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
    const issues = (body as { issues?: { path?: string; message?: string }[] }).issues;
    // "Invalid input" is useless on its own: say which field and what is wrong.
    if (Array.isArray(issues) && issues.length) {
      const nice = (p?: string) => { const w = (p ?? "").split(".").pop() ?? ""; const t = w.replace(/([A-Z])/g, " $1").replace(/(Id|Ids)$/, "").trim().toLowerCase(); return t ? t[0]!.toUpperCase() + t.slice(1) : ""; };
      throw new ApiError(r.status, issues.slice(0, 3).map((i) => `${nice(i.path) ? nice(i.path) + ": " : ""}${i.message ?? "is not valid"}`).join(". "));
    }
    throw new ApiError(r.status, typeof m === "string" ? m : r.status === 429 ? "Too many attempts. Try again in a minute." : "Something went wrong");
  }
  return body as T;
}

let refreshing: Promise<TokenPair | null> | null = null;
function refresh(): Promise<TokenPair | null> {
  // One refresh at a time: refresh tokens rotate, so parallel calls would trip reuse detection.
  refreshing ??= (async () => {
    if (!tokens.get()) return null;
    const run = async (): Promise<TokenPair | null> => {
      try {
        const r = await fetch("/api/auth/refresh", { method: "POST" });
        if (r.status === 401) { tokens.clear(); return null; }   // only a real rejection signs the person out, not a dropped connection
        if (!r.ok) return null;
        const n = (await r.json()) as { accessToken: string; expiresIn: number };
        mem = { accessToken: n.accessToken, refreshToken: "", expiresIn: n.expiresIn };
        return mem;
      } catch { return null; }
    };
    return typeof navigator !== "undefined" && navigator.locks ? navigator.locks.request("dhagabook-refresh", run) : run();
  })().finally(() => { refreshing = null; });
  return refreshing;
}

export async function api<T = void>(path: string, opts: { method?: string; body?: unknown; auth?: boolean; signal?: AbortSignal; headers?: Record<string, string> } = {}): Promise<T> {
  const init: RequestInit = { method: opts.method ?? (opts.body ? "POST" : "GET"), body: opts.body ? JSON.stringify(opts.body) : undefined, signal: opts.signal };
  if (!opts.auth) return parse<T>(await raw(path, init, undefined, opts.headers));
  let t = tokens.get();
  if (t && !t.accessToken) t = await refresh();   // after a reload there is no token in memory yet: get one first instead of sending a request that is sure to be refused
  if (!t) throw new ApiError(401, "Please sign in");
  let r = await raw(path, init, t.accessToken, opts.headers);
  if (r.status === 401 && (t = await refresh())) r = await raw(path, init, t.accessToken, opts.headers);
  return parse<T>(r);
}

/** Load a file that needs the bearer token: a photo or a PDF. */
export async function fileBlob(path: string): Promise<Blob> {
  let t = tokens.get();
  if (t && !t.accessToken) t = await refresh();
  if (!t) throw new ApiError(401, "Please sign in");
  let r = await raw(path, { method: "GET" }, t.accessToken);
  if (r.status === 401 && (t = await refresh())) r = await raw(path, { method: "GET" }, t.accessToken);
  if (!r.ok) throw new ApiError(r.status, "Could not load the file");
  return r.blob();
}
/** The same as a local object URL, for an img tag (it cannot send the token). */
export const imageUrl = async (path: string): Promise<string> => URL.createObjectURL(await fileBlob(path));

export const auth = {
  async signUp(b: { email: string; password: string; name: string }) { await tokens.set(await api<TokenPair>("/auth/signup", { body: b })); },
  async logIn(b: { email: string; password: string }) { await tokens.set(await api<TokenPair>("/auth/login", { body: b })); },
  async otpLogIn(b: { email: string; code: string }) { await tokens.set(await api<TokenPair>("/auth/otp/verify", { body: b })); },
  requestOtp: (email: string) => api("/auth/otp/request", { body: { email } }),
  verifyEmail: (b: { email: string; code: string }) => api("/auth/verify-email", { body: b }),
  resendVerification: () => api("/auth/resend-verification", { method: "POST", auth: true }),
  sessions: () => api<SessionInfo[]>("/auth/sessions", { auth: true }),
  revokeSession: (id: string) => api<void>(`/auth/sessions/${id}`, { method: "DELETE", auth: true }),
  async logOutAll() { try { await api("/auth/logout-all", { method: "POST", auth: true }); } finally { tokens.clear(); } },
  async logOut() { try { await api("/auth/logout", { method: "POST", auth: true }); } finally { tokens.clear(); } },
  me: () => api<{ userId: string; email: string; emailVerified: boolean; teamId: string | null; name?: string; phone?: string; language?: Lang; avatar?: string | null }>("/auth/me", { auth: true }),
  changePassword: (body: { oldPassword: string; newPassword: string }) => api<void>("/auth/change-password", { method: "POST", body, auth: true }),
  deletionPlan: () => api<DeletionPlan>("/auth/delete-account", { auth: true }),
  async deleteAccount(body: { password: string; confirm: string }) { await api("/auth/delete-account", { body, auth: true }); tokens.clear(); },
  updateMe: (body: { name?: string; phone?: string; language?: Lang; avatar?: string | null }) => api<{ name: string; phone: string; language: Lang; avatar: string | null }>("/auth/me", { method: "PATCH", body, auth: true }),
};

/** The platform admin's page (ADMIN_EMAILS on the server). */
export const platform = {
  companies: (q: string, page: number) => api<AdminCompanies>(`/admin/companies?q=${encodeURIComponent(q)}&page=${page}`, { auth: true }),
  change: (id: string, body: PlanChange) => api<AdminCompany>(`/admin/companies/${id}/plan`, { body, auth: true }),
};

export type AttachKind = "sales_doc" | "party" | "expense" | "employee" | "payment" | "purchase_order" | "step";
export const attachments = {
  list: (tid: string, kind: AttachKind, entityId: string) => api<{ files: { id: string; name: string; mime: string; size: number; at: string; who: string | null }[]; notes: { id: string; body: string; at: string; who: string | null }[] }>(`/teams/${tid}/attachments?kind=${kind}&entityId=${entityId}`, { auth: true }),
  counts: (tid: string, kind: AttachKind) => api<Record<string, number>>(`/teams/${tid}/attachments/counts?kind=${kind}`, { auth: true }),
  add: (tid: string, body: { kind: AttachKind; entityId: string; name: string; mime: string; data: string }) => api<{ id: string }>(`/teams/${tid}/attachments`, { body, auth: true }),
  file: (tid: string, id: string) => api<{ name: string; mime: string; data: string }>(`/teams/${tid}/attachments/${id}/file`, { auth: true }),
  remove: (tid: string, id: string) => api<void>(`/teams/${tid}/attachments/${id}`, { method: "DELETE", auth: true }),
  addNote: (tid: string, body: { kind: AttachKind; entityId: string; body: string }) => api<{ ok: boolean }>(`/teams/${tid}/record-notes`, { body, auth: true }),
  removeNote: (tid: string, id: string) => api<void>(`/teams/${tid}/record-notes/${id}`, { method: "DELETE", auth: true }),
};
export const audit = { forDoc: (tid: string, id: string) => api<{ id: string; action: string; detail: string; at: string; who: string | null }[]>(`/teams/${tid}/audit?entityId=${id}&limit=30`, { auth: true }) };
export const teams = {
  list: () => api<TeamSummary[]>("/teams", { auth: true }),
  async create(b: { name: string; gstin?: string; state?: string; city?: string; phone?: string }) {
    const r = await api<TokenPair & { team: TeamSummary }>("/teams", { body: b, auth: true });
    await tokens.set({ accessToken: r.accessToken, refreshToken: r.refreshToken, expiresIn: r.expiresIn });
    return r.team;
  },
  members: (id: string) => api<MemberInfo[]>(`/teams/${id}/members`, { auth: true }),
  invite: (id: string, b: { email: string; role: string }) => api<{ id: string; link: string; mailed: boolean }>(`/teams/${id}/invites`, { body: b, auth: true }),
  pendingInvites: (id: string) => api<PendingInvite[]>(`/teams/${id}/invites`, { auth: true }),
  revokeInvite: (id: string, inviteId: string) => api(`/teams/${id}/invites/${inviteId}`, { method: "DELETE", auth: true }),
  removeMember: (id: string, userId: string) => api(`/teams/${id}/members/${userId}`, { method: "DELETE", auth: true }),
  books: (id: string) => api<BooksState>(`/teams/${id}/books`, { auth: true }),
  setBooks: (id: string, body: { chEnabled?: boolean; code?: string; newCode?: string }) => api<BooksState>(`/teams/${id}/books`, { method: "PUT", body, auth: true }),
  leave: (id: string) => api(`/teams/${id}/leave`, { method: "POST", auth: true }),
  async acceptInvite(token: string) { await tokens.set(await api<TokenPair>("/invites/accept", { body: { token }, auth: true })); },
  updateMember: (id: string, userId: string, b: { role?: string; chAccess?: boolean; chManager?: boolean }) => api<MemberInfo>(`/teams/${id}/members/${userId}`, { method: "PATCH", body: b, auth: true }),
  async switchTo(id: string) { await tokens.set(await api<TokenPair>(`/teams/${id}/switch`, { method: "POST", auth: true })); try { localStorage.setItem("dhagabook.team", id); } catch { /* private mode */ } },
  lastUsed(): string | null { try { return localStorage.getItem("dhagabook.team"); } catch { return null; } },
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
  gettingStarted: (tid: string) => api<{ products: number; parties: number; invoices: number }>(`/teams/${tid}/getting-started`, { auth: true }),
  company: (tid: string) => api<Company>(`/teams/${tid}/company`, { auth: true }),
  /** Company details and the print look in one call; readable by anyone who can see sales. */
  printProfile: (tid: string) => api<{ company: Company; branding: Prefs["branding"]; eway?: Prefs["eway"] }>(`/teams/${tid}/print-profile`, { auth: true }),
  saveCompany: (tid: string, body: Company) => api<Company>(`/teams/${tid}/company`, { method: "PUT", body, auth: true }),
  numbering: (tid: string) => api<NumberingSeries[]>(`/teams/${tid}/numbering`, { auth: true }),
  patchNumbering: (tid: string, id: string, body: { pattern?: string; resetFy?: boolean; next?: number }) => api<NumberingSeries>(`/teams/${tid}/numbering/${id}`, { method: "PATCH", body, auth: true }),
  chNumbering: (tid: string) => api<NumberingSeries[]>(`/teams/${tid}/ch/numbering`, { auth: true }),
};

/** Image links from the API are relative; they point at the API origin. */
export const imgSrc = (path: string) => `${API_URL}${path}`;

export interface ListFilter { q?: string; categoryId?: string; colourId?: string; sizeId?: string; vendorId?: string; taxRateId?: string; minPrice?: string; maxPrice?: string; stock?: string; sort?: string; cursor?: string; archived?: string; limit?: string }
/** Everything that was deleted: bring it back, or remove it for good. */
export const archive = {
  list: (tid: string, q = "", kind = "") => api<ArchivePage>(`/teams/${tid}/archive?${new URLSearchParams({ ...(q ? { q } : {}), ...(kind ? { kind } : {}) })}`, { auth: true }),
  /** Takes a saved bill, order, return, payment or challan out of its list. */
  put: (tid: string, kind: string, id: string) => api<void>(`/teams/${tid}/archive/${kind}/${id}`, { method: "POST", auth: true }),
  restore: (tid: string, kind: string, id: string) => api<void>(`/teams/${tid}/archive/${kind}/${id}/restore`, { method: "POST", auth: true }),
  remove: (tid: string, kind: string, id: string) => api<void>(`/teams/${tid}/archive/${kind}/${id}`, { method: "DELETE", auth: true }),
};
export const catalog = {
  list: (tid: string, f: ListFilter, signal?: AbortSignal) => {
    const qs = new URLSearchParams(Object.entries(f).filter(([, v]) => v) as [string, string][]);
    if (!qs.has("limit")) qs.set("limit", "50");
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
  addToMatrix: (tid: string, id: string, body: { colourIds?: string[]; sizeIds?: string[]; colourCode?: string }) => api<ProductDetail>(`/teams/${tid}/products/${id}/matrix`, { body, auth: true }),
  productPricelists: (tid: string, id: string) => api<{ id: string; name: string; priceCode: string; price: number | null }[]>(`/teams/${tid}/products/${id}/pricelists`, { auth: true }),
  categories: (tid: string) => api<CategoryRow[]>(`/teams/${tid}/categories`, { auth: true }),
  updateCategory: (tid: string, id: string, body: { name?: string; archived?: boolean; defaultTaxRateId?: string | null; defaultHsn?: string }) => api<CategoryRow>(`/teams/${tid}/categories/${id}`, { method: "PATCH", body, auth: true }),
  createCategory: (tid: string, body: Record<string, unknown>) => api<CategoryRow>(`/teams/${tid}/categories`, { body, auth: true }),
  optionGroups: (tid: string) => api<OptionGroup[]>(`/teams/${tid}/option-groups`, { auth: true }),
  createOptionGroup: (tid: string, body: { name: string; hint?: string }) => api<OptionGroup[]>(`/teams/${tid}/option-groups`, { body, auth: true }),
  addOptionValue: (tid: string, gid: string, name: string) => api<OptionGroup[]>(`/teams/${tid}/option-groups/${gid}/values`, { body: { name }, auth: true }),
  removeOptionValue: (tid: string, id: string) => api<OptionGroup[]>(`/teams/${tid}/option-values/${id}`, { method: "DELETE", auth: true }),
  vendors: (tid: string) => api<{ items: { id: string; name: string }[] }>(`/teams/${tid}/parties?kind=vendor&limit=100`, { auth: true }),
  importRows: (tid: string, rows: unknown[], offset: number) => api<ImportResult>(`/teams/${tid}/products/import?offset=${offset}`, { body: { rows }, auth: true }),
  labels: (tid: string, variantIds: string[], pricelistId?: string) => api<LabelRow[]>(`/teams/${tid}/labels?variantIds=${variantIds.join(",")}${pricelistId ? `&pricelistId=${pricelistId}` : ""}`, { auth: true }),
  pricelists: (tid: string) => api<{ id: string; name: string; priceCode: string; itemCount: number }[]>(`/teams/${tid}/pricelists`, { auth: true }),
  createPricelist: (tid: string, body: { name: string; priceCode?: string }) => api(`/teams/${tid}/pricelists`, { body, auth: true }),
  pricelistItems: (tid: string, id: string) => api<{ productId: string; designNo: string; name: string; price: number }[]>(`/teams/${tid}/pricelists/${id}/items`, { auth: true }),
  setPricelistItems: (tid: string, id: string, items: { productId: string; price: number }[]) => api(`/teams/${tid}/pricelists/${id}/items`, { method: "PUT", body: { items }, auth: true }),
  async uploadImage(tid: string, productId: string, file: Blob, slot?: string, colourId?: string): Promise<ImageInfo> {
    return postImage<ImageInfo>(`/teams/${tid}/products/${productId}/images${slot ? `?slot=${slot}` : colourId ? `?colourId=${colourId}` : ""}`, file);
  },
};
/** Photos are shrunk in the browser first (saves mobile data, and Vercel caps request bodies at 4.5 MB). */
async function postImage<T>(path: string, file: Blob): Promise<T> {
    const shrunk = await shrinkImage(file);
    const run = async (token: string) => fetch(`${API_URL}${path}`, { method: "POST", body: shrunk, headers: { "content-type": shrunk.type, authorization: `Bearer ${token}` }, signal: AbortSignal.timeout(30_000) });
    let t = tokens.get();
    if (!t) throw new ApiError(401, "Please sign in");
    let r = await run(t.accessToken);
    if (r.status === 401 && (t = await refresh())) r = await run(t.accessToken);
    return parse<T>(r);
}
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

export interface PartyInput {
  name: string; kinds: string[]; phone: string; email: string; gstin: string; address: string; city: string; pincode: string; creditDays: number; notes: string; agentId?: string | null; pricelistId?: string | null; force?: boolean;
  pan?: string; contactPerson?: string; deliveryAddress?: string; creditLimit?: number; bankAccountName?: string; bankAccountNo?: string; bankIfsc?: string; commissionRate?: number; commissionBasis?: "payment" | "billing";
  extra?: { label: string; value: string }[]; opening?: { amount: number; type: "receivable" | "payable"; book?: "gst" | "ch" };
}
export const challans = {
  list: (tid: string) => api<ChallanRow[]>(`/teams/${tid}/challans`, { auth: true }),
  /** Challans already made for the goods of one order or invoice, and what is left to send. */
  forDoc: (tid: string, docId: string) => api<ChallanCover>(`/teams/${tid}/challans/for-doc/${docId}`, { auth: true }),
  get: (tid: string, id: string) => api<ChallanDoc>(`/teams/${tid}/challans/${id}`, { auth: true }),
  create: (tid: string, body: ChallanInput) => api<ChallanDoc>(`/teams/${tid}/challans`, { body, auth: true }),
  cancel: (tid: string, id: string) => api<ChallanDoc>(`/teams/${tid}/challans/${id}/cancel`, { body: {}, auth: true }),
};

export const parties = {
  list: (tid: string, f: { q?: string; kind?: string; city?: string; agentId?: string; hasBalance?: string; archived?: string; cursor?: string }, signal?: AbortSignal) => {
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
  ageing: (tid: string, type: string, book: string, asOf: string, f: { partyId?: string; agentId?: string } = {}) => api<AgeingRow[]>(`/teams/${tid}/reports/ageing?type=${type}&book=${book}&asOf=${asOf}${f.partyId ? `&partyId=${f.partyId}` : ""}${f.agentId ? `&agentId=${f.agentId}` : ""}`, { auth: true }),
  kindSummary: (tid: string, kind: string) => api<PartySummary>(`/teams/${tid}/parties/summary?kind=${kind}`, { auth: true }),
  itemsBought: (tid: string, id: string) => api<ItemBought[]>(`/teams/${tid}/parties/${id}/items-bought`, { auth: true }),
  accounts: (tid: string, archived = false) => api<AccountInfo[]>(`/teams/${tid}/accounts${archived ? "?archived=1" : ""}`, { auth: true }),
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
  sets: (tid: string) => api<SetInfo[]>(`/teams/${tid}/sets`, { auth: true }),
  createSet: (tid: string, body: Record<string, unknown>) => api<SetInfo[]>(`/teams/${tid}/sets`, { body, auth: true }),
  customBundle: (tid: string, id: string, body: Record<string, unknown>) => api<BundleInfo[]>(`/teams/${tid}/sets/${id}/custom`, { body, auth: true }),
  addSetOverride: (tid: string, id: string, body: Record<string, unknown>) => api<SetInfo[]>(`/teams/${tid}/sets/${id}/overrides`, { body, auth: true }),
  removeSetOverride: (tid: string, id: string, oid: string) => api<SetInfo[]>(`/teams/${tid}/sets/${id}/overrides/${oid}`, { method: "DELETE", auth: true }),
  archiveSet: (tid: string, id: string, archived: boolean) => api<SetInfo[]>(`/teams/${tid}/sets/${id}`, { method: "PATCH", body: { archived }, auth: true }),
  bundles: (tid: string) => api<BundleInfo[]>(`/teams/${tid}/bundles`, { auth: true }),
  uploadBundleImage: (tid: string, id: string, file: Blob) => postImage<{ imageUrl: string; thumbUrl: string; lqip: string }>(`/teams/${tid}/bundles/${id}/image`, file),
  createBundle: (tid: string, body: Record<string, unknown>) => api<BundleInfo[]>(`/teams/${tid}/bundles`, { body, auth: true }),
  bundleMove: (tid: string, id: string, kind: "make" | "open", body: { godownId: string; count: number }) => api<StockDoc>(`/teams/${tid}/bundles/${id}/${kind}`, { body, auth: true }),
  setBundlePrice: (tid: string, id: string, price: number | null) => api<BundleInfo[]>(`/teams/${tid}/bundles/${id}`, { method: "PATCH", body: { price }, auth: true }),
  archiveBundle: (tid: string, id: string, archived: boolean) => api<BundleInfo[]>(`/teams/${tid}/bundles/${id}`, { method: "PATCH", body: { archived }, auth: true }),
  overview: (tid: string, f: { godownId?: string; q?: string; categoryId?: string; below?: boolean; slow?: boolean; offset?: number }, signal?: AbortSignal) => {
    const qs = new URLSearchParams(Object.entries({ ...f, below: f.below ? "1" : "", slow: f.slow ? "1" : "", offset: f.offset ? String(f.offset) : "" }).filter(([, v]) => v) as [string, string][]);
    return api<StockOverview>(`/teams/${tid}/stock/overview?${qs}`, { auth: true, signal });
  },
  setAlert: (tid: string, variantId: string, below: number) => api(`/teams/${tid}/stock/alerts/${variantId}`, { method: "PUT", body: { below }, auth: true }),
  variants: (tid: string, q: string, godownId?: string, signal?: AbortSignal, variantId?: string) => api<StockVariantHit[]>(`/teams/${tid}/stock/variants?q=${encodeURIComponent(q)}${godownId ? `&godownId=${godownId}` : ""}${variantId ? `&variantId=${variantId}` : ""}`, { auth: true, signal }),
  productMoves: (tid: string, productId: string, godownId = "") => api<ProductMoveRow[]>(`/teams/${tid}/stock/product-moves/${productId}${godownId ? `?godownId=${godownId}` : ""}`, { auth: true }),
  ledger: (tid: string, variantId: string) => api<StockMoveRow[]>(`/teams/${tid}/stock/ledger/${variantId}`, { auth: true }),
  transfers: (tid: string, f: { status?: string; from?: string; to?: string; fromDate?: string; toDate?: string; q?: string }) => {
    const qs = new URLSearchParams(Object.entries(f).filter(([, v]) => v) as [string, string][]);
    return api<TransferRow[]>(`/teams/${tid}/stock/transfers?${qs}`, { auth: true });
  },
  cancelTransfer: (tid: string, docId: string) => api<TransferRow>(`/teams/${tid}/stock/transfers/${docId}/cancel`, { method: "POST", body: {}, auth: true }),
  reverseTransfer: (tid: string, docId: string) => api<unknown>(`/teams/${tid}/stock/transfers/${docId}/reverse`, { method: "POST", body: {}, auth: true }),
  receiveTransfer: (tid: string, docId: string) => api<TransferRow>(`/teams/${tid}/stock/transfers/${docId}/receive`, { method: "POST", body: {}, auth: true }),
  transferDetail: (tid: string, docId: string) => api<TransferDetail>(`/teams/${tid}/stock/transfers/${docId}`, { auth: true }),
  receiveTransferLines: (tid: string, docId: string, lines: { variantId: string; qty: number }[]) => api<TransferDetail>(`/teams/${tid}/stock/transfers/${docId}/receive`, { method: "POST", body: { lines }, auth: true }),
  rolls: (tid: string, f: { kind?: string; godownId?: string; productId?: string; free?: boolean; q?: string }) => {
    const qs = new URLSearchParams(Object.entries({ ...f, free: f.free ? "1" : "" }).filter(([, v]) => v) as [string, string][]);
    return api<RollRow[]>(`/teams/${tid}/rolls?${qs}`, { auth: true });
  },
  addRoll: (tid: string, body: Record<string, unknown>) => api<RollRow>(`/teams/${tid}/rolls`, { body, auth: true }),
  setRoll: (tid: string, id: string, body: { status: string; promisedTo?: string }) => api<RollRow>(`/teams/${tid}/rolls/${id}`, { method: "PATCH", body, auth: true }),
  counts: (tid: string) => api<CountSummary[]>(`/teams/${tid}/stock/counts`, { auth: true }),
  startCount: (tid: string, godownId: string) => api<CountDetail>(`/teams/${tid}/stock/counts`, { body: { godownId }, auth: true }),
  count: (tid: string, id: string) => api<CountDetail>(`/teams/${tid}/stock/counts/${id}`, { auth: true }),
  countLine: (tid: string, id: string, variantId: string, counted: number | null) => api<CountDetail>(`/teams/${tid}/stock/counts/${id}/line`, { method: "PUT", body: { variantId, counted }, auth: true }),
  scanCount: (tid: string, id: string, code: string) => api<{ detail: CountDetail; message: string }>(`/teams/${tid}/stock/counts/${id}/scan`, { method: "POST", body: { code }, auth: true }),
  discardCount: (tid: string, id: string) => api<CountDetail>(`/teams/${tid}/stock/counts/${id}/discard`, { method: "POST", body: {}, auth: true }),
  refreshCount: (tid: string, id: string) => api<CountDetail>(`/teams/${tid}/stock/counts/${id}/refresh`, { method: "POST", body: {}, auth: true }),
  postCount: (tid: string, id: string) => api<CountDetail>(`/teams/${tid}/stock/counts/${id}/post`, { method: "POST", body: {}, auth: true }),
};

export interface DocFilter { kind?: string; status?: string; state?: string; q?: string; partyId?: string; transporterId?: string; agentId?: string; from?: string; to?: string; book?: string; pay?: string; einv?: string; /** "0" leaves the archived ones out. */ archived?: "0"; cursor?: string }
const qsOf = (f: Record<string, string | undefined>, limit = 30) => { const qs = new URLSearchParams(Object.entries(f).filter(([, v]) => v) as [string, string][]); qs.set("limit", String(limit)); return qs; };
const idem = (key: string) => ({ "idempotency-key": key });
/** Sales documents (quotation, order, invoice, credit note). Vendor bills use the same tables, read through /purchase/*. */
/** WhatsApp's own refusal comes back as an answer with `error`; callers treat it like any other failure. */
const refusal = (r: WhatsappStatus) => { if (r.error) throw new ApiError(400, r.error); return r; };
export const whatsapp = {
  status: (tid: string) => api<WhatsappStatus>(`/teams/${tid}/whatsapp/status`, { auth: true }),
  connect: (tid: string, body: { phoneNumberId: string; token: string; wabaId?: string; appSecret?: string }) => api<WhatsappStatus>(`/teams/${tid}/whatsapp/connection`, { method: "PUT", body, auth: true }),
  saveSecret: (tid: string, appSecret: string) => api<WhatsappStatus>(`/teams/${tid}/whatsapp/secret`, { method: "PUT", body: { appSecret }, auth: true }),
  disconnect: (tid: string) => api<WhatsappStatus>(`/teams/${tid}/whatsapp/connection`, { method: "DELETE", auth: true }),
  test: (tid: string, to: string) => api<WhatsappStatus>(`/teams/${tid}/whatsapp/test`, { body: { to }, auth: true }).then(refusal),
  chats: (tid: string, q = "", before?: string) => api<{ items: WhatsappConversation[]; next: string | null }>(`/teams/${tid}/whatsapp/conversations?q=${encodeURIComponent(q)}${before ? `&before=${encodeURIComponent(before)}` : ""}`, { auth: true }),
  unread: (tid: string) => api<{ unread: number }>(`/teams/${tid}/whatsapp/unread`, { auth: true }),
  thread: (tid: string, peer: string) => api<WhatsappThread>(`/teams/${tid}/whatsapp/conversations/${peer}`, { auth: true }),
  markRead: (tid: string, peer: string) => api(`/teams/${tid}/whatsapp/conversations/${peer}/read`, { method: "POST", auth: true }),
  optOut: (tid: string, peer: string, out: boolean) => api(`/teams/${tid}/whatsapp/conversations/${peer}/optout`, { method: "PUT", body: { out }, auth: true }),
  reply: (tid: string, peer: string, body: { text: string; file?: { filename: string; mime: string; base64: string } }) => api<WhatsappThread>(`/teams/${tid}/whatsapp/conversations/${peer}/messages`, { body, auth: true }),
  mediaUrl: async (tid: string, id: string): Promise<string> => {
    const t = tokens.get()?.accessToken ? tokens.get() : await refresh(); const r = await fetch(`${API_URL}/teams/${tid}/whatsapp/media/${id}`, { headers: { authorization: `Bearer ${t?.accessToken ?? ""}` } });
    if (!r.ok) throw new ApiError(r.status, "Could not open the file");
    return URL.createObjectURL(await r.blob());
  },
  templates: (tid: string) => api<WhatsappTemplate[]>(`/teams/${tid}/whatsapp/templates`, { auth: true }),
  saveTemplate: (tid: string, body: Omit<WhatsappTemplate, "id" | "status" | "rejectReason" | "updatedAt">, id?: string) => id
    ? api<WhatsappTemplate>(`/teams/${tid}/whatsapp/templates/${id}`, { method: "PUT", body, auth: true })
    : api<WhatsappTemplate>(`/teams/${tid}/whatsapp/templates`, { body, auth: true }),
  deleteTemplate: (tid: string, id: string) => api(`/teams/${tid}/whatsapp/templates/${id}`, { method: "DELETE", auth: true }),
  submitTemplate: (tid: string, id: string) => api<WhatsappTemplate & { error?: string }>(`/teams/${tid}/whatsapp/templates/${id}/submit`, { method: "POST", auth: true }),
  syncTemplates: (tid: string) => api<{ templates: WhatsappTemplate[]; found: number; added: number; usable: number; error?: string }>(`/teams/${tid}/whatsapp/templates/sync`, { method: "POST", auth: true }),
  paymentReminder: (tid: string, body: { partyId: string; amount: number; dueText: string }) => api<{ sent: boolean; error?: string }>(`/teams/${tid}/whatsapp/payment-reminder`, { method: "POST", body, auth: true }),
  sendTemplate: (tid: string, peer: string, body: { templateId: string; vars: string[]; buttonVars?: string[]; file?: { filename: string; mime: string; base64: string } }) => api<WhatsappThread & { error?: string }>(`/teams/${tid}/whatsapp/conversations/${peer}/template`, { body, auth: true }),
  automation: (tid: string) => api<WhatsappAutoState>(`/teams/${tid}/whatsapp/automation`, { auth: true }),
  setRule: (tid: string, e: AutoEvent, body: { enabled: boolean; templateId: string | null; days: number }) => api<WhatsappAutoRule>(`/teams/${tid}/whatsapp/automation/${e}`, { method: "PUT", body, auth: true }),
  runAutomation: (tid: string) => api<WhatsappAutoRun>(`/teams/${tid}/whatsapp/automation/run`, { method: "POST", auth: true }),
  retryQueue: (tid: string, id: string) => api(`/teams/${tid}/whatsapp/automation/queue/${id}/retry`, { method: "POST", auth: true }),
  share: (tid: string, peer: string, items: { productId: string; caption: string }[]) => api<WhatsappThread & { sent: number }>(`/teams/${tid}/whatsapp/conversations/${peer}/share`, { body: { items }, auth: true }),
  broadcasts: (tid: string) => api<WhatsappBroadcast[]>(`/teams/${tid}/whatsapp/broadcasts`, { auth: true }),
  estimate: (tid: string, kind: string, city: string) => api<WhatsappAudienceEstimate>(`/teams/${tid}/whatsapp/broadcasts/estimate?kind=${kind}&city=${encodeURIComponent(city)}`, { auth: true }),
  createBroadcast: (tid: string, body: { name: string; templateId: string; vars: { source: "name" | "text"; text: string }[]; audience: { kind: string; city: string; partyIds: string[] } }) => api<WhatsappBroadcastDetail>(`/teams/${tid}/whatsapp/broadcasts`, { body, auth: true }),
  broadcast: (tid: string, id: string, status = "") => api<WhatsappBroadcastDetail>(`/teams/${tid}/whatsapp/broadcasts/${id}?status=${status}`, { auth: true }),
  sendBroadcast: (tid: string, id: string, scheduledAt: string | null) => api<WhatsappBroadcastDetail>(`/teams/${tid}/whatsapp/broadcasts/${id}/send`, { body: { scheduledAt }, auth: true }),
  continueBroadcast: (tid: string, id: string) => api<WhatsappBroadcastDetail>(`/teams/${tid}/whatsapp/broadcasts/${id}/continue`, { method: "POST", auth: true }),
  cancelBroadcast: (tid: string, id: string) => api<WhatsappBroadcastDetail>(`/teams/${tid}/whatsapp/broadcasts/${id}/cancel`, { method: "POST", auth: true }),
  resendFailed: (tid: string, id: string) => api<WhatsappBroadcastDetail>(`/teams/${tid}/whatsapp/broadcasts/${id}/resend-failed`, { method: "POST", auth: true }),
  usage: (tid: string) => api<WhatsappUsage>(`/teams/${tid}/whatsapp/usage`, { auth: true }),
  setLimits: (tid: string, body: { perMinute: number; dailyCap: number }) => api<WhatsappUsage>(`/teams/${tid}/whatsapp/limits`, { method: "PUT", body, auth: true }),
  log: (tid: string, p: Record<string, string>) => api<WhatsappLog>(`/teams/${tid}/whatsapp/messages?${new URLSearchParams(Object.entries(p).filter(([, v]) => v))}`, { auth: true }),
  editTemplate: (tid: string, id: string, body: { headerText: string; body: string; footer: string; examples: string[] }) => api<WhatsappTemplate & { error?: string }>(`/teams/${tid}/whatsapp/templates/${id}/edit`, { method: "POST", body, auth: true }),
  health: (tid: string) => api<WhatsappHealth>(`/teams/${tid}/whatsapp/health`, { auth: true }),
  resendMessage: (tid: string, id: string) => api<{ error?: string }>(`/teams/${tid}/whatsapp/messages/${id}/resend`, { method: "POST", auth: true }),
  send: (tid: string, body: { to: string; text: string; pdf?: { filename: string; base64: string } }) => api<WhatsappStatus>(`/teams/${tid}/whatsapp/send`, { body, auth: true }).then(refusal),
};
export const sales = {
  list: (tid: string, f: DocFilter, signal?: AbortSignal) => api<SalesDocPage>(`/teams/${tid}/${f.kind === "bill" || f.kind === "debit_note" ? "purchase/docs" : "sales/docs"}?${qsOf({ ...f }, 30)}`, { auth: true, signal }),
  get: (tid: string, id: string) => api<SalesDoc>(`/teams/${tid}/sales/docs/${id}`, { auth: true }),
  getBill: (tid: string, id: string) => api<SalesDoc>(`/teams/${tid}/purchase/docs/${id}`, { auth: true }),
  /** Exactly these items, such as the lines of a saved draft. */
  itemsById: (tid: string, ids: string[], purchase = false) => api<SalesItem[]>(`/teams/${tid}/sales/items?q=&ids=${ids.join(",")}${purchase ? "&purchase=1" : ""}`, { auth: true }),
  items: (tid: string, q: string, partyId?: string, signal?: AbortSignal, purchase = false, cat?: string) => api<SalesItem[]>(`/teams/${tid}/sales/items?q=${encodeURIComponent(q)}${partyId ? `&partyId=${partyId}` : ""}${purchase ? "&purchase=1" : ""}${cat ? `&cat=${cat}` : ""}`, { auth: true, signal }),
  summary: (tid: string, kind: "invoice" | "bill", book = "gst") => api<DocSummary>(`/teams/${tid}/${kind === "bill" ? "purchase" : "sales"}/summary?book=${book}`, { auth: true }),
  context: (tid: string, kind: "invoice" | "bill", partyId: string) => api<PartyContext>(`/teams/${tid}/${kind === "bill" ? "purchase" : "sales"}/party-context?partyId=${partyId}`, { auth: true }),
  createDoc: (tid: string, body: Record<string, unknown>) => api<SalesDoc>(`/teams/${tid}/sales/docs`, { body, auth: true }),
  updateDoc: (tid: string, id: string, body: Record<string, unknown>) => api<SalesDoc>(`/teams/${tid}/sales/docs/${id}`, { method: "PUT", body, auth: true }),
  /** Correct a saved invoice or vendor bill: same number, same payments. */
  editBill: (tid: string, kind: "invoice" | "bill", id: string, body: Record<string, unknown>) => api<SalesDoc>(`/teams/${tid}/${kind === "bill" ? "purchase/bills" : "sales/invoices"}/${id}`, { method: "PUT", body, auth: true }),
  invoice: (tid: string, body: Record<string, unknown>, key: string) => api<SalesDoc>(`/teams/${tid}/sales/invoices`, { body, auth: true, headers: idem(key) }),
  bill: (tid: string, body: Record<string, unknown>, key: string) => api<SalesDoc>(`/teams/${tid}/purchase/bills`, { body, auth: true, headers: idem(key) }),
  dispatch: (tid: string, id: string, body: { transporterId: string | null; lrNo: string; vehicleNo: string; dispatchedOn: string | null; note?: string; bales?: number; freightTerms?: string; shipTo?: ShipTo | null }) => api<SalesDoc>(`/teams/${tid}/sales/docs/${id}/dispatch`, { method: "PUT", body, auth: true }),
  convert: (tid: string, id: string, body: Record<string, unknown>, key: string) => api<SalesDoc>(`/teams/${tid}/sales/docs/${id}/convert`, { body, auth: true, headers: idem(key) }),
  fulfil: (tid: string, id: string, status: string) => api<SalesDoc>(`/teams/${tid}/sales/docs/${id}/fulfil`, { body: { status }, auth: true }),
  /** `production`: also cancel the unfinished production made for the order. */
  cancel: (tid: string, id: string, reason: string, production = false) => api<SalesDoc>(`/teams/${tid}/sales/docs/${id}/cancel`, { body: { reason, production }, auth: true }),
  openProduction: (tid: string, id: string) => api<OpenProduction[]>(`/teams/${tid}/sales/docs/${id}/open-production`, { auth: true }),
  undoCheck: (tid: string, id: string) => api<UndoPlan>(`/teams/${tid}/sales/docs/${id}/undo-check`, { auth: true }),
  undo: (tid: string, id: string, reason: string, production = false) => api<UndoPlan>(`/teams/${tid}/sales/docs/${id}/undo`, { body: { reason, production }, auth: true }),
  deleteCheck: (tid: string, id: string) => api<{ blockers: { text: string; href: string }[]; notes?: string[] }>(`/teams/${tid}/sales/docs/${id}/delete-check`, { auth: true }),
  valueNote: (tid: string, id: string, body: { type: "rate_difference" | "discount" | "debit"; amount: number; reason: string }, key: string) => api<SalesDoc>(`/teams/${tid}/sales/docs/${id}/value-note`, { body, auth: true, headers: idem(key) }),
  creditNote: (tid: string, id: string, body: Record<string, unknown>, key: string) => api<SalesDoc>(`/teams/${tid}/sales/docs/${id}/credit-note`, { body, auth: true, headers: idem(key) }),
  drafts: {
    list: (tid: string, kind: "invoice" | "bill", q?: string) => api<SalesDocPage>(`/teams/${tid}/${kind === "bill" ? "purchase" : "sales"}/drafts?${qsOf({ q })}`, { auth: true }),
    get: (tid: string, kind: "invoice" | "bill", id: string) => api<DraftInfo>(`/teams/${tid}/${kind === "bill" ? "purchase" : "sales"}/drafts/${id}`, { auth: true }),
    save: (tid: string, kind: "invoice" | "bill", body: Record<string, unknown>, id?: string) => api<DraftInfo>(`/teams/${tid}/${kind === "bill" ? "purchase" : "sales"}/drafts${id ? `/${id}` : ""}`, { method: id ? "PUT" : "POST", body, auth: true }),
    remove: (tid: string, kind: "invoice" | "bill", id: string) => api(`/teams/${tid}/${kind === "bill" ? "purchase" : "sales"}/drafts/${id}`, { method: "DELETE", auth: true }),
    confirm: (tid: string, kind: "invoice" | "bill", id: string, key: string) => api<SalesDoc>(`/teams/${tid}/${kind === "bill" ? "purchase" : "sales"}/drafts/${id}/confirm`, { method: "POST", body: {}, auth: true, headers: idem(key) }),
  },
};

export const payments = {
  list: (tid: string, f: { partyId?: string; kind?: string; mode?: string; from?: string; to?: string; q?: string; cheques?: boolean; archived?: "0"; cursor?: string }, signal?: AbortSignal) => {
    const qs = new URLSearchParams(Object.entries({ ...f, cheques: f.cheques ? "1" : "" }).filter(([, v]) => v) as [string, string][]); qs.set("limit", "100");
    return api<{ items: PaymentItem[]; nextCursor: string | null }>(`/teams/${tid}/payments?${qs}`, { auth: true, signal });
  },
  summary: (tid: string, from: string, to: string) => api<PaymentSummary>(`/teams/${tid}/payments-summary?from=${from}&to=${to}`, { auth: true }),
  cheque: (tid: string, id: string, status: "cleared" | "bounced") => api<PaymentInfo>(`/teams/${tid}/payments/${id}/cheque`, { method: "POST", body: { status }, auth: true }),
  expenseReport: (tid: string, f: { from?: string; to?: string; category?: string; mode?: string; q?: string }) => {
    const qs = new URLSearchParams(Object.entries(f).filter(([, v]) => v) as [string, string][]);
    return api<ExpenseReport>(`/teams/${tid}/expenses-report?${qs}`, { auth: true });
  },
  editExpense: (tid: string, id: string, body: Record<string, unknown>) => api<{ ok: boolean }>(`/teams/${tid}/expenses/${id}`, { method: "PUT", body, auth: true }),
  transfersList: (tid: string) => api<TransferItem[]>(`/teams/${tid}/account-transfers`, { auth: true }),
  editTransfer: (tid: string, id: string, body: Record<string, unknown>) => api<AccountBalance[]>(`/teams/${tid}/account-transfers/${id}`, { method: "PUT", body, auth: true }),
  deleteTransfer: (tid: string, id: string) => api<AccountBalance[]>(`/teams/${tid}/account-transfers/${id}`, { method: "DELETE", auth: true }),
  deleteExpense: (tid: string, id: string) => api(`/teams/${tid}/expenses/${id}`, { method: "DELETE", auth: true }),
  setMeta: (tid: string, id: string, body: { last4: string; note: string }) => api<AccountBalance[]>(`/teams/${tid}/accounts/${id}/meta`, { method: "PUT", body, auth: true }),
  bankEntries: (tid: string, accountId?: string, status: "open" | "matched" | "ignored" = "open") => api<BankEntry[]>(`/teams/${tid}/bank-entries?${new URLSearchParams({ ...(accountId ? { accountId } : {}), status }).toString()}`, { auth: true }),
  ignoreBank: (tid: string, id: string, ignored: boolean) => api<BankEntry[]>(`/teams/${tid}/bank-entries/${id}/ignore`, { body: { ignored }, auth: true }),
  unmatchBank: (tid: string, id: string) => api<BankEntry[]>(`/teams/${tid}/bank-entries/${id}/unmatch`, { body: {}, auth: true }),
  importBank: (tid: string, body: { accountId: string; rows: { date: string; text: string; amount: number }[] }) => api<BankEntry[]>(`/teams/${tid}/bank-entries/import`, { body, auth: true }),
  matchBank: (tid: string, id: string, body: Record<string, unknown>) => api<BankEntry[]>(`/teams/${tid}/bank-entries/${id}/match`, { body, auth: true }),
  dayEntries: (tid: string, from: string, to: string, book: string) => api<DayEntries>(`/teams/${tid}/reports/day-book?from=${from}&to=${to}${book ? `&book=${book}` : ""}`, { auth: true }),
  get: (tid: string, id: string) => api<PaymentInfo>(`/teams/${tid}/payments/${id}`, { auth: true }),
  create: (tid: string, body: Record<string, unknown>, key: string) => api<PaymentInfo>(`/teams/${tid}/payments`, { body, auth: true, headers: { "idempotency-key": key } }),
  edit: (tid: string, id: string, body: { date: string; mode: string; reference: string; note: string; accountId: string }) => api<PaymentInfo>(`/teams/${tid}/payments/${id}`, { method: "PUT", body, auth: true }),
  cancel: (tid: string, id: string, reason: string) => api<PaymentInfo>(`/teams/${tid}/payments/${id}/cancel`, { body: { reason }, auth: true }),
  openBills: (tid: string, partyId: string, book: string, kind: string) => api<OpenBill[]>(`/teams/${tid}/parties/${partyId}/open-bills?book=${book}&kind=${kind}`, { auth: true }),
  applyAdvance: (tid: string, partyId: string, book: string) => api<{ applied: number }>(`/teams/${tid}/parties/${partyId}/apply-advance?book=${book}`, { method: "POST", body: {}, auth: true }),
  ledger: (tid: string, partyId: string, book: string) => api<{ rows: LedgerRow[]; closing: number }>(`/teams/${tid}/parties/${partyId}/ledger?book=${book}`, { auth: true }),
  balances: (tid: string) => api<AccountBalance[]>(`/teams/${tid}/accounts/balances`, { auth: true }),
  expenses: (tid: string) => api<ExpenseItem[]>(`/teams/${tid}/expenses`, { auth: true }),
  addExpense: (tid: string, body: Record<string, unknown>) => api<ExpenseItem[]>(`/teams/${tid}/expenses`, { body, auth: true }),
  transfer: (tid: string, body: Record<string, unknown>) => api<AccountBalance[]>(`/teams/${tid}/account-transfers`, { body, auth: true }),
};

export const reports = {
  dashboard: (tid: string, book: string) => api<DashboardData & DashboardExtra>(`/teams/${tid}/reports/dashboard?book=${book}`, { auth: true }),
  purchaseByVendor: (tid: string, from: string, to: string, book: string) => api<SalesByRow[]>(`/teams/${tid}/reports/purchase-by-vendor?from=${from}&to=${to}&book=${book}`, { auth: true }),
  register: (tid: string, side: "sales" | "purchase", from: string, to: string, book: string) => api<Register>(`/teams/${tid}/reports/register?side=${side}&from=${from}&to=${to}&book=${book}`, { auth: true }),
  profitLoss: (tid: string, from: string, to: string, book: string) => api<ProfitLoss>(`/teams/${tid}/reports/profit-loss?from=${from}&to=${to}&book=${book}`, { auth: true }),
  salesBy: (tid: string, dim: string, from: string, to: string, book: string) => api<SalesByRow[]>(`/teams/${tid}/reports/sales-by?dim=${dim}&from=${from}&to=${to}&book=${book}`, { auth: true }),
  stock: (tid: string) => api<StockSummaryDesign[]>(`/teams/${tid}/reports/stock`, { auth: true }),
  salesByDesignColour: (tid: string, from: string, to: string, book: string, categoryId?: string) => api<SalesByDesignColour[]>(`/teams/${tid}/reports/sales-by-design-colour?from=${from}&to=${to}&book=${book}${categoryId ? `&categoryId=${categoryId}` : ""}`, { auth: true }),
  stockByCategory: (tid: string, godownId?: string) => api<StockByCategory[]>(`/teams/${tid}/reports/stock-by-category${godownId ? `?godownId=${godownId}` : ""}`, { auth: true }),
  gstr2b: (tid: string, body: { from: string; to: string; book: string; rows: Gstr2bRow[] }) => api<Gstr2bResult>(`/teams/${tid}/reports/gstr2b-match`, { body, auth: true }),
  cashFlow: (tid: string, from: string, to: string, book: string) => api<CashFlow>(`/teams/${tid}/reports/cash-flow?from=${from}&to=${to}&book=${book}`, { auth: true }),
  trialBalance: (tid: string, book: string) => api<LedgerTotals & { stock: number }>(`/teams/${tid}/reports/trial-balance?book=${book}`, { auth: true }),
  ledgerTotals: (tid: string, book: string) => api<LedgerTotals>(`/teams/${tid}/reports/ledger-totals?book=${book}`, { auth: true }),
  gstPayments: (tid: string) => api<{ id: string; date: string; amount: number; challan: string; note: string }[]>(`/teams/${tid}/gst-payments`, { auth: true }),
  addGstPayment: (tid: string, body: { date: string; amount: number; challan: string; note: string }) => api<{ id: string; date: string; amount: number; challan: string; note: string }[]>(`/teams/${tid}/gst-payments`, { method: "POST", body, auth: true }),
  removeGstPayment: (tid: string, id: string) => api<{ id: string; date: string; amount: number; challan: string; note: string }[]>(`/teams/${tid}/gst-payments/${id}`, { method: "DELETE", auth: true }),
  ledgerGroup: (tid: string, group: string, book: string, asOf = "") => api<LedgerGroup>(`/teams/${tid}/reports/ledger-group?group=${group}&book=${book}${asOf ? `&asOf=${asOf}` : ""}`, { auth: true }),
};
