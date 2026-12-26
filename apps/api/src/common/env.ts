import { hkdfSync } from "node:crypto";

/** Production = NODE_ENV=production or running on Vercel. */
const isProd = (env: NodeJS.ProcessEnv = process.env) => env.NODE_ENV === "production" || !!env.VERCEL;
/** Trust X-Forwarded-For only behind a known proxy: on when TRUST_PROXY=true, and by default on Vercel (its edge sets the header). Everywhere else clients cannot spoof their IP. */
export const trustProxy = (env: NodeJS.ProcessEnv = process.env) => (env.TRUST_PROXY ? env.TRUST_PROXY === "true" : !!env.VERCEL);
/** The unauthenticated /dev/mailbox hands out OTP codes, so it can never be on in production whatever the flag says. */
export const devMailboxOn = (env: NodeJS.ProcessEnv = process.env) => env.DEV_MAILBOX === "true" && !isProd(env);
/** One purpose-bound key per use (JWT, image links, WhatsApp token encryption) derived from the single server secret, so a leak or misuse of one does not touch the others. */
export const subKey = (secret: string, purpose: string): Buffer => Buffer.from(hkdfSync("sha256", secret, "dhagabook", `dhagabook:${purpose}`, 32));
/** The cash book (second book) is locked for everyone unless CASH_BOOK=on: no one can see, open or use it, and its rows stay hidden in the database. */
export const cashBookOn = (env: NodeJS.ProcessEnv = process.env) => env.CASH_BOOK === "on";
