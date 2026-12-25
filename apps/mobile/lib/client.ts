import { createApi } from "./api";
import { persistentStore } from "./store";

/** The one API client. The login is kept in SecureStore (localStorage on web) so the app opens signed in. */
export const api = createApi({ baseUrl: process.env.EXPO_PUBLIC_API_URL ?? "http://localhost:4000", store: persistentStore() });

/** Random key so a retried tap never creates a second invoice or payment. */
export const idemKey = (): string => `m-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 10)}`;
