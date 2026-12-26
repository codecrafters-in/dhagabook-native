"use client";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useMemo, useRef, useState } from "react";
import { GST_STATES, SUPPLY_TYPES, bundledQty, bundlePart, computeTotals, fitBundles, r2, roundQty, type DocBundle, splitAmount, stateOfGstin, type BundleInfo, type PartyContext, type PartyListItem, type PurchaseOrderItem, type SalesDoc, type SalesItem } from "@dhagabook/shared";
import { ApiError, api, catalog, parties, payments, sales, settings, stock } from "../lib/api";
import type { ShipTo } from "@dhagabook/shared";
import { DeliverTo, shipToMissing } from "./deliver-to";
import { Area, Btn, Card, Chip, Ico, Input, PageHead, Sel, Tbl, SkelBlock } from "./ds";
import { PartyPicker } from "./party-picker";
import { StockPill } from "./stock-quick";
import { QtyInput } from "./qty-input";
import { unitOf } from "../lib/catalog";
import { DRAFT_KEPT, useLeaveGuard } from "../lib/leave-guard";
import { useReturn } from "../lib/use-return";
import { PayLines, newPayLine, payTotal, type PayLine } from "./pay-lines";
import { ItemBrowser, ItemSearch, Thumb, itemSub } from "./variant-picker";
import { addDays, fmtDay, rs, rs2, useParties, ymd } from "./sales-bits";
import { useSession } from "../app/session";
import { useEwayLimit } from "./eway-limit";

type FormKind = "invoice" | "bill" | "quotation" | "order";
interface Line { cessPct?: number; slabLimit?: number | null; slabPct?: number | null; committed?: number; unit?: string; variantId: string; name: string; designNo: string; colour: string; size: string; hex: string | null; sku: string; qty: number; rate: number; disc: number; taxPct: number; stock: number | null; service?: boolean; thumbUrl?: string | null; priceSource?: string }
const fromItem = (i: SalesItem): Line => ({ slabLimit: i.slabLimit, slabPct: i.slabPct, unit: i.unit, variantId: i.variantId, name: i.name, designNo: i.designNo, colour: i.colour, size: i.size, hex: i.hex, sku: i.sku, qty: 1, rate: i.rate, disc: 0, taxPct: i.taxPct, stock: i.service ? null : i.stock, committed: i.committed, service: i.service, thumbUrl: i.thumbUrl, priceSource: i.priceSource });
const fromDoc = (l: SalesDoc["lines"][number]): Line => ({ unit: l.unit, variantId: l.variantId, name: l.name, designNo: l.designNo, colour: l.colour, size: l.size, hex: l.hex, sku: l.sku, qty: l.qty, rate: l.rate, disc: l.discPct, taxPct: l.taxPct, stock: null });
const TITLE: Record<FormKind, string> = { invoice: "New sales invoice", bill: "New vendor bill", quotation: "New quotation", order: "New order" };
const LIST: Record<FormKind, [string, string]> = { invoice: ["Invoices", "/app/invoices"], bill: ["Vendor bills", "/app/vendor-bills"], quotation: ["Quotations", "/app/quotations"], order: ["Sales orders", "/app/sales-orders"] };

function Modal({ title, onClose, children, foot }: { title: string; onClose: () => void; children: React.ReactNode; foot?: React.ReactNode }) {
  return (
    <div className="mdl-bg" role="presentation" onMouseDown={(e) => { if (e.target === e.currentTarget) onClose(); }}>
      <div className="mdl" role="dialog" aria-modal="true" aria-label={title}>
        <div className="mdl-h"><h2>{title}</h2><button type="button" className="iconbtn" aria-label="Close" onClick={onClose}><Ico n="close" /></button></div>
        <div className="mdl-b">{children}</div>{foot && <div className="mdl-f">{foot}</div>}
      </div>
    </div>
  );
}

/** One form for invoice, vendor bill, quotation and order. Lines change instantly on screen; the server is asked once, on Save or Confirm. */
type SalesFormProps = { kind: FormKind; draftId?: string | null; fromId?: string | null; editId?: string | null };
/** A fresh visit starts a blank form: unsaved lines are not kept when you leave and come back. Back/forward still restores it. */
export function SalesForm(props: SalesFormProps) {
  const { bfcacheId } = useRouter();
  return <SalesFormBody key={bfcacheId} {...props} />;
}

