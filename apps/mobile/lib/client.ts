import { createApi } from "./api";

/** The one API client. Tokens are kept in memory until expo-secure-store is added (pass its store here). */
export const api = createApi({ baseUrl: process.env.EXPO_PUBLIC_API_URL ?? "http://localhost:4000" });

/** Random key so a retried tap never creates a second invoice or payment. */
export const idemKey = (): string => `m-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 10)}`;
