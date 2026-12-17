import { ApiError } from "./api";

/** Plain words for whatever went wrong, so nobody sees "Request failed (500)" or "Network request failed". */
export function friendlyError(e: unknown, fallback = "Something went wrong. Try again."): string {
  if (e instanceof ApiError) {
    if (e.status === 401) return "Your email or password is wrong, or you were signed out.";
    if (e.status === 403) return "You do not have permission to do this.";
    if (e.status === 404) return "That record was not found. It may have been removed.";
    if (e.status === 429) return "Too many tries. Wait a few minutes and try again.";
    if (e.status >= 500) return "The server had a problem. Try again in a minute.";
    return e.message || fallback;
  }
  const m = e instanceof Error ? e.message : "";
  if (/network request failed|failed to fetch|load failed|network error/i.test(m)) return "No internet connection. Check it and try again.";
  return m || fallback;
}

/** Sign-in specific wording: a wrong password is the usual case on a 401. */
export function loginError(e: unknown): string {
  if (e instanceof ApiError && (e.status === 401 || e.status === 400 || e.status === 404)) return e.message && !/^Request failed/.test(e.message) ? e.message : "Email or password is wrong. Check and try again, or use Forgot password.";
  return friendlyError(e);
}

/** A wrong or old sign-in code. */
export function otpError(e: unknown): string {
  if (e instanceof ApiError && (e.status === 400 || e.status === 401)) return "That code is wrong or has expired. Ask for a new one.";
  return friendlyError(e);
}
