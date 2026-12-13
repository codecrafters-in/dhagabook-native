import { redirect } from "next/navigation";

/** The message log now lives in Messages (All, Sent, Failed, Customer history). Old links keep working. */
export default async function MessageLogMoved({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const sp = await searchParams;
  const u = new URLSearchParams();
  const q = typeof sp.q === "string" ? sp.q : "";
  if (sp.status === "failed") u.set("tab", "failed");
  else if (sp.status === "sent") u.set("tab", "sent");
  else if (q) u.set("tab", "customer");
  if (q) u.set("q", q);
  const qs = u.toString();
  redirect(`/app/whatsapp/messages${qs ? `?${qs}` : ""}`);
}