function SalesFormBody({ kind, draftId, fromId, editId }: SalesFormProps) {
  const ewayLimit = useEwayLimit();
  const s = useSession();
  const r = useRouter(), goBack = useReturn();
  const isBill = kind === "bill", stockMove = kind === "invoice" || isBill, chKind = kind === "invoice" || kind === "quotation" || kind === "order";
  const dk = isBill ? "bill" : "invoice";
  const today = ymd(new Date());
  const [party, setParty] = useState<Pick<PartyListItem, "id" | "name"> | null>(null);
  const [ctx, setCtx] = useState<PartyContext | null>(null);
  const [archivedAgent, setArchivedAgent] = useState<string | null>(null);
  const [lines, setLines] = useState<Line[]>([]);
  // Bundles show as one row each; their goods stay in `lines` by size, for stock and GST. A bundle whose goods were lowered elsewhere follows by itself.
  const [rawPacks, setPacks] = useState<DocBundle[]>([]);
  const packs = useMemo(() => fitBundles(rawPacks, lines), [rawPacks, lines]), packed = useMemo(() => bundledQty(packs), [packs]);
  // Left without saving: an invoice or bill with a customer and items is kept as a draft. Anything else cannot be a draft, so links ask first.
  // A saved bill being corrected is never a draft.
  const fixing = !!editId && stockMove;
  const [saved, setSaved] = useState<SalesDoc | null>(null), [openSig, setOpenSig] = useState<string>();
  const keeps = stockMove && !editId && s.can(isBill ? "purchase" : "sales", "create") && !!party && lines.length > 0;
  const kept = useRef<string | undefined>(draftId ?? undefined), keeping = useRef<Promise<unknown> | null>(null), done = useRef(false), touched = useRef(false);
  const leave = useRef<() => void>(() => undefined);
  const [date, setDate] = useState(today);
  const [more, setMore] = useState(false);
  const [agentId, setAgentId] = useState(""), [agentPct, setAgentPct] = useState<number | null>(null);
  const [terms, setTerms] = useState("0"), [dueDate, setDueDate] = useState(today), [validTill, setValidTill] = useState(addDays(today, 7));
  const [place, setPlace] = useState("");
  const [note, setNote] = useState(""), [transporterId, setTransporter] = useState(""), [lrNo, setLr] = useState("");
  const [godownId, setGodown] = useState(""), [ship, setShip] = useState<ShipTo | null>(null);
  const [vendorBillNo, setVbn] = useState(""), [poId, setPoId] = useState("");
  const [chPercent, setCh] = useState(0), [chBook, setChBook] = useState(false);
  const [error, setError] = useState<string>(), [busy, setBusy] = useState(false);
  const [confirm, setConfirm] = useState(false);
  const tp = (l: Line) => (l.slabLimit != null && l.slabPct != null && l.rate * (1 - eff(l.disc) / 100) > l.slabLimit ? l.slabPct : l.taxPct); // the server applies the same price slab
  const [charges, setCharges] = useState<{ label: string; sac: string; amount: number; taxPct: number }[]>([]), [tcsPct, setTcsPct] = useState(0);
  const [billDisc, setBillDisc] = useState(0), [supplyType, setSupplyType] = useState("regular"), [rcm, setRcm] = useState(false);
  const eff = (d: number) => (billDisc > 0 ? Math.round((100 - (100 - d) * (100 - billDisc) / 100) * 100) / 100 : d); // a bill discount is spread over every line, so tax, HSN and the returns stay consistent
  const [recv, setRecv] = useState<PayLine[]>(() => [newPayLine()]);
  const [overOk, setOverOk] = useState(false);
  const [browse, setBrowse] = useState(false), [bundles, setBundles] = useState(false);
  const key = useRef(crypto.randomUUID());
  const searchRef = useRef<HTMLInputElement>(null);
  const ownPct = useRef<{ id: string; pct: number } | null>(null); // the commission typed on a saved draft
  const [focusQty, setFocusQty] = useState<string | null>(null);
  useEffect(() => { if (!focusQty) return; const el = document.querySelector<HTMLInputElement>(`[data-q="${focusQty}"]`); el?.focus(); el?.select(); setFocusQty(null); }, [focusQty, lines]);
  const [godowns, setGodowns] = useState<{ id: string; name: string }[]>([]);
  const [termList, setTermList] = useState<{ id: string; name: string; days: number }[]>([]);
  const [seriesNo, setSeriesNo] = useState(""); const [ownNo, setOwnNo] = useState("");
  const [companyState, setCompanyState] = useState<string | null>(null);
  const agents = useParties("agent"), transporters = useParties("transporter");
  const [pos, setPos] = useState<PurchaseOrderItem[]>([]);

  useEffect(() => {
    void settings.masters(s.team.id, "godowns").then((g) => { setGodowns(g); setGodown((c) => c || g[0]?.id || ""); }, () => undefined);
    void settings.masters(s.team.id, "terms").then((t) => setTermList(t.map((x) => ({ id: x.id, name: x.name, days: Number(x.days ?? 0) }))), () => undefined);
    void settings.company(s.team.id).then((c) => setCompanyState(c.gstin ? stateOfGstin(c.gstin) : null), () => undefined);
    void settings.numbering(s.team.id).then((n) => setSeriesNo(n.find((x) => x.docType === (kind === "bill" ? "bill" : kind) && x.book === "gst")?.preview ?? ""), () => undefined);
  }, [s.team.id, kind]);

  const pickParty = async (p: Pick<PartyListItem, "id" | "name">, keep = false) => {
    setParty(p); if (!keep) setShip(null);
    try {
      const c = await sales.context(s.team.id, dk, p.id);
      setCtx(c);
      setArchivedAgent(c.archivedAgentName ?? null);
      if (!keep) {
        setAgentId(c.agentId ?? ""); setAgentPct(c.agentId ? c.agentCommissionPct : null); setTerms(String(c.creditDays)); setDueDate(addDays(date, c.creditDays)); setPlace(c.stateCode ?? (c.gstin ? c.gstin.slice(0, 2) : "")); if (c.transporterId) setTransporter(c.transporterId); if (c.godownId && kind !== "bill") setGodown(c.godownId);
      }
    } catch { setCtx(null); }
  };

  // Load a draft, a document to duplicate, or one to edit.
  useEffect(() => {
    void (async () => {
      try {
        if (draftId) {
          const d = await sales.drafts.get(s.team.id, dk, draftId);
          setDate(d.date ?? today); setNote(d.note); setShip(d.shipTo ?? null); setAgentId(d.agentId ?? ""); setTerms(String(d.termsDays ?? 0)); setPlace(d.placeOfSupply ?? ""); setTransporter(d.transporterId ?? ""); setLr(d.lrNo);
          setGodown(d.godownId ?? ""); setVbn(d.vendorBillNo); setCh(d.chPercent); setChBook(d.book === "ch");
          setCharges(d.charges.map((c) => ({ label: c.label, sac: c.sac, amount: c.amount, taxPct: c.taxPct }))); setTcsPct(d.tcsPct); setSupplyType(d.supplyType ?? "regular"); setRcm(!!d.reverseCharge); setPoId(d.purchaseOrderId ?? "");
          if (d.agentId && d.agentCommissionPct != null) ownPct.current = { id: d.agentId, pct: d.agentCommissionPct };
          setLines(await hydrate(d.lines)); setPacks(d.bundles ?? []);
          await pickParty({ id: d.partyId, name: d.partyName }, true);
          if (d.termsDays != null) setDueDate(addDays(d.date ?? today, d.termsDays));
        } else if (fromId || editId) {
          const d = await (kind === "bill" ? sales.getBill : sales.get)(s.team.id, (fromId ?? editId)!);
          setNote(d.note); setShip(d.shipTo ?? null); setLines(d.lines.map(fromDoc)); setPacks(d.bundles ?? []); setAgentId(d.agentId ?? ""); setTerms(String(d.termsDays ?? 0)); setPlace(d.placeOfSupply ?? ""); setTransporter(d.transporterId ?? ""); setLr(d.lrNo);
          if (stockMove) { setCharges((d.charges ?? []).map((c) => ({ label: c.label, sac: c.sac, amount: c.amount, taxPct: c.taxPct }))); setTcsPct(d.tcsPct ?? 0); setSupplyType(d.supplyType ?? "regular"); setRcm(!!d.reverseCharge); }
          if (editId) {
            setOwnNo(d.number); setDate(d.date); if (d.validTill) setValidTill(d.validTill); setCh(d.chPercent ?? 0); setChBook(d.kind === "invoice" && d.book === "ch"); setVbn(d.vendorBillNo ?? ""); if (d.godownId) setGodown(d.godownId);
            const days = d.termsDays ?? (d.dueDate ? Math.round((Date.parse(d.dueDate) - Date.parse(d.date)) / 86400000) : 0); setTerms(String(days)); setDueDate(addDays(d.date, days));
            if (d.agentId) ownPct.current = { id: d.agentId, pct: d.agentCommissionPct };
          }
          await pickParty({ id: d.partyId, name: d.partyName }, true);
          if (editId) { setSaved(d); if (d.editBlock) setError(d.editBlock); }
        }
      } catch (e) { setError(e instanceof ApiError ? e.message : "Could not open that document."); }
    })();
  }, [draftId, fromId, editId]);

  // A new, unsaved document survives a reload or closed tab (kept in this browser tab only), not leaving the page.
  const stash = `dhagabook.form.${s.team.id}.${kind}`, fresh = !(draftId || fromId || editId), restored = useRef(false);
  useEffect(() => {
    if (!fresh) { restored.current = true; return; }
    try {
      const raw = sessionStorage.getItem(stash), v = raw ? JSON.parse(raw) as { party: Pick<PartyListItem, "id" | "name"> | null; lines: Line[]; packs?: DocBundle[]; note: string; transporterId: string; lrNo: string; vendorBillNo: string; ship?: ShipTo | null } : null;
      if (v && !new URLSearchParams(window.location.search).get("partyId")) {
        if (v.lines?.length) { setLines(v.lines); setPacks(v.packs ?? []); }
        setNote(v.note ?? ""); setTransporter(v.transporterId ?? ""); setLr(v.lrNo ?? ""); setVbn(v.vendorBillNo ?? "");
        if (v.party) { void pickParty(v.party); setShip(v.ship ?? null); }
      }
    } catch { /* an unreadable copy is ignored */ }
    restored.current = true;
    // Leaving this page inside the app drops the unsaved copy, so the next New starts blank. A reload or closed tab keeps it.
    return () => { if (fresh) try { sessionStorage.removeItem(stash); } catch { /* ignore */ } };
  }, []);
  useEffect(() => () => leave.current(), []);
  useEffect(() => {
    if (!fresh || !restored.current) return;
    try { if (party || lines.length) sessionStorage.setItem(stash, JSON.stringify({ party, lines, packs, note, transporterId, lrNo, vendorBillNo, ship })); else sessionStorage.removeItem(stash); } catch { /* storage full or blocked */ }
  }, [fresh, stash, party, lines, packs, note, transporterId, lrNo, vendorBillNo, ship]);

  // Opened from a customer or vendor page (?partyId=): that party is already chosen, with his agent, terms and place of supply.
  useEffect(() => {
    if (draftId || fromId || editId) return;
    const id = new URLSearchParams(window.location.search).get("partyId");
    if (!id) return;
    void parties.get(s.team.id, id).then((p) => pickParty({ id: p.id, name: p.name }), () => undefined);
  }, []);

  async function hydrate(ls: { variantId: string; qty: number; rate: number; discPct: number; taxPct: number; cessPct?: number }[]): Promise<Line[]> {
    const out: Line[] = [], known = ls.length ? await sales.itemsById(s.team.id, ls.map((l) => l.variantId), isBill).catch(() => []) : [];
    for (const l of ls) {
      const f = known.find((x) => x.variantId === l.variantId);
      out.push({ unit: f?.unit, variantId: l.variantId, name: f?.name ?? "Item", designNo: f?.designNo ?? "", colour: f?.colour ?? "", size: f?.size ?? "", hex: f?.hex ?? null, sku: f?.sku ?? "", qty: l.qty, rate: l.rate, disc: l.discPct, taxPct: l.taxPct, ...(l.cessPct ? { cessPct: l.cessPct } : {}), stock: f?.stock ?? null, committed: f?.committed, thumbUrl: f?.thumbUrl ?? null });
    }
    return out;
  }

  // Open purchase orders of the chosen vendor (bill form only).
  useEffect(() => {
    if (!isBill || !party) { setPos([]); return; }
    void api<{ items: PurchaseOrderItem[] }>(`/teams/${s.team.id}/purchase/orders?partyId=${party.id}&limit=50`, { auth: true }).then((p) => setPos(p.items.filter((o) => o.status === "sent" || o.status === "part_received")), () => setPos([]));
  }, [isBill, party, s.team.id]);
  const pickPo = async (id: string) => {
    setPoId(id);
    if (!id) return;
    const po = await api<{ lines: { variantId: string; qty: number; billedQty: number; rate: number; taxPct: number }[]; godownId: string | null }>(`/teams/${s.team.id}/purchase/orders/${id}`, { auth: true });
    const rest = po.lines.filter((l) => l.qty > l.billedQty).map((l) => ({ variantId: l.variantId, qty: l.qty - l.billedQty, rate: l.rate, discPct: 0, taxPct: l.taxPct }));
    setLines(await hydrate(rest)); setPacks([]); if (po.godownId) setGodown(po.godownId);
  };

  // Agent commission rate for the hint (the customer's own agent comes with the context).
  useEffect(() => {
    if (!agentId) { setAgentPct(null); return; }
    if (ownPct.current?.id === agentId) { setAgentPct(ownPct.current.pct); return; }
    if (ctx?.agentId === agentId) { setAgentPct(ctx.agentCommissionPct); return; }
    void parties.get(s.team.id, agentId).then((a) => { if (a.archived) { setArchivedAgent(a.name); setAgentId(""); setAgentPct(null); } else setAgentPct(a.commissionRate); }, () => setAgentPct(null));
  }, [agentId, ctx, s.team.id]);

  const add = (i: SalesItem, n = 1) => { setLines((l) => (l.some((x) => x.variantId === i.variantId) ? l.map((x) => (x.variantId === i.variantId ? { ...x, qty: x.qty + n } : x)) : [...l, { ...fromItem(i), qty: n }])); };
  const patch = (id: string, p: Partial<Line>) => setLines((l) => l.map((x) => (x.variantId === id ? { ...x, ...p } : x)));
  /** Everything is looked up first and added in one go, so a failed lookup leaves the document as it was. */
  const addBundles = async (picked: { b: BundleInfo; n: number }[]) => {
    const found: { item: SalesItem; qty: number }[] = [], made: DocBundle[] = [];
    for (const { b, n } of picked) {
      const src = new Map<string, { p: Awaited<ReturnType<typeof catalog.get>>; items: SalesItem[] }>();
      for (const pid of new Set(b.items.map((i) => i.productId))) { const p = await catalog.get(s.team.id, pid); src.set(pid, { p, items: await sales.items(s.team.id, p.designNo, party?.id, undefined, isBill) }); }
      for (const it of b.items) {
        const sp = src.get(it.productId)!;
        const v = sp.p.variants.find((x) => x.sizeId === it.sizeId && (x.colourId ?? null) === (it.colourId ?? null));
        const f = v && sp.items.find((x) => x.variantId === v.id);
        // A bundle goes on the document whole or not at all, so its row never stands for fewer goods than its name says.
        if (!f) throw new Error(`${bundlePart(b, it)} of ${b.name} is not for sale any more. Change the bundle under Inventory, Bundles.`);
        found.push({ item: f, qty: it.qty * n });
      }
      made.push({ id: b.id, name: b.name, count: n, items: found.slice(-b.items.length).map((x) => ({ variantId: x.item.variantId, qty: roundQty(x.qty / n) })) });
    }
    setLines((l) => found.reduce((a, f) => (a.some((x) => x.variantId === f.item.variantId) ? a.map((x) => (x.variantId === f.item.variantId ? { ...x, qty: x.qty + f.qty } : x)) : [...a, { ...fromItem(f.item), qty: f.qty }]), l));
    // The same bundle again raises its count, unless the bundle itself was changed in between.
    const same = (a: DocBundle, b: DocBundle) => a.id === b.id && JSON.stringify(a.items) === JSON.stringify(b.items);
    setPacks(made.reduce((a, m) => (a.some((x) => same(x, m)) ? a.map((x) => (same(x, m) ? { ...x, count: x.count + m.count } : x)) : [...a, m]), packs));
    setBundles(false);
  };
  /** Changes how many of one bundle are on the document (0 removes it) and moves its sizes along. Loose pieces of the same sizes stay. */
  const setPack = (i: number, count: number) => {
    const b = packs[i]!, diff = bundledQty([{ ...b, count: 1 }]), by = count - b.count;
    setLines((l) => l.map((x) => (diff.has(x.variantId) ? { ...x, qty: roundQty(x.qty + diff.get(x.variantId)! * by) } : x)).filter((x) => !diff.has(x.variantId) || x.qty > 0));
    setPacks(count > 0 ? packs.map((x, k) => (k === i ? { ...x, count } : x)) : packs.filter((_, k) => k !== i));
  };

  const book: "gst" | "ch" = chBook ? "ch" : "gst";
  const intra = !place || !companyState || place === companyState;
  const gstinState = ctx?.gstin ? ctx.gstin.slice(0, 2) : "";
  const taxWarn = book === "gst" && companyState && gstinState && ((intra && gstinState !== companyState) ? "This customer's GSTIN is in another state, but CGST and SGST will be charged. Check the place of supply." : (!intra && gstinState === companyState) ? "This customer's GSTIN is in your state, but IGST will be charged. Check the place of supply." : "");
  const dayDiff = Math.round((Date.parse(date) - Date.parse(today)) / 86400000);
  const dateWarn = kind === "quotation" || kind === "order" ? "" : dayDiff > 7 ? `This date is ${dayDiff} days in the future (${fmtDay(date, true)}). Check the year: the bill will be counted in that month's GST return.` : dayDiff < -400 ? "This date is more than a year ago. Check the year." : "";
  const split = book === "gst" && s.team.ch && chPercent > 0 && chKind;
  const calc = useMemo(() => {
    const gstLines = lines.map((l) => { const full = { qty: l.qty, rate: l.rate, taxPct: book === "ch" ? 0 : tp(l), discPct: eff(l.disc), cessPct: book === "ch" ? 0 : (l.cessPct ?? 0) }; const v = computeTotals([full], { book: "ch", intra }).subtotal; return split ? { ...full, discPct: 0, taxable: splitAmount(v, chPercent).gst } : full; });
    const chargeRows = book === "gst" ? charges.filter((c) => c.label.trim() && c.amount > 0).map((c) => ({ qty: 1, rate: c.amount, taxPct: c.taxPct, discPct: 0 })) : [];
    const chLines = lines.map((l) => ({ qty: l.qty, rate: l.rate, taxPct: 0, discPct: eff(l.disc), taxable: splitAmount(computeTotals([{ qty: l.qty, rate: l.rate, taxPct: 0, discPct: eff(l.disc) }], { book: "ch", intra }).subtotal, chPercent).ch }));
    return { t: computeTotals([...gstLines, ...chargeRows], { book, intra, tcsPct: book === "gst" ? tcsPct : 0 }), ch: split ? computeTotals(chLines, { book: "ch", intra }) : null, qty: lines.reduce((a, l) => a + l.qty, 0) };
  }, [lines, book, intra, split, chPercent, charges, tcsPct]);
  const t = calc.t;
  const unit = unitOf(lines), uq = (n: number) => `${n.toLocaleString("en-IN")}${unit ? ` ${unit}` : ""}`;
  const rates = [...new Set(lines.map((l) => tp(l)))];
  const rateTxt = rates.length === 1 && book === "gst" ? ` at ${rates[0]}%` : "";
  const half = rates.length === 1 ? ` at ${rates[0]! / 2}%` : "";
  const termsDays = Number(terms) || 0;
  const due = isBill ? dueDate : addDays(date, termsDays);
  const agent = agents.find((a) => a.id === agentId);
  const commission = agentId && agentPct ? Math.round(t.subtotal * agentPct / 100) : 0;
  const after = (ctx?.outstanding ?? 0) + t.total - (fixing && saved?.partyId === party?.id ? saved?.total ?? 0 : 0);
  const overCredit = kind === "invoice" && ctx && ctx.creditLimit > 0 && after > ctx.creditLimit ? Math.round((after - ctx.creditLimit) * 100) / 100 : 0;
  const used = ctx && ctx.creditLimit > 0 ? Math.round(after / ctx.creditLimit * 100) : null;
  const hasGstin = !!ctx?.gstin;
  const overStock = lines.filter((l) => !isBill && l.stock != null && l.qty > l.stock).length;

  const body = () => ({
    partyId: party!.id, date, note, bundles: packs, lines: lines.map((l) => ({ variantId: l.variantId, qty: l.qty, rate: l.rate, taxPct: book === "ch" ? 0 : tp(l), discPct: eff(l.disc), cessPct: book === "ch" ? 0 : (l.cessPct ?? 0) })),
    ...(kind === "invoice" || isBill ? { charges: book === "gst" ? charges.filter((c) => c.label.trim() && c.amount > 0).map((c) => ({ label: c.label.trim(), sac: c.sac.trim(), amount: c.amount, taxPct: c.taxPct })) : [], tcsPct: book === "gst" ? tcsPct : 0 } : {}),
    ...(kind === "quotation" || kind === "order" ? { chPercent: s.team.ch ? chPercent : 0 } : { book, chPercent: book === "gst" ? chPercent : 0, godownId: godownId || undefined }),
    agentId: agentId || null, ...(agentId && agentPct != null ? { agentCommissionPct: agentPct } : {}), termsDays: isBill ? Math.max(0, Math.round((Date.parse(dueDate) - Date.parse(date)) / 86400000)) : termsDays, placeOfSupply: place || null,
    transporterId: transporterId || null, lrNo, ...(kind === "invoice" && supplyType !== "regular" ? { supplyType } : {}), ...(isBill && rcm ? { reverseCharge: true } : {}),
    ...(isBill ? {} : { shipTo: ship }), ...(kind === "quotation" ? { validTill } : {}), ...(isBill ? { vendorBillNo, purchaseOrderId: poId || null } : {}),
  });
  // On an edit, leaving asks only when something was changed since the bill was opened.
  const sig = editId && party ? JSON.stringify({ ...body(), agentCommissionPct: undefined, godownId: undefined }) : "";
  useEffect(() => { if (saved && sig && openSig === undefined) setOpenSig(sig); }, [saved, sig, openSig]);
  useLeaveGuard(editId ? openSig !== undefined && sig !== openSig : lines.length > 0, !keeps);
  const fail = (e: unknown) => { done.current = false; setError(e instanceof ApiError ? e.message : "Could not reach the server. Press the button again: it will not make a second document."); setBusy(false); setConfirm(false); };
  const need = () => (!party ? `Choose a ${isBill ? "vendor" : "customer"} first.` : !lines.length ? "Add at least one item." : stockMove && !godownId ? "Choose the godown." : !isBill && shipToMissing(ship) ? "Write the delivery address, or choose one from the list." : null);

  // Runs when the page is left. The bill goes to Drafts; if that fails, the copy in this tab brings it back on the next New.
  leave.current = () => {
    if (!keeps || done.current || !(fresh || touched.current)) return;
    const b = { ...body(), kind: dk, vendorBillNo }, copy = JSON.stringify({ party, lines, packs, note, transporterId, lrNo, vendorBillNo, ship });
    keeping.current = sales.drafts.save(s.team.id, dk, b, kept.current).then((d) => { kept.current = d.id; window.dispatchEvent(new Event(DRAFT_KEPT)); }, () => { if (fresh) try { sessionStorage.setItem(stash, copy); } catch { /* storage full or blocked */ } });
  };
  async function saveDraft() {
    if (!party) return setError(`Choose a ${isBill ? "vendor" : "customer"} first.`);
    setBusy(true); setError(undefined); done.current = true;
    try { await keeping.current; await sales.drafts.save(s.team.id, dk, { ...body(), kind: dk, vendorBillNo }, kept.current); try { sessionStorage.removeItem(stash); } catch { /* ignore */ } goBack(LIST[kind][1]); } catch (e) { fail(e); }
  }
  async function go(after?: "print" | "share" | "pay") {
    const m = need(); if (m) { setConfirm(false); return setError(m); }
    setBusy(true); setError(undefined); done.current = true;
    try {
      let d: SalesDoc;
      await keeping.current;
      const draft = stockMove ? kept.current : undefined;
      if (draft) await sales.drafts.save(s.team.id, dk, { ...body(), kind: dk, vendorBillNo }, draft); // what is on the screen now, not what was saved before
      if (fixing) d = await sales.editBill(s.team.id, dk, editId!, body());
      else if (kind === "invoice") d = draft ? await sales.drafts.confirm(s.team.id, "invoice", draft, key.current) : await sales.invoice(s.team.id, body(), key.current);
      else if (kind === "bill") d = draft ? await sales.drafts.confirm(s.team.id, "bill", draft, key.current) : await sales.bill(s.team.id, body(), key.current);
      else if (editId) d = await sales.updateDoc(s.team.id, editId, body());
      else d = await sales.createDoc(s.team.id, { ...body(), kind });
      try { sessionStorage.removeItem(stash); } catch { /* ignore */ }
      if ((kind === "invoice" || kind === "bill") && !fixing && payTotal(recv) > 0 && s.can("payments", "create")) {
        const accts = (await parties.accounts(s.team.id).catch(() => [])).filter((a) => !a.archived && a.book === d.book);
        let room = d.total; const missed: string[] = [];
        for (const x of recv) {
          const amount = r2(Math.min(Number(x.amount) || 0, room));
          if (!(amount > 0)) continue;
          room = r2(room - amount);
          // Cash goes to a cash account and everything else to a bank account, so the cash in hand stays right.
          const want = x.mode === "cash" ? "cash" : "bank", acc = accts.find((a) => a.kind === want);
          if (!acc) { missed.push(`${rs(amount)} (add a ${want} account in Cash and bank first)`); continue; }
          try { await payments.create(s.team.id, { kind: kind === "bill" ? "payment" : "receipt", mode: x.mode, partyId: d.partyId, accountId: acc.id, amount, book: d.book, againstId: d.id, note: `${d.number} (${kind === "bill" ? "paid" : "received"} at billing)` }, crypto.randomUUID()); }
          catch (e) { missed.push(`${rs(amount)} (${e instanceof ApiError ? e.message : "could not reach the server"})`); }
        }
        if (missed.length) { r.push(`${kind === "bill" ? "/app/vendor-bills" : "/app/invoices"}/${d.id}?error=${encodeURIComponent(`${d.number} is saved, but this payment was not recorded: ${missed.join(", ")}. Use ${kind === "bill" ? "Pay vendor" : "Receive payment"} here.`)}`); return; }
      }
      const to = `${kind === "bill" ? "/app/vendor-bills" : kind === "invoice" ? "/app/invoices" : kind === "order" ? "/app/sales-orders" : "/app/quotations"}/${d.id}`;
      if (after) r.push(`${to}?${after}=1`); else if (kind === "quotation" || kind === "order") r.replace(to); // a saved quotation or order stays here, on its own page
      else goBack(to); // Print and Share open the document; a plain invoice save returns to where you came from
    } catch (e) { fail(e); }
  }

  const canSave = s.can(isBill ? "purchase" : "sales", editId ? "edit" : "create") && !(fixing && (!saved || saved.editBlock));
  const cannotConfirm = (overCredit > 0 && !overOk) || payTotal(recv) > calc.t.total;
  const confirmLabel = fixing ? "Save changes" : kind === "invoice" ? "Confirm invoice" : kind === "bill" ? "Confirm bill" : editId ? "Save changes" : kind === "order" ? "Save order" : "Save quotation";
  const head = isBill
    ? [{ label: "Product" }, { label: unit ? `Qty (${unit})` : "Qty", right: true }, { label: "Cost", right: true }, { label: "GST", right: true }, { label: "Cess %", right: true }, { label: "Amount", right: true }, { label: "", w: 48 }]
    : [{ label: "Product" }, { label: unit ? `Qty (${unit})` : "Qty", right: true }, { label: "Rate", right: true }, { label: "Disc", right: true }, { label: "GST", right: true }, { label: "Cess %", right: true }, { label: "Amount", right: true }, { label: "", w: 48 }];
  const itemsBlock = (
    <Card title="Items" className="sl-items">
      <ItemSearch partyId={party?.id} purchase={isBill} inputRef={searchRef} qtyOf={(id) => lines.find((x) => x.variantId === id)?.qty ?? 0} onPick={(i, byKey) => { add(i); if (byKey) setFocusQty(i.variantId); }} />
      <Tbl cards min={isBill ? 520 : 560} head={head}>
        {lines.length === 0 ? <tr><td colSpan={head.length}><p className="empty">No items yet. Press Choose products or type in the search box above.</p></td></tr> : packs.map((b, i) => {
          const one = bundledQty([{ ...b, count: 1 }]), ls = lines.filter((l) => one.has(l.variantId)), per = [...one.values()].reduce((a, q) => a + q, 0);
          const same = (f: (l: Line) => number) => (new Set(ls.map(f)).size === 1 ? f(ls[0]!) : null);
          const all = (p: Partial<Line>) => setLines((l) => l.map((x) => (one.has(x.variantId) ? { ...x, ...p } : x)));
          const box = (label: string, v: number | null, set: (n: number) => void, max?: number, cls = "r") => <input className={cls} aria-label={`${label} of ${b.name}`} type="number" inputMode="decimal" min={0} max={max} step="any" value={v ?? ""} placeholder={v == null ? "Mixed" : undefined} onChange={(e) => set(Math.min(max ?? Infinity, Math.max(0, Number(e.target.value) || 0)))} />;
          const short = isBill ? [] : ls.filter((l) => l.stock != null && l.qty > l.stock);
          return (
            <tr key={`b${b.id}${i}`}>
              <td><span className="cellp"><Thumb src={ls[0]?.thumbUrl ?? null} hex={ls[0]?.hex ?? null} name={b.name} size={40} /><span className="two"><strong>{b.name}</strong><small>Bundle of {per.toLocaleString("en-IN")} · {uq(roundQty(per * b.count))} in all</small>{short.length > 0 && <small className="err">Not enough stock: {short.map((l) => `${[l.colour, l.size].filter(Boolean).join(" ")} has ${l.stock}`).join(", ")}</small>}</span></span></td>
              <td className="r"><QtyInput className="q" min={1} aria-label={`Bundles of ${b.name}`} value={b.count} onChange={(n) => setPack(i, Math.floor(n))} /><small className="hint">bundle{b.count > 1 ? "s" : ""}</small></td>
              <td className="r">{box(isBill ? "Cost" : "Rate", same((l) => l.rate), (rate) => all({ rate }))}<small className="hint">per piece</small></td>
              {!isBill && <td className="r">{box("Discount %", same((l) => l.disc), (disc) => all({ disc }), 100, "d")}</td>}
              <td className="r">{book === "ch" ? 0 : [...new Set(ls.map((l) => tp(l)))].join(" / ")}%</td>
              <td className="r">{book === "ch" ? "–" : box("Cess percent", same((l) => l.cessPct ?? 0), (cessPct) => all({ cessPct }), 100)}</td>
              <td className="r">{rs2(ls.reduce((a, l) => r2(a + computeTotals([{ qty: one.get(l.variantId)! * b.count, rate: l.rate, taxPct: 0, discPct: l.disc }], { book: "ch", intra }).subtotal), 0))}</td>
              <td><button type="button" className="xbtn" aria-label={`Remove ${b.name}`} onClick={() => setPack(i, 0)}><Ico n="close" size={16} /></button></td>
            </tr>);
        })}
        {lines.map((l) => ({ ...l, inPack: packed.get(l.variantId) ?? 0 })).filter((l) => !l.inPack || l.qty > l.inPack).map((l) => (
          <tr key={l.variantId}>
            <td><span className="cellp"><Thumb src={l.thumbUrl ?? null} hex={l.hex} name={l.colour} size={40} /><span className="two"><strong>{l.name}</strong><small>{itemSub(l)}</small>{!isBill && l.stock != null && l.qty > l.stock && <small className="err">Only {l.stock} in stock</small>}{!isBill && !!l.committed && <small className="muted">{l.committed} promised to open orders</small>}{l.stock != null && !isBill && <StockPill variantId={l.variantId} label={`${l.name} ${l.colour} ${l.size}`} stock={l.stock} onChange={(n) => patch(l.variantId, { stock: n })} />}</span></span></td>
            <td className="r"><QtyInput className="q" data-q={l.variantId} onKeyDown={(e) => { if (e.key === "Enter") { e.preventDefault(); searchRef.current?.focus(); } }} aria-label={`Quantity of ${l.name} ${l.colour}`} value={roundQty(l.qty - l.inPack)} onChange={(qty) => patch(l.variantId, { qty: roundQty(qty + l.inPack) })} /></td>
            <td className="r"><input className="r" aria-label={`${isBill ? "Cost" : "Rate"} of ${l.name} ${l.colour}`} type="number" inputMode="decimal" min={0} step="any" value={l.rate} onChange={(e) => patch(l.variantId, { rate: Math.max(0, Number(e.target.value) || 0) })} />{!isBill && l.priceSource && <small className="hint" title="The price this rate came from">{l.priceSource} price</small>}</td>
            {!isBill && <td className="r"><input className="d" aria-label={`Discount % of ${l.name} ${l.colour}`} type="number" inputMode="decimal" min={0} max={100} step="any" value={l.disc} onChange={(e) => patch(l.variantId, { disc: Math.min(100, Math.max(0, Number(e.target.value) || 0)) })} /></td>}
            <td className="r">{book === "ch" ? 0 : tp(l)}%</td>
            <td className="r">{book === "ch" ? "–" : <input className="r" aria-label={`Cess percent of ${l.name} ${l.colour}`} type="number" inputMode="decimal" min={0} max={100} step="any" value={l.cessPct ?? 0} onChange={(e) => patch(l.variantId, { cessPct: Math.min(100, Math.max(0, Number(e.target.value) || 0)) })} style={{ width: 64 }} />}</td>
            <td className="r">{rs2(computeTotals([{ qty: roundQty(l.qty - l.inPack), rate: l.rate, taxPct: 0, discPct: l.disc }], { book: "ch", intra }).subtotal)}</td>
            <td><button type="button" className="xbtn" aria-label={`Remove ${l.name} ${l.colour}`} onClick={() => (l.inPack ? patch(l.variantId, { qty: l.inPack }) : setLines(lines.filter((x) => x.variantId !== l.variantId)))}><Ico n="close" size={16} /></button></td>
          </tr>))}
      </Tbl>
      <ScanBar partyId={party?.id} purchase={isBill} qtyOf={(id) => lines.find((x) => x.variantId === id)?.qty ?? 0} onFound={add} />
      <div className="sl-bar">
        <Btn icon="layers" onClick={() => setBrowse(true)}>Choose products</Btn>
        <Btn kind="secondary" icon="layers" onClick={() => setBundles(true)}>Add from bundle</Btn>
        {isBill && <Link className="btn ghost lbl-desk" href="/app/barcode-labels">Print labels for these rolls</Link>}
      </div>
      {overStock > 0 && <p className="err" role="status">Some quantities are more than the stock on hand.</p>}
      {book === "gst" && (kind === "invoice" || isBill) && <div className="charges" style={{ margin: "8px 0", display: "grid", gap: 6 }}>
          <strong style={{ fontSize: 13 }}>Other charges (freight, packing, insurance)</strong>
          {charges.map((c, i) => <div key={i} className="grid" style={{ gap: 6, gridTemplateColumns: "minmax(0,2fr) 90px minmax(0,1fr) 90px auto" }}>
            <Input label="Charge" maxLength={80} value={c.label} onChange={(e) => setCharges(charges.map((x, k) => (k === i ? { ...x, label: e.target.value } : x)))} />
            <Input label="SAC" inputMode="numeric" maxLength={8} value={c.sac} onChange={(e) => setCharges(charges.map((x, k) => (k === i ? { ...x, sac: e.target.value.replace(/\D/g, "") } : x)))} />
            <Input label="Amount" type="number" min={0} step="any" inputMode="decimal" value={c.amount || ""} onChange={(e) => setCharges(charges.map((x, k) => (k === i ? { ...x, amount: Math.max(0, Number(e.target.value) || 0) } : x)))} />
            <Sel label="GST %" value={String(c.taxPct)} onChange={(e) => setCharges(charges.map((x, k) => (k === i ? { ...x, taxPct: Number(e.target.value) } : x)))}>{[0, 5, 12, 18, 28].map((r) => <option key={r} value={r}>{r}%</option>)}</Sel>
            <Btn kind="ghost" onClick={() => setCharges(charges.filter((_, k) => k !== i))}>Remove</Btn>
          </div>)}
          <div><Btn kind="secondary" onClick={() => setCharges([...charges, { label: "", sac: "", amount: 0, taxPct: 18 }])}>Add a charge</Btn></div>
          <Input label="TCS % collected from the buyer (leave 0 unless you collect it)" type="number" min={0} max={10} step="any" inputMode="decimal" value={tcsPct || ""} onChange={(e) => setTcsPct(Math.min(10, Math.max(0, Number(e.target.value) || 0)))} />
        </div>}
      {!isBill && (
        <div className="sl-tot" data-testid="totals">
          {kind !== "quotation" && <div className="tr"><span>Discount on the whole bill</span><span><input type="number" inputMode="decimal" min={0} max={100} step="any" aria-label="Discount on the whole bill, percent" value={billDisc || ""} placeholder="0" onChange={(e) => setBillDisc(Math.min(100, Math.max(0, Number(e.target.value) || 0)))} style={{ width: 70 }} /> %</span></div>}
          <div className="tr"><span>{split ? "GST share" : "Taxable value"} ({uq(calc.qty)})</span><span>{rs2(t.subtotal)}</span></div>
          {book === "gst" && (intra ? <><div className="tr"><span>CGST{half}</span><span>{rs2(t.cgst)}</span></div><div className="tr"><span>SGST{half}</span><span>{rs2(t.sgst)}</span></div></> : <div className="tr"><span>IGST{rateTxt}</span><span>{rs2(t.igst)}</span></div>)}
          {book === "gst" && t.cess > 0 && <div className="tr"><span>Cess</span><span>{rs2(t.cess)}</span></div>}
          {book === "gst" && t.tcs > 0 && <div className="tr"><span>TCS collected from the buyer</span><span>{rs2(t.tcs)}</span></div>}
          {book === "gst" && <div className="tr"><span>Round off</span><span>{rs2(t.roundOff)}</span></div>}
          <div className="grand"><strong>{split ? "GST bill total" : "Total"}</strong><strong data-testid="total">{rs2(t.total)}</strong></div>
          {calc.ch && <div className="tr"><span>CH bill (no tax)</span><span data-testid="ch-total">{rs2(calc.ch.total)}</span></div>}
        </div>)}
      {s.team.ch && chKind && !fixing && (
        <details className="sl-ch" open><summary>Cash book (CH)</summary>
          <div className="sl-ch">
            {kind === "invoice" && <label className="chk"><input type="checkbox" checked={chBook} onChange={(e) => { setChBook(e.target.checked); if (e.target.checked) setCh(0); }} />Bill this fully in the CH book (no tax)</label>}
            {!chBook && <label>Share to CH %<input type="number" min={0} max={99.99} step="0.01" aria-label="CH share %" value={chPercent} onChange={(e) => setCh(Math.min(99.99, Math.max(0, Number(e.target.value) || 0)))} /></label>}
          </div>
        </details>)}
    </Card>
  );

  const godownSel = godowns.length > 1 && <Sel label={isBill ? "Godown" : "Goods leave from"} value={godownId} onChange={(e) => setGodown(e.target.value)}>{godowns.map((g) => <option key={g.id} value={g.id}>{g.name}</option>)}</Sel>;
  const dateFld = <Input label={isBill ? "Bill date" : "Date"} type="date" value={date} onChange={(e) => { setDate(e.target.value || today); }} />;
  const accountCard = ctx && (
    <Card title={`${ctx.name} account`}>
      <div className="sl-rows">
        <div className="tr"><span>{ctx.outstanding < 0 ? (isBill ? "Advance paid to them" : "Credit with you (advance or credit note)") : isBill ? "You owe now" : "Owes you now"}</span><strong>{rs(Math.abs(ctx.outstanding))}</strong></div>
        <div className="tr"><span>{isBill ? "After this bill" : kind === "invoice" ? "After this invoice" : "If you invoice it"}</span><strong>{rs(after)}</strong></div>
        {!isBill && <div className="tr"><span>Credit limit</span><strong>{ctx.creditLimit > 0 ? rs(ctx.creditLimit) : "Not set"}</strong></div>}
      </div>
      {!isBill && used != null && <><div className={`sl-meter${used > 100 ? " over" : ""}`} role="img" aria-label={`${used}% of credit limit used`}><i style={{ width: `${Math.min(used, 100)}%` }} /></div><span className="muted" style={{ fontSize: 12 }}>{used}% of credit limit used after this {kind === "invoice" ? "invoice" : "document"}</span></>}
    </Card>);

  return (
    <>
      <PageHead title={editId ? `${TITLE[kind].replace("New", "Edit")}${fixing && ownNo ? ` ${ownNo}` : ""}` : TITLE[kind]} crumbs={[{ label: LIST[kind][0], href: LIST[kind][1] }, { label: editId ? "Edit" : "New" }]}
        more={[{ label: "Save draft", onClick: () => void saveDraft(), keep: true, disabled: busy || !canSave, hidden: !stockMove || fixing }, { label: "Leave without saving", onClick: () => { done.current = true; goBack(LIST[kind][1]); }, keep: true, disabled: busy, hidden: !keeps }]}>
        <span className="sl-confirm"><Btn busy={busy} disabled={!canSave} onClick={() => { const m = need(); if (m) return setError(m); setError(undefined); if (stockMove && !fixing) setConfirm(true); else void go(); }}>{confirmLabel}</Btn></span>
      </PageHead>
      {taxWarn && <p className="err" role="status">{taxWarn}</p>}
      {dateWarn && <p className="err" role="status">{dateWarn}</p>}
      {error && <p className="err" role="alert">{error}</p>}
      <div className="sl-form" onChangeCapture={() => { touched.current = true; }} onClickCapture={() => { touched.current = true; }}>
        <div className="col">
          <Card>
            <div className="fgrid c3">
              <PartyPicker label={isBill ? "Vendor" : "Customer"} kind={isBill ? "vendor" : "customer"} value={party?.name} hint={ctx ? (ctx.gstin ? "Business customer · GSTIN checked" : isBill ? "Vendor" : "Retail customer · no GSTIN") : undefined} onPick={(p) => void pickParty(p)} />
              {isBill ? <Input label="Vendor bill no" value={vendorBillNo} maxLength={60} onChange={(e) => setVbn(e.target.value)} /> : <Input label={kind === "invoice" ? "Invoice no" : kind === "order" ? "Order no" : "Quote no"} readOnly value={ownNo || seriesNo} hint={ownNo ? undefined : "Set when you confirm"} />}
              {dateFld}
              {!isBill && party && <DeliverTo ctx={ctx} value={ship} onChange={setShip} hint={kind === "order" ? "Some goods to the godown and some to the shop? After saving, use Send in parts on the order and choose the address for each part." : undefined} />}
              <div className={`sl-extra${more ? " open" : ""}`}>
              {isBill ? <>
                <Input label="Due date" type="date" value={dueDate} hint={Number(terms) > 0 ? `Vendor terms: ${terms} days` : "Vendor terms: due on the bill date"} onChange={(e) => setDueDate(e.target.value)} />
                {godownSel || <Input label="Godown" readOnly value={godowns[0]?.name ?? ""} />}
                {!fixing && <Sel label="Purchase order" value={poId} onChange={(e) => void pickPo(e.target.value)} hint={party && pos.length === 0 ? "No open orders for this vendor" : undefined}>
                  <option value="">None</option>{pos.map((o) => <option key={o.id} value={o.id}>{o.number}</option>)}
                </Sel>}</> : <>
                <Sel label="Agent" value={agentId} onChange={(e) => setAgentId(e.target.value)} hint={agentId ? (agentPct ? `Gets ${agentPct}% when payment comes` : agent ? "No commission set" : undefined) : "Direct sale"}>
                  <option value="">Direct</option>{agents.map((a) => <option key={a.id} value={a.id}>{a.name}</option>)}
                </Sel>
                {agentId && <Input label="Commission %" type="number" inputMode="decimal" min={0} max={100} step="any" value={agentPct ?? ""} hint="From the agent. Change it for this bill only." onChange={(e) => setAgentPct(e.target.value === "" ? 0 : Math.min(100, Math.max(0, Number(e.target.value) || 0)))} />}
                {archivedAgent && !agentId && <p className="err" role="status" style={{ gridColumn: "1 / -1", margin: 0 }}>{archivedAgent} was this customer&apos;s agent but is archived, so this sale is Direct (no commission). Pick another agent above if someone should earn on it.</p>}
                {kind === "quotation" && <Input label="Valid till" type="date" value={validTill} onChange={(e) => setValidTill(e.target.value)} />}
                <Sel label="Payment terms" value={terms} onChange={(e) => setTerms(e.target.value)} hint={kind === "quotation" ? "Carried to the order and invoice" : `Due on ${fmtDay(due, true)}`}>
                  {[...termList.map((x) => ({ k: x.id, v: x.days, n: x.name })), ...(termList.some((x) => x.days === termsDays) ? [] : [{ k: "cur", v: termsDays, n: termsDays === 0 ? "Immediate" : `Net ${termsDays}` }])].map((x) => <option key={x.k} value={x.v}>{x.n}</option>)}
                </Sel>
                <Sel label="Place of supply" value={place} onChange={(e) => setPlace(e.target.value)} hint={place ? (intra ? "Same state, so CGST and SGST apply" : "Other state, so IGST applies") : "Not set, so CGST and SGST apply"}>
                  <option value="">Same as customer</option>{Object.entries(GST_STATES).sort((a, b) => a[1].localeCompare(b[1])).map(([c, n]) => <option key={c} value={c}>{n}</option>)}
                </Sel></>}
              </div>
              <button type="button" className="sl-morebtn" aria-expanded={more} onClick={() => setMore(!more)}>{more ? "Fewer details" : isBill ? (fixing ? "More details (due date, godown)" : "More details (due date, godown, purchase order)") : "More details (agent, payment terms, place of supply)"}</button>
            </div>
          </Card>
          {itemsBlock}
          {isBill ? <Card><Area label="Notes" value={note} maxLength={300} onChange={(e) => setNote(e.target.value)} /></Card> : (
            <Card>
              <div className="fgrid" style={{ gridTemplateColumns: "minmax(0,2fr) minmax(0,1fr) minmax(0,1fr)" }}>
                <Area label={kind === "invoice" ? "Notes for the customer" : "Notes"} value={note} maxLength={300} onChange={(e) => setNote(e.target.value)} />
                {kind === "invoice" ? <>
                  <div className="stack" style={{ gap: 14 }}>
                    <Sel label="Transporter" value={transporterId} onChange={(e) => setTransporter(e.target.value)}><option value="">None</option>{transporters.map((a) => <option key={a.id} value={a.id}>{a.name}</option>)}</Sel>
                    {godownSel}
                  </div>
                  <div className="stack" style={{ gap: 14 }}><Input label="LR number" value={lrNo} maxLength={40} onChange={(e) => setLr(e.target.value)} />
                    {book === "gst" && <Sel label="Kind of sale (for GST returns)" value={supplyType} onChange={(e) => setSupplyType(e.target.value)}>{Object.entries(SUPPLY_TYPES).map(([k, v]) => <option key={k} value={k}>{v}</option>)}</Sel>}</div></> : isBill ? <><label className="chk"><input type="checkbox" checked={rcm} onChange={(e) => setRcm(e.target.checked)} />Tax is payable by me (reverse charge: transport, unregistered vendor)</label><span /></> : <><span /><span /></>}
              </div>
            </Card>)}
        </div>
        <div className="sl-side">
          {fixing && saved && (
            <Card title="When you save"><div className="sl-rows">
              <span>Bill number {saved.number} stays. Stock, GST and {isBill ? "the vendor" : "the customer"} balance are corrected to match.</span>
              {saved.total !== t.total && <div className="tr"><span>Total</span><strong>{rs(saved.total)} to {rs(t.total)}</strong></div>}
              {saved.paid > 0 && <div className="tr"><span>{isBill ? "Already paid" : "Already received"}</span><strong>{rs(saved.paid)}</strong></div>}
              {saved.paid > t.total && <span>The new total is less, so {rs(r2(saved.paid - t.total))} is kept as {isBill ? "your advance with the vendor" : "the customer's advance"}.</span>}
              {overCredit > 0 && <span className="err">This goes {rs(overCredit)} over the customer&apos;s credit limit.</span>}
            </div></Card>)}
          {kind === "invoice" && !fixing && (
            <Card title="Tax papers">
              <div className="sl-paper"><div className="hd"><strong>e-Invoice</strong><Chip tone={hasGstin ? "yellow" : "grey"}>{hasGstin ? "Make on portal" : "Not needed"}</Chip></div><span>{hasGstin ? "This app does not make the IRN yet. Make it on the GST portal after you confirm." : "This customer has no GSTIN, so no IRN is needed."}</span></div>
              <div className="sl-paper"><div className="hd"><strong>e-Way bill</strong><Chip tone={t.total > ewayLimit ? "yellow" : "grey"}>{t.total > ewayLimit ? "Needed" : "Not needed"}</Chip></div><span>{t.total > ewayLimit ? `Goods value is above ₹${ewayLimit.toLocaleString("en-IN")}. Make an e-way bill after you confirm.` : `Goods value is within ₹${ewayLimit.toLocaleString("en-IN")}. You can still add a vehicle and make one.`}</span></div>
              {agentId && <div className="sl-paper"><div className="hd"><strong>Agent commission</strong><Chip tone="purple">{rs(commission)}</Chip></div><span>{agentPct ? `${agentPct}% of ${rs(t.subtotal)} for ${agent?.name ?? "the agent"}, counted when ${party?.name ?? "the customer"} pays.` : "No commission rate is set for this agent."}</span></div>}
            </Card>)}
          {isBill && (
            <>
              <Card title="Bill total"><div className="sl-rows">
                <div className="tr"><span>Taxable value</span><span>{rs(t.subtotal)}</span></div>
                {book === "gst" && <div className="tr"><span>Input GST{rateTxt}</span><span>{rs(t.tax)}</span></div>}
                {book === "gst" && t.roundOff !== 0 && <div className="tr"><span>Round off</span><span>{rs2(t.roundOff)}</span></div>}
                <div className="tr"><strong>Total</strong><strong data-testid="total">{rs(t.total)}</strong></div>
              </div></Card>
              {!fixing && <Card title="After you confirm"><div className="sl-rows"><span>Stock goes up by {uq(calc.qty)}</span><span>Vendor balance goes up</span><span>Input GST goes to GSTR-3B</span></div></Card>}
            </>)}
          {accountCard}
        </div>
      </div>

      {confirm && (
        <Modal title={kind === "bill" ? "Confirm bill" : confirmLabel} onClose={() => { setConfirm(false); setOverOk(false); }} foot={<><Btn kind="secondary" onClick={() => { setConfirm(false); setOverOk(false); }}>Go back</Btn><Btn kind="secondary" busy={busy} disabled={cannotConfirm} onClick={() => void go("print")}>Confirm and print</Btn>{kind === "invoice" && <Btn kind="secondary" busy={busy} disabled={cannotConfirm} onClick={() => void go("share")}>Confirm and share</Btn>}{kind === "invoice" && s.can("payments", "create") && !(payTotal(recv) > 0) && <Btn kind="secondary" busy={busy} disabled={cannotConfirm} onClick={() => void go("pay")}>Confirm and receive payment</Btn>}<Btn busy={busy} disabled={cannotConfirm} onClick={() => void go()}>{overCredit > 0 ? "Confirm anyway" : "Confirm"}</Btn></>}>
          <p style={{ margin: 0 }}>{kind === "invoice" ? <>This makes the invoice final. Stock goes down by {uq(calc.qty)}.{hasGstin ? " The e-invoice (IRN) is not made by this app yet: make it on the GST portal." : ""}</> : <>This makes the bill final. Stock goes up by {calc.qty.toLocaleString("en-IN")} m.</>}</p>
          <div className="sl-rows">
            <div className="tr" style={{ background: "#DDF0E6", padding: "12px 14px", borderRadius: 10 }}><strong>{kind === "bill" ? "Stock rises" : "Stock reduces"}</strong><span>{uq(calc.qty)} across {lines.length} product{lines.length === 1 ? "" : "s"}</span></div>
            {kind === "invoice" && <div className="tr" style={{ background: "#FBF0C9", padding: "12px 14px", borderRadius: 10 }}><strong>e-Invoice (IRN and QR)</strong><span>{hasGstin ? "Not made by this app yet: use the GST portal" : "Not needed for this customer"}</span></div>}
            {ctx && <div className="tr" style={{ background: "#E1EFF8", padding: "12px 14px", borderRadius: 10 }}><strong>{kind === "bill" ? "Vendor balance" : "Customer balance"}</strong><span>{rs(ctx.outstanding)} becomes {rs(after)}{ctx.outstanding < 0 ? " (negative is credit in their favour)" : ""}</span></div>}
            {(kind === "invoice" || kind === "bill") && s.can("payments", "create") && <PayLines lines={recv} total={calc.t.total} paying={kind === "bill"} onChange={setRecv} />}
            {overCredit > 0 && <label className="tr" style={{ background: "#F9DDDD", padding: "12px 14px", borderRadius: 10, gap: 10, alignItems: "flex-start" }}><input type="checkbox" checked={overOk} onChange={(e) => setOverOk(e.target.checked)} style={{ marginTop: 3 }} /><span><strong>Over the credit limit by {rs(overCredit)}.</strong> Tick to confirm anyway.</span></label>}
          </div>
        </Modal>)}
      {browse && <ItemBrowser partyId={party?.id} purchase={isBill} qtyOf={(id) => lines.find((x) => x.variantId === id)?.qty ?? 0} onSet={(i, n) => setLines((l) => (n <= 0 ? l.filter((x) => x.variantId !== i.variantId) : l.some((x) => x.variantId === i.variantId) ? l.map((x) => (x.variantId === i.variantId ? { ...x, qty: n } : x)) : [...l, { ...fromItem(i), qty: n }]))} onClose={() => setBrowse(false)} />}
      {bundles && <BundleDialog onClose={() => setBundles(false)} onAdd={addBundles} />}
      {isBill && <Link className="btn ghost lbl-phone" href="/app/barcode-labels">Print labels for these rolls</Link>}
    </>
  );
}

