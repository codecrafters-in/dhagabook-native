/** Indian digit grouping, e.g. 1234567 -> "12,34,567". */
export function inr(n: number): string {
  return new Intl.NumberFormat("en-IN", { maximumFractionDigits: 2 }).format(n);
}
/** Rupees with the sign in front: -625 -> "-₹625". Paise show as two digits (₹137.50) or not at all. */
export const rupees = (n: number): string => {
  const v = Math.round(Math.abs(n) * 100) / 100;
  return `${n < 0 && v > 0 ? "-" : ""}₹${new Intl.NumberFormat("en-IN", { minimumFractionDigits: Number.isInteger(v) ? 0 : 2, maximumFractionDigits: 2 }).format(v)}`;
};
export const meters = (n: number): string => `${inr(n)} m`;
const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
/** "2026-12-07" -> "07 Dec"; with year "07 Dec 2026". Anything unparsable is returned as is. */
export function shortDate(iso: string, withYear = false): string {
  const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(iso);
  const mon = m ? MONTHS[Number(m[2]) - 1] : undefined;
  return m && mon ? `${m[3]} ${mon}${withYear ? ` ${m[1]}` : ""}` : iso;
}
export const todayIso = (d = new Date()): string => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
export const initials = (name: string): string => name.split(/\s+/).filter(Boolean).slice(0, 2).map((w) => w[0]?.toUpperCase() ?? "").join("");
/** "2026-12-07" -> "2026-12". */
export const monthOf = (iso: string): string => iso.slice(0, 7);
export const LONG = ["January", "February", "March", "April", "May", "June", "July", "August", "September", "October", "November", "December"];
/** A time as people say it: "Today, 3:05 pm", "Yesterday, 11:20 am" or "07 Dec, 9:00 am". */
export function whenText(iso: string | null, now = new Date()): string {
  if (!iso) return "-";
  const d = new Date(iso), days = Math.round((new Date(now).setHours(0, 0, 0, 0) - new Date(iso).setHours(0, 0, 0, 0)) / 86_400_000), h = d.getHours();
  return `${days === 0 ? "Today" : days === 1 ? "Yesterday" : shortDate(todayIso(d))}, ${h % 12 || 12}:${String(d.getMinutes()).padStart(2, "0")} ${h < 12 ? "am" : "pm"}`;
}
