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
