import { subKey } from "../common/env";
import { createCipheriv, createDecipheriv, createHash, randomBytes } from "node:crypto";

/** AES-256-GCM with a key derived from the server's JWT secret, so a database leak alone does not reveal customers' WhatsApp tokens. */
const key = (secret: string) => subKey(secret, "whatsapp-token");
/** Tokens sealed before the key split used this derivation; they still open. */
const legacyKey = (secret: string) => createHash("sha256").update(`dhagabook:whatsapp-token:${secret}`).digest();

export function seal(plain: string, secret: string): string {
  const iv = randomBytes(12), c = createCipheriv("aes-256-gcm", key(secret), iv);
  const enc = Buffer.concat([c.update(plain, "utf8"), c.final()]);
  return [iv, c.getAuthTag(), enc].map((b) => b.toString("base64")).join(".");
}

/** `also` are older secrets to try after `secret` (the JWT secret, for tokens sealed before WHATSAPP_TOKEN_SECRET was set). */
export function open(sealed: string, secret: string, ...also: string[]): string {
  const [iv, tag, enc] = sealed.split(".").map((x) => Buffer.from(x, "base64"));
  const run = (k: Buffer) => { const d = createDecipheriv("aes-256-gcm", k, iv!); d.setAuthTag(tag!); return Buffer.concat([d.update(enc!), d.final()]).toString("utf8"); };
  let last: unknown;
  for (const s of [secret, ...also]) for (const k of [key(s), legacyKey(s)]) { try { return run(k); } catch (e) { last = e; } }
  throw last;
}
