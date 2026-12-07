import type { ReactNode } from "react";
import { Inter } from "next/font/google";
import { cssVariables } from "@dhagabook/ui";

// next/font downloads Inter at build time and serves it from our own domain (no runtime call to Google).
const inter = Inter({ subsets: ["latin"], weight: ["400", "500", "600", "700"], display: "swap" });

export const metadata = { title: "Dhagabook" };

export default function RootLayout({ children }: { children: ReactNode }) {
  return (
    <html lang="en" className={inter.className}>
      <head>
        <style dangerouslySetInnerHTML={{ __html: cssVariables }} />
      </head>
      <body style={{ margin: 0, background: "var(--color-bg)", color: "var(--color-text)" }}>{children}</body>
    </html>
  );
}
