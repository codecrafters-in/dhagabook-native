import { cookies } from "next/headers";
import { NextResponse } from "next/server";

import { COOKIE, cookieOpts, sameSite } from "../../../lib/auth-cookie";

export async function POST(req: Request) {
  if (!sameSite(req)) return NextResponse.json({ message: "Not allowed" }, { status: 403 });
  const b = (await req.json().catch(() => ({}))) as { refreshToken?: unknown };
  if (typeof b.refreshToken !== "string" || b.refreshToken.length < 20 || b.refreshToken.length > 600) return NextResponse.json({ message: "Invalid" }, { status: 400 });
  (await cookies()).set(COOKIE, b.refreshToken, cookieOpts);
  return NextResponse.json({ ok: true });
}
export async function DELETE(req: Request) {
  if (!sameSite(req)) return NextResponse.json({ message: "Not allowed" }, { status: 403 });
  (await cookies()).set(COOKIE, "", { ...cookieOpts, maxAge: 0 });
  return NextResponse.json({ ok: true });
}
