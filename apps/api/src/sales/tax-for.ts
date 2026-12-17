import { stateOfGstin } from "@dhagabook/shared";

export interface TaxForInput {
  /** The seller's GSTIN (state comes from its first two digits). Empty when the company has none yet. */
  companyGstin: string;
  partyState: string | null;
  partyGstin: string;
  /** A place of supply the document already carries (typed on the form, or stored on the document). It always wins over the party master. */
  stored?: string | null;
  /** The invoice or bill a credit/debit note is issued against. The note reverses exactly what the parent charged, so its place comes first. */
  parentPlace?: string | null;
  /** The parent charged IGST (used for old parents that have no stored place). */
  parentInter?: boolean;
}
export interface TaxPlace { place: string | null; intra: boolean; warning: string | null }

/**
 * The ONE rule for the tax head of every sales and purchase document (quotation, order, invoice, bill, credit/debit note, POS bill).
 * Place of supply: the parent's, else the one stored on the document, else the customer's state, else the state in their GSTIN.
 * Same state as the seller (or unknown) is intra-state (CGST + SGST); a different state is inter-state (IGST).
 */
export function taxFor(i: TaxForInput): TaxPlace {
  const mine = i.companyGstin ? stateOfGstin(i.companyGstin) : null;
  const place = i.parentPlace || i.stored || i.partyState || (i.partyGstin ? stateOfGstin(i.partyGstin) : null) || null;
  // An old parent with no stored place still fixes the head: the note repeats whatever the parent charged.
  const intra = i.parentInter !== undefined && !i.parentPlace ? !i.parentInter : place ? !mine || place === mine : true;
  const theirs = i.partyGstin ? stateOfGstin(i.partyGstin) : null;
  const warning = intra && mine && theirs && theirs !== mine
    ? "This customer's GSTIN belongs to another state but the bill is taxed CGST + SGST. Check the place of supply."
    : !intra && mine && theirs && theirs === mine && place !== mine ? "This customer's GSTIN is in your state but the bill is taxed IGST. Check the place of supply." : null;
  return { place, intra, warning };
}

/** For a finished document: does the tax head charged (what the money says) fit the customer's GSTIN state? Null when it does. */
export function taxWarning(companyGstin: string, partyGstin: string, cgstSgst: number, igst: number): string | null {
  const mine = companyGstin ? stateOfGstin(companyGstin) : null, theirs = partyGstin ? stateOfGstin(partyGstin) : null;
  if (!mine || !theirs) return null;
  if (theirs !== mine && cgstSgst > 0 && igst === 0) return "This customer's GSTIN is in another state, but the bill charges CGST + SGST. It should normally be IGST. Check the place of supply.";
  if (theirs === mine && igst > 0) return "This customer's GSTIN is in your state, but the bill charges IGST. It should normally be CGST + SGST. Check the place of supply.";
  return null;
}
