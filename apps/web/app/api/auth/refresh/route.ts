import { cookies } from "next/headers";
import { NextResponse } from "next/server";
import { COOKIE, cookieOpts, sameSite } from "../../../lib/auth-cookie";

const API = process.env.NEXT_PUBLIC_API_URL ?? "http://localhost:4000";

/** Swaps the cookie's refresh token for a new pair at the API; the new refresh token goes back into the cookie and only the short-lived access token is returned to the page. */
export async function POST(req: Request) {
  if (!sameSite(req)) return NextResponse.json({ message: "Not allowed" }, { status: 403 });
  const jar = await cookies(), rt = jar.get(COOKIE)?.value;
  if (!rt) return NextResponse.json({ message: "Please sign in" }, { status: 401 });
  let r: Response;
  try { r = await fetch(`${API}/auth/refresh`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ refreshToken: rt }), cache: "no-store" }); }
  catch { return NextResponse.json({ message: "Could not reach the server" }, { status: 502 }); }
  if (r.status === 401) { jar.set(COOKIE, "", { ...cookieOpts, maxAge: 0 }); return NextResponse.json({ message: "Please sign in" }, { status: 401 }); }
  if (!r.ok) return NextResponse.json({ message: "Could not refresh" }, { status: 502 });
  const n = (await r.json()) as { accessToken: string; refreshToken: string; expiresIn: number };
  jar.set(COOKIE, n.refreshToken, cookieOpts);
  return NextResponse.json({ accessToken: n.accessToken, expiresIn: n.expiresIn });
}
