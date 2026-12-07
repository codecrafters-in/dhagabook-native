import { jwtVerify, SignJWT } from "jose";

export interface AccessClaims { sub: string; sid: string; tid: string | null }

const key = (secret: string) => new TextEncoder().encode(secret);

export function signAccess(secret: string, claims: AccessClaims, ttlSeconds: number): Promise<string> {
  return new SignJWT({ sid: claims.sid, tid: claims.tid ?? undefined })
    .setProtectedHeader({ alg: "HS256" })
    .setSubject(claims.sub)
    .setIssuer("dhagabook")
    .setIssuedAt()
    .setExpirationTime(`${ttlSeconds}s`)
    .sign(key(secret));
}

export async function verifyAccess(secret: string, token: string): Promise<AccessClaims | null> {
  try {
    const { payload } = await jwtVerify(token, key(secret), { issuer: "dhagabook", algorithms: ["HS256"] });
    if (typeof payload.sub !== "string" || typeof payload.sid !== "string") return null;
    return { sub: payload.sub, sid: payload.sid, tid: typeof payload.tid === "string" ? payload.tid : null };
  } catch {
    return null;
  }
}
