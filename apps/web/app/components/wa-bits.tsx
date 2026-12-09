"use client";
import { Chip } from "./ds";

/** The ticks WhatsApp shows: one grey for sent, two grey for delivered, two blue for read. */
export function Ticks({ status, error }: { status: string; error?: string }) {
  if (status === "failed") return <span title={error}><Chip tone="red">Failed</Chip></span>;
  if (status === "received") return <Chip tone="grey">Received</Chip>;
  const two = status === "delivered" || status === "read";
  return <span className={`wa-ticks${status === "read" ? " read" : ""}`} aria-label={status === "read" ? "Read" : status === "delivered" ? "Delivered" : "Sent"}>{two ? "✓✓" : "✓"} <span>{status === "read" ? "Read" : status === "delivered" ? "Delivered" : "Sent"}</span></span>;
}

/** What a message says in the list: its text, or what kind of file it was. */
export function msgText(m: { kind: string; body: string }): string {
  const label: Record<string, string> = { test: "Test message", document: "PDF", image: "Photo", video: "Video", audio: "Voice message", sticker: "Sticker", location: "Location", contact: "Contact", template: "Template", interactive: "Reply" };
  const l = label[m.kind];
  return l ? (m.body && m.kind !== "test" ? `${l}: ${m.body}` : l) : m.body;
}
