import type { MetadataRoute } from "next";

/** Lets a shop owner add Dhagabook to the phone home screen. */
export default function manifest(): MetadataRoute.Manifest {
  return {
    name: "Dhagabook", short_name: "Dhagabook", description: "Billing, stock and accounts for textile traders", start_url: "/app", display: "standalone",
    background_color: "#FFFFFF", theme_color: "#16302A",
    icons: [{ src: "/icons/192", sizes: "192x192", type: "image/png" }, { src: "/icons/512", sizes: "512x512", type: "image/png" }],
  };
}
