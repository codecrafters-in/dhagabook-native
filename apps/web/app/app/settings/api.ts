import type { Company, MasterItem, MasterKind, NumberingSeries, PrefSection, Prefs, TeamUser } from "@dhagabook/shared";
import { api } from "../../lib/api";

/** Settings-only API calls (the shared client in lib/api.ts has the basic master/company ones). */
export const sx = {
  usage: (tid: string, kind: MasterKind) => api<Record<string, number>>(`/teams/${tid}/masters/${kind}/usage`, { auth: true }),
  pref: <K extends PrefSection>(tid: string, s: K) => api<Prefs[K]>(`/teams/${tid}/prefs/${s}`, { auth: true }),
  savePref: <K extends PrefSection>(tid: string, s: K, body: Prefs[K]) => api<Prefs[K]>(`/teams/${tid}/prefs/${s}`, { method: "PUT", body, auth: true }),
  modules: (tid: string) => api<Prefs["modules"]>(`/teams/${tid}/modules`, { auth: true }),
  users: (tid: string) => api<TeamUser[]>(`/teams/${tid}/users`, { auth: true }),
  invite: (tid: string, body: { name: string; email: string; phone: string; role: string; godownId: string | null }) => api<{ users: TeamUser[]; link: string; mailed: boolean }>(`/teams/${tid}/users`, { body, auth: true }),
  company: (tid: string) => api<Company>(`/teams/${tid}/company`, { auth: true }),
  masters: (tid: string, kind: MasterKind) => api<MasterItem[]>(`/teams/${tid}/masters/${kind}`, { auth: true }),
  numbering: (tid: string) => api<NumberingSeries[]>(`/teams/${tid}/numbering`, { auth: true }),
};
