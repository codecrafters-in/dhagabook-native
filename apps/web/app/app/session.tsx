"use client";
import { createContext, useContext } from "react";
import type { TeamSummary } from "@dhagabook/shared";

export interface Session { email: string; emailVerified: boolean; team: TeamSummary; teams: TeamSummary[]; userId: string; reload: () => Promise<void> }
export const SessionCtx = createContext<Session | null>(null);
export function useSession(): Session { const s = useContext(SessionCtx); if (!s) throw new Error("useSession outside the app shell"); return s; }