/** A barcode reader types the code and presses Enter: every scan adds one piece of that item to the document. */
function ScanBar({ partyId, purchase, qtyOf, onFound }: { partyId?: string; purchase?: boolean; qtyOf: (variantId: string) => number; onFound: (i: SalesItem) => void }) {
  const s = useSession();
  const [code, setCode] = useState(""); const [msg, setMsg] = useState<{ ok: boolean; t: string }>();
  async function go(e: React.FormEvent) {
    e.preventDefault();
    const q = code.trim(); if (!q) return;
    setCode("");
    const found = await sales.items(s.team.id, q, partyId, undefined, !!purchase).catch(() => []);
    const f = found.find((i) => i.sku.toLowerCase() === q.toLowerCase()) ?? found[0];
    if (!f) return setMsg({ ok: false, t: `No product has the barcode ${q}.` });
    const n = qtyOf(f.variantId) + 1;
    onFound(f);
    setMsg({ ok: purchase || f.stock >= n, t: `${f.name}, ${itemSub(f)}: ${n}${!purchase && f.stock < n ? ` (only ${f.stock} in stock)` : ""}` });
  }
  return (
    <form onSubmit={(e) => void go(e)} className="sl-scan">
      <Input label="Scan barcode or SKU" icon="scan" value={code} onChange={(e) => setCode(e.target.value)} placeholder="Scan here, one scan adds one piece" />
      {msg && <p role="status" className={msg.ok ? "muted" : "err"} style={{ margin: 0 }}>{msg.t}</p>}
    </form>
  );
}

