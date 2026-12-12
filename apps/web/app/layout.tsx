import "./globals.css";
import type { Metadata, Viewport } from "next";
import type { ReactNode } from "react";
import { Inter } from "next/font/google";
import { cssVariables } from "@dhagabook/ui";
import { I18nProvider } from "./lib/i18n";

// next/font downloads Inter at build time and serves it from our own domain (no runtime call to Google).
const inter = Inter({ subsets: ["latin"], weight: ["400", "500", "600", "700"], display: "swap" });

export const metadata: Metadata = {
  title: { default: "Dhagabook", template: "%s - Dhagabook" },
  description: "Billing, stock and accounts for textile traders: invoices in metres, GST, agents and e-way bills.",
  applicationName: "Dhagabook",
};
export const viewport: Viewport = { themeColor: "#16302A", width: "device-width", initialScale: 1 };

export default function RootLayout({ children }: { children: ReactNode }) {
  return (
    <html lang="en" className={inter.className}>
      <head>
        <style dangerouslySetInnerHTML={{ __html: cssVariables }} />
      </head>
      <body><I18nProvider>{children}</I18nProvider></body>
    </html>
  );
}
