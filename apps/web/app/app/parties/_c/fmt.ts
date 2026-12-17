/** Rupees the way the design prints them: ₹1,26,500 (paise only when there are some). */
export const rupee = (n: number) => `${n < 0 ? "-" : ""}₹${Math.abs(n).toLocaleString("en-IN", { minimumFractionDigits: Number.isInteger(n) ? 0 : 2, maximumFractionDigits: 2 })}`;
/** 07 Dec */
export const shortDate = (iso: string | null) => (iso ? new Date(iso + "T00:00:00Z").toLocaleDateString("en-GB", { day: "2-digit", month: "short", timeZone: "UTC" }) : "–");
/** 07 Dec 2026 */
export const longDate = (iso: string) => new Date(iso + "T00:00:00Z").toLocaleDateString("en-GB", { day: "2-digit", month: "short", year: "numeric", timeZone: "UTC" });
/** The full GSTIN: owners need to check it against the portal and copy it. */
export const maskGstin = (g: string) => g || "–";