export function BundleDialog({ onClose, onAdd }: { onClose: () => void; onAdd: (picked: { b: BundleInfo; n: number }[]) => Promise<void> }) {
  const s = useSession();
  const [list, setList] = useState<BundleInfo[] | null>(null);
  const [count, setCount] = useState<Record<string, number>>({}), [busy, setBusy] = useState(false), [err, setErr] = useState<string>();
  useEffect(() => { void stock.bundles(s.team.id).then((b) => setList(b.filter((x) => !x.archived)), () => setList([])); }, [s.team.id]);
  const per = (b: BundleInfo) => b.items.reduce((a, i) => a + i.qty, 0);
  // One short line for each bundle: its colours and sizes, not every piece.
  const inside = (b: BundleInfo) => [b.items.map((i) => i.colour), b.items.map((i) => i.size)].map((l) => [...new Set(l.filter(Boolean))].join(", ")).filter(Boolean).join(" · ");
  const picked = (list ?? []).map((b) => ({ b, n: count[b.id] ?? 0 })).filter((x) => x.n > 0);
  const n = picked.reduce((a, x) => a + x.n, 0), qty = picked.reduce((a, x) => a + x.n * per(x.b), 0);
  const set = (id: string, v: number) => setCount((c) => ({ ...c, [id]: Math.max(0, Math.floor(v)) }));
  const add = async () => { setBusy(true); setErr(undefined); try { await onAdd(picked); } catch (e) { setErr(e instanceof Error && e.message ? e.message : "Could not add the bundles."); setBusy(false); } };
  return (
    <Modal title="Add from bundle" onClose={onClose} foot={<><Btn kind="secondary" onClick={onClose}>Cancel</Btn><Btn busy={busy} disabled={n === 0} onClick={() => void add()}>{n === 0 ? "Add bundles" : `Add ${n} bundle${n > 1 ? "s" : ""} (${qty})`}</Btn></>}>
      {err && <p className="err" role="alert">{err}</p>}
      {list === null ? <SkelBlock lines={3} /> : list.length === 0 ? <p className="empty">No bundles yet. Make one under Inventory, Bundles.</p>
        : list.map((b) => {
          const c = count[b.id] ?? 0, have = b.onHand.reduce((a, o) => a + o.qty, 0);
          return (
            <div key={b.id} className="bd-row">
              <span className="two"><strong>{b.name}</strong><small>{inside(b)} · {per(b)} per bundle{have > 0 ? ` · ${have} made` : ""}</small></span>
              <span className="stepper">
                <button type="button" aria-label={`Fewer ${b.name}`} disabled={c === 0} onClick={() => set(b.id, c - 1)}>−</button>
                <input type="number" inputMode="numeric" min={0} placeholder="0" aria-label={`Number of ${b.name} bundles`} value={c || ""} onChange={(e) => set(b.id, Number(e.target.value) || 0)} />
                <button type="button" aria-label={`More ${b.name}`} onClick={() => set(b.id, c + 1)}>+</button>
              </span>
            </div>);
        })}
    </Modal>
  );
}
