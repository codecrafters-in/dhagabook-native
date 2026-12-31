import { EWAY_DOC_LABEL, vehicleNoProblem, type EWAY_MODES, type EWayIssue } from "@dhagabook/shared";

/** Which step of the form a problem belongs to. */
type Step = "goods" | "places" | "transport";
export interface Todo { step: Step; text: string; /** A 6-digit pincode is all that is missing, so it is typed right there. */ pin: boolean; /** Where it is put right. */ fix: { party?: string; company?: boolean; product?: string; products?: boolean } }

/** The checks come in the words of the tax portal; here they are said the way a shopkeeper would. */
export function todoOf(issue: EWayIssue): Todo {
  const { t, href = "" } = issue, party = /^\/app\/parties\/([0-9a-f-]{36})/.exec(href)?.[1], product = /^\/app\/products\/([0-9a-f-]{36})/.exec(href)?.[1];
  const fix = { party, company: href.startsWith("/app/settings/company"), product, products: !product && href.startsWith("/app/products") };
  const make = (step: Step, text: string, pin = false): Todo => ({ step, text, pin, fix });
  const place = /^(Bill from|Bill to|Ship from|Ship to) (.*): (state|pincode) is required/.exec(t);
  if (place) {
    const who = place[1] === "Bill from" ? "Your company" : place[1] === "Bill to" ? place[2]! : place[1] === "Ship from" ? "Pick-up place" : "Delivery place";
    return place[3] === "state" ? make("places", `${who}: choose the state.`) : make("places", `${who}: the 6-digit pincode is missing.`, !!party || fix.company);
  }
  const hsn = /^HSN code is not set in item (.*)\.$/.exec(t), badHsn = /^Invalid HSN code \((.*)\) in item (.*): /.exec(t), noGst = /^Transporter (.*) does not have a valid GST number\.$/.exec(t);
  if (hsn) return make("goods", `${hsn[1]}: the HSN code is missing.`);
  if (badHsn) return make("goods", `${badHsn[2]}: HSN code ${badHsn[1]} is wrong. It has 4, 6 or 8 digits.`);
  if (noGst) return make("transport", `${noGst[1]} has no GST number. Write the vehicle number, or add the GST number.`);
  if (/dispatch and delivery pincodes are the same/.test(t)) return make("transport", "Both places have the same pincode, so write the distance in km.");
  if (/vehicle|transport/i.test(t)) return make("transport", t);
  return make(/GSTIN/.test(t) ? "places" : "goods", t);
}

export interface Trip { mode: (typeof EWAY_MODES)[number]; vehicleNo: string; transporterId: string; distance: string; docNo: string; docDate: string }

/** What is still wrong with the transport part, or null. Said before saving, so nobody has to find it out from a list. */
export function tripProblem(f: Trip): string | null {
  const drives = f.mode === "road" || f.mode === "ship";
  if (drives && f.vehicleNo.trim()) { const bad = vehicleNoProblem(f.vehicleNo); if (bad) return bad; }
  if ((Number(f.distance) || 0) > 4000) return "Distance is at most 4000 km.";
  if (f.mode === "road") return f.vehicleNo.trim() || f.transporterId || f.docNo.trim() ? null : "Write the vehicle number, or choose a transporter.";
  const doc = EWAY_DOC_LABEL[f.mode];
  return !f.docNo.trim() ? `Write the ${doc}.` : !f.docDate ? `Choose the ${doc} date.` : null;
}
