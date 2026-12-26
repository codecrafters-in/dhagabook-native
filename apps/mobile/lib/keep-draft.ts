import { useSyncExternalStore } from "react";
import { api } from "./client";
import { clearCart, getCart, isSalesDoc, patchCart, type Cart } from "./cart";
import { buildDocBody } from "./sales-body";

let tick = 0;
const subs = new Set<() => void>();
/** Changes when a bill was kept as a draft, so an open list loads again. */
export const useDraftTick = (): number => useSyncExternalStore((f) => { subs.add(f); return () => { subs.delete(f); }; }, () => tick);

/** What is on the bill, to tell whether anything was changed. The godown is left out: the screen fills it in by itself. */
export const cartSig = (c: Cart): string => { const b = buildDocBody(c, c.party?.id ?? ""); delete b.godownId; return JSON.stringify(b); };

/** What to do with the bill when its screen is left: `drop` it, `hold` it on the phone, or `save` it as a draft. */
export function leaving(c: Cart, opened: string): "drop" | "hold" | "save" {
  if (c.editId || (opened && cartSig(c) === opened)) return "drop";
  if (!c.lines.some((l) => l.qty > 0)) return c.draftId ? "drop" : "hold";
  return !c.party || isSalesDoc(c.kind) ? "hold" : "save"; // the server keeps drafts of invoices and purchase bills only, and they need a party
}

/** Called when the bill screen is left without saving. `opened` is the bill as it was opened from a saved one, or "". */
export async function keepCart(opened: string): Promise<void> {
  const c = getCart(), how = leaving(c, opened);
  if (how === "hold") return;
  clearCart();
  if (how === "drop") return;
  const base = c.kind === "bill" ? "/purchase/drafts" : "/sales/drafts", body = { ...buildDocBody(c, c.party!.id, c.godownId || undefined), kind: c.kind === "bill" ? "bill" : "invoice" };
  try {
    if (c.draftId) await api.put(`${base}/${c.draftId}`, body); else await api.post(base, body);
  } catch { if (!getCart().lines.length) patchCart(c); } // offline or refused: it stays on the phone, ready to continue
  tick++; subs.forEach((f) => f());
}
