import { redirect } from "next/navigation";

/** WhatsApp opens on the inbox: that is where the day's work is. Number and sending limits live under Number and limits. */
export default function WhatsappHome() { redirect("/app/whatsapp/chats"); }
