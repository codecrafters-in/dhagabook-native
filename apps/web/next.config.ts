import type { NextConfig } from "next";

const api = process.env.NEXT_PUBLIC_API_URL ?? "http://localhost:4000";
// Scripts and styles come from this site only (Next inlines a little of both). Data goes to this site and the API only.
const csp = [
  "default-src 'self'", "script-src 'self' 'unsafe-inline'", "style-src 'self' 'unsafe-inline'", `img-src 'self' data: blob: ${api}`,
  `connect-src 'self' ${api}`, "font-src 'self'", "object-src 'none'", "base-uri 'self'", "form-action 'self'", "frame-ancestors 'none'",
].join("; ");

const config: NextConfig = {
  transpilePackages: ["@dhagabook/shared", "@dhagabook/ui"],
  images: { formats: ["image/avif", "image/webp"] },
  compress: true,
  poweredByHeader: false,
  async redirects() {
    return [
      // The test mailbox reads a dev-only API route; it has no place on a live site.
      ...(process.env.NODE_ENV === "production" && !process.env.NEXT_PUBLIC_DEV_MAILBOX ? [{ source: "/mailbox", destination: "/login", permanent: false }] : []),
      { source: "/app/online-store", destination: "/app", permanent: false },
      { source: "/app/e-invoice/generate", destination: "/app/e-invoice", permanent: false },
    ];
  },
  async headers() {
    return [{ source: "/:path*", headers: [
      { key: "Content-Security-Policy", value: csp }, { key: "X-Content-Type-Options", value: "nosniff" }, { key: "X-Frame-Options", value: "DENY" },
      { key: "Referrer-Policy", value: "strict-origin-when-cross-origin" }, { key: "Strict-Transport-Security", value: "max-age=31536000; includeSubDomains" },
      { key: "Permissions-Policy", value: "camera=(self), microphone=(), geolocation=()" },
    ] }];
  },
};
export default config;
