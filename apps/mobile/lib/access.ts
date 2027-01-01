import { useEffect, useSyncExternalStore } from "react";
import { can, roleTitle, type Action, type Module, type TeamSummary } from "@dhagabook/shared";
import { api } from "./client";

export interface Mods { production: boolean; staff: boolean; crm: boolean; eInvoice: boolean }
export interface Access { ready: boolean; role: string; /** Its name as people see it. */ roleName: string; /** An employee of this company: can punch in and out. */ punches: boolean; ch: boolean; teamName: string; /** Set when the free or paid time is ending or over. */ plan?: TeamSummary["plan"]; mods: Mods; can: (m: Module, a: Action) => boolean }

const make = (x: Pick<TeamSummary, "ch" | "name" | "roleName" | "access" | "punches" | "plan"> & { role: string }, mods: Mods, ready: boolean): Access => ({ ready, role: x.role, roleName: roleTitle(x.role, x.roleName), punches: !!x.punches, ch: x.ch, teamName: x.name, ...(x.plan ? { plan: x.plan } : {}), mods, can: (m, a) => can(x.access ?? x.role, m, a) });
const EMPTY = make({ role: "", ch: false, name: "" }, { production: false, staff: false, crm: false, eInvoice: false }, false);

let cur = EMPTY, of = -1, busy = -1;
const subs = new Set<() => void>();
const put = (a: Access) => { cur = a; subs.forEach((f) => f()); };

/** Read again what this person may do and which optional parts are switched on (after Menu parts change). */
export async function refreshAccess(): Promise<void> {
  const s = api.session();
  if (busy === s) return;
  busy = s;
  try {
    const [me, teams, mods] = await Promise.all([api.me(), api.teams(), api.get<Mods>("/modules").catch(() => EMPTY.mods)]);
    const team = teams.find((x) => x.id === me.teamId);
    if (team && s === api.session()) { of = s; put(make(team, mods, true)); }
  } catch { /* signed out or offline: nothing optional is shown */ } finally { busy = -1; }
}

/** The role and the optional parts of the active company. The same table as the server decides what is shown. */
export function useAccess(): Access {
  const a = useSyncExternalStore((f) => { subs.add(f); return () => { subs.delete(f); }; }, () => cur);
  useEffect(() => { if (of !== api.session()) { if (cur.ready) put(EMPTY); void refreshAccess(); } });
  return of === api.session() ? a : EMPTY;
}
