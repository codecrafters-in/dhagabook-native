import type { NextConfig } from "next";

// The page Content-Security-Policy (with a per-request script nonce) is set in proxy.ts. API responses are JSON: no page policy needed, so they get a locked-down one.
const apiCsp = "default-src 'none'; frame-ancestors 'none'";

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
    const security = [
      { key: "X-Content-Type-Options", value: "nosniff" }, { key: "X-Frame-Options", value: "DENY" },
      { key: "Referrer-Policy", value: "strict-origin-when-cross-origin" }, { key: "Strict-Transport-Security", value: "max-age=31536000; includeSubDomains" },
      { key: "Permissions-Policy", value: "camera=(self), microphone=(), geolocation=(self)" },
    ];
    return [
      { source: "/:path*", headers: security },
      { source: "/api/:path*", headers: [...security, { key: "Content-Security-Policy", value: apiCsp }] },
    ];
  },
};
export default config;
