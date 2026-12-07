/** GST state codes (first two digits of a GSTIN). */
export const GST_STATES: Record<string, string> = {
  "01": "Jammu and Kashmir", "02": "Himachal Pradesh", "03": "Punjab", "04": "Chandigarh", "05": "Uttarakhand", "06": "Haryana", "07": "Delhi", "08": "Rajasthan",
  "09": "Uttar Pradesh", "10": "Bihar", "11": "Sikkim", "12": "Arunachal Pradesh", "13": "Nagaland", "14": "Manipur", "15": "Mizoram", "16": "Tripura", "17": "Meghalaya",
  "18": "Assam", "19": "West Bengal", "20": "Jharkhand", "21": "Odisha", "22": "Chhattisgarh", "23": "Madhya Pradesh", "24": "Gujarat", "26": "Dadra and Nagar Haveli and Daman and Diu",
  "27": "Maharashtra", "28": "Andhra Pradesh (old)", "29": "Karnataka", "30": "Goa", "31": "Lakshadweep", "32": "Kerala", "33": "Tamil Nadu", "34": "Puducherry",
  "35": "Andaman and Nicobar Islands", "36": "Telangana", "37": "Andhra Pradesh", "38": "Ladakh", "97": "Other Territory", "99": "Centre Jurisdiction",
};

const CHARS = "0123456789ABCDEFGHIJKLMNOPQRSTUVWXYZ";
/** The check character of a GSTIN (mod-36 weighted sum over the first 14 characters). */
export function gstinCheckChar(first14: string): string {
  let sum = 0;
  for (let i = 0; i < 14; i++) {
    const v = CHARS.indexOf(first14[i]!) * (i % 2 === 0 ? 1 : 2);
    sum += Math.floor(v / 36) + (v % 36);
  }
  return CHARS[(36 - (sum % 36)) % 36]!;
}

export type GstinProblem = "format" | "state" | "checksum";
/** null when valid. Format first, then a known state code, then the check character. */
export function gstinProblem(raw: string): GstinProblem | null {
  const g = raw.trim().toUpperCase();
  if (!/^\d{2}[A-Z]{5}\d{4}[A-Z][1-9A-Z]Z[0-9A-Z]$/.test(g)) return "format";
  if (!(g.slice(0, 2) in GST_STATES)) return "state";
  if (gstinCheckChar(g.slice(0, 14)) !== g[14]) return "checksum";
  return null;
}
export const GSTIN_MESSAGES: Record<GstinProblem, string> = {
  format: "GSTIN must be 15 characters like 24ABCDE1234F1Z5",
  state: "The first two digits are not a valid GST state code",
  checksum: "The GSTIN check character is wrong; please re-check the number",
};
export const stateOfGstin = (g: string): string | null => (gstinProblem(g) ? null : g.slice(0, 2));
