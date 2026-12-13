import { NextResponse, type NextRequest } from "next/server";

const api = process.env.NEXT_PUBLIC_API_URL ?? "http://localhost:4000";
const isDev = process.env.NODE_ENV === "development";

/**
 * The page's Content-Security-Policy for one request. Scripts run only when they carry this request's nonce; Next.js adds the
 * nonce to its own scripts. Styles keep 'unsafe-inline' because React sets style attributes at run time.
 * Scripts and styles come from this site only. Data goes to this site and the API only.
 */
export function buildCsp(nonce: string): string {
  return [
    "default-src 'self'",
    `script-src 'self' 'nonce-${nonce}' 'strict-dynamic'${isDev ? " 'unsafe-eval'" : ""}`,
    "style-src 'self' 'unsafe-inline'",
    `img-src 'self' data: blob: ${api}`,
    `connect-src 'self' ${api}`,
    "font-src 'self'",
    "object-src 'none'",
    "base-uri 'self'",
    "form-action 'self'",
    "frame-ancestors 'none'",
  ].join("; ");
}

/** A fresh nonce for every page view. The root layout reads the request, so every page renders per request and gets one. */
export function proxy(request: NextRequest) {
  const nonce = Buffer.from(crypto.randomUUID()).toString("base64");
  const csp = buildCsp(nonce);
  const requestHeaders = new Headers(request.headers);
  requestHeaders.set("x-nonce", nonce);
  requestHeaders.set("Content-Security-Policy", csp);
  const response = NextResponse.next({ request: { headers: requestHeaders } });
  response.headers.set("Content-Security-Policy", csp);
  return response;
}

export const config = {
  matcher: [
    {
      // API routes, static files and image optimisation do not need a page policy; prefetches get it on the real visit.
      source: "/((?!api|_next/static|_next/image|favicon.ico).*)",
      missing: [
        { type: "header", key: "next-router-prefetch" },
        { type: "header", key: "purpose", value: "prefetch" },
      ],
    },
  ],
};
