import { z } from "zod";
/**
 * The number WhatsApp needs: digits only, with the country code. Indian numbers are typed many ways
 * (98765 43210, 098765 43210, +91 98765 43210, 0091...), foreign numbers keep their own code.
 * Returns "" when there is no usable number, so the link opens WhatsApp's own chooser instead of a wrong chat.
 */
export function whatsappNumber(phone: string | null | undefined): string {
  let d = (phone ?? "").replace(/\D/g, "");
  if (d.startsWith("00")) d = d.slice(2);
  if (d.length === 10) return `91${d}`;
  if (d.length === 11 && d.startsWith("0")) return `91${d.slice(1)}`;
  if (d.length >= 11 && d.length <= 15 && !d.startsWith("0")) return d;
  return "";
}

/** A click-to-chat link: opens WhatsApp with the message typed in, ready to press Send. */
export function whatsappLink(phone: string | null | undefined, text: string): string {
  return `https://wa.me/${whatsappNumber(phone)}?text=${encodeURIComponent(text)}`;
}

// ---- Inbox (chats) ----
export const WhatsappFileSchema = z.object({ filename: z.string().trim().min(1).max(120), mime: z.string().trim().min(3).max(100), base64: z.string().min(20).max(4_200_000) });
export const WhatsappChatSendSchema = z.object({ text: z.string().trim().max(1000).default(""), file: WhatsappFileSchema.optional() })
  .refine((b) => b.text.length > 0 || b.file, "Type a message or attach a file");
export const WhatsappOptOutSchema = z.object({ out: z.boolean() });
export interface WhatsappConversation { peer: string; partyId: string | null; partyName: string | null; lastBody: string; lastKind: string; lastDirection: "out" | "in"; lastStatus: string; lastAt: string; unread: number; windowOpen: boolean; optedOut: boolean }
export interface WhatsappChatMessage { id: string; direction: "out" | "in"; kind: string; body: string; status: string; error: string; at: string; filename: string; mime: string; hasMedia: boolean }
/** One chat: who it is, whether free-form replies are still allowed (24 hours after their last message), and the messages oldest first. */
export interface WhatsappThread { peer: string; partyId: string | null; partyName: string | null; windowOpen: boolean; windowEndsAt: string | null; optedOut: boolean; more: boolean; messages: WhatsappChatMessage[]; error?: string }
