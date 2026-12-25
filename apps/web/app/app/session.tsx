"use client";
import { createContext, useContext } from "react";
import { can as roleCan, type Action, type Module, type TeamSummary } from "@dhagabook/shared";

export interface Session { email: string; emailVerified: boolean; team: TeamSummary; teams: TeamSummary[]; userId: string; reload: () => Promise<void>; can: (m: Module, a: Action) => boolean; /** The person's own photo as a data URL, if they set one. */ avatar?: string | null }
export const SessionCtx = createContext<Session | null>(null);
export function useSession(): Session { const s = useContext(SessionCtx); if (!s) throw new Error("useSession outside the app shell"); return s; }
export const canDo = roleCan;
