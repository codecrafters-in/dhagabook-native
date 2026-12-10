import { createCipheriv, createHash, createHmac, randomBytes } from "node:crypto";
import { SignJWT } from "jose";
import { describe, expect, it } from "vitest";
import { signAccess, verifyAccess } from "./auth/tokens";
import { signImage, verifyImage } from "./catalog/images";
import { devMailboxOn, subKey, trustProxy } from "./common/env";
import { open, seal } from "./whatsapp/secret";

const S = "test-secret-test-secret-test-secret-123";

describe("proxy trust and dev mailbox flags", () => {
  it("trusts the proxy header on Vercel by default, only when asked elsewhere, and never when switched off", () => {
    expect(trustProxy({})).toBe(false);
    expect(trustProxy({ VERCEL: "1" })).toBe(true);
    expect(trustProxy({ TRUST_PROXY: "true" })).toBe(true);
    expect(trustProxy({ VERCEL: "1", TRUST_PROXY: "false" })).toBe(false);
  });
  it("the dev mailbox can never be on in production", () => {
    expect(devMailboxOn({ DEV_MAILBOX: "true" })).toBe(true);
    expect(devMailboxOn({ DEV_MAILBOX: "true", NODE_ENV: "production" })).toBe(false);
    expect(devMailboxOn({ DEV_MAILBOX: "true", VERCEL: "1" })).toBe(false);
    expect(devMailboxOn({})).toBe(false);
  });
});

describe("one secret, separate keys", () => {
  it("derives a different key for each purpose", () => {
    const a = subKey(S, "jwt"), b = subKey(S, "image"), c = subKey(S, "whatsapp-token");
    expect(new Set([a, b, c].map((k) => k.toString("hex"))).size).toBe(3);
  });
  it("JWTs: new tokens use the sub-key; tokens signed with the raw secret still verify; other secrets do not", async () => {
    const claims = { sub: "u1", sid: "s1", tid: null };
    expect(await verifyAccess(S, await signAccess(S, claims, 60))).toEqual(claims);
    const legacy = await new SignJWT({ sid: "s1" }).setProtectedHeader({ alg: "HS256" }).setSubject("u1").setIssuer("dhagabook").setExpirationTime("60s").sign(new TextEncoder().encode(S));
    expect(await verifyAccess(S, legacy)).toEqual(claims);
    expect(await verifyAccess(S + "x", await signAccess(S, claims, 60))).toBeNull();
  });
  it("image links: new signature differs from the raw-secret one, and both verify", () => {
    const old = createHmac("sha256", S).update("img:abc").digest("hex").slice(0, 32);
    expect(signImage(S, "abc")).not.toBe(old);
    expect(verifyImage(S, "abc", signImage(S, "abc"))).toBe(true);
    expect(verifyImage(S, "abc", old)).toBe(true);
    expect(verifyImage(S, "abd", old)).toBe(false);
  });
  it("WhatsApp tokens: sealed with the sub-key, and tokens sealed with the old key still open", () => {
    expect(open(seal("EAAtoken", S), S)).toBe("EAAtoken");
    const k = createHash("sha256").update(`dhagabook:whatsapp-token:${S}`).digest(), iv = randomBytes(12), c = createCipheriv("aes-256-gcm", k, iv);
    const enc = Buffer.concat([c.update("EAAold", "utf8"), c.final()]);
    const oldSealed = [iv, c.getAuthTag(), enc].map((b) => b.toString("base64")).join(".");
    expect(open(oldSealed, S)).toBe("EAAold");
    expect(() => open(seal("x", S), S + "y")).toThrow();
  });
});
