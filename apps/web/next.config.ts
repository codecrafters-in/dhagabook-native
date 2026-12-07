import type { NextConfig } from "next";

const config: NextConfig = {
  transpilePackages: ["@dhagabook/shared", "@dhagabook/ui"],
  images: { formats: ["image/avif", "image/webp"] },
  compress: true,
  poweredByHeader: false,
};
export default config;
