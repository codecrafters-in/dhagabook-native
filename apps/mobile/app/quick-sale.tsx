import { useEffect, useMemo, useRef, useState } from "react";
import { Pressable, View } from "react-native";
import { router, useLocalSearchParams } from "expo-router";
import { GST_SLABS, GST_STATES, SUPPLY_TYPES, roundQty, type AccountInfo, type DraftInfo, type PartyContext, type SalesDoc, type SalesItem } from "@dhagabook/shared";
import { useAccess } from "../lib/access";
import { api, idemKey } from "../lib/client";
import { addBundles, cartBundles, clearCart, getCart, patchLines, setBundleCount, isSalesDoc, patchCart, resetCart, patchLine, removeLine, setKind, setNote, setParty, setVendorBillNo, startCart, useCart, type CartLine } from "../lib/cart";
import { friendlyError } from "../lib/errors";
import { inr, rupees, shortDate, todayIso } from "../lib/format";
import { docCalc, isIntra, plusDays, r2 } from "../lib/sales-calc";
import { buildDocBody, cartBillDisc, cartCharges, cartDue, cartShare, cartTcs, dispatchBody, isCh } from "../lib/sales-body";
import { cartFromDoc, cartFromDraft } from "../lib/sales-cart-map";
import { SHIP_MISSING, shipToMissing } from "../lib/deliver-logic";
import { BundleLine, BundleLineSheet } from "../lib/bundle-line";
import { billRows } from "../lib/doc-bundle-logic";
import { BundleSheet } from "../lib/doc-bundles";
import { cartSig, keepCart } from "../lib/keep-draft";
import { PaidStays, savedBill, type SavedBill } from "../lib/bill-edit";
import { useUnsaved } from "../lib/unsaved";
import { DeliverTo } from "../lib/deliver-to";
import { useLookups } from "../lib/sales-data";
import { PartyDropdown, type PickedParty } from "../lib/sales-party-picker";
import { Toggle } from "../lib/ui-items";
import { DateInput, Fold, Pick, Qty, Seg, Sheet, TotalLine } from "../lib/ui-sales";
import { Button, Card, Chips, Field, Ico, Note, Screen, Txt, go, t } from "../lib/ui";

const NOUN = { invoice: "bill", bill: "purchase", quotation: "quote", order: "order" } as const;
const FREIGHT: { value: string; label: string }[] = [{ value: "", label: "Not set" }, { value: "paid", label: "Paid" }, { value: "to_pay", label: "To pay" }, { value: "included", label: "Included" }];
const PAY = [{ value: "cash", label: "Cash" }, { value: "upi", label: "UPI" }, { value: "bank", label: "Bank" }, { value: "cheque", label: "Cheque" }, { value: "card", label: "Card" }];
const STATE_OPTS = Object.entries(GST_STATES).map(([code, name]) => ({ value: code, label: `${name} (${code})` }));

/** New sale (default), quote, order, or purchase bill (`?kind=bill`): the same fields and the same calls as the web form, in fewer taps. */
export default function QuickSale() {
  const params = useLocalSearchParams<{ kind?: string; from?: string; draft?: string; edit?: string }>();
  const want = params.kind === "bill" ? "bill" : params.kind === "quotation" ? "quotation" : params.kind === "order" ? "order" : "invoice";
  const applied = useRef("");
  const opened = useRef(""), saving = useRef(false);
  // Going back without saving keeps the bill: as a draft when it can be one, else on this phone.
  useEffect(() => () => { if (!saving.current) void keepCart(opened.current); }, []);
  const source = params.from || params.draft || params.edit || "";
  const [opening, setOpening] = useState(!!source), [saved, setSaved] = useState<SavedBill | null>(null);
  useEffect(() => {
    if (!source) { startCart(want); return; }
    let live = true;
    void (async () => {
      try {
        if (params.draft) {
          const bill = want === "bill";
          const d = await api.get<DraftInfo>(`${bill ? "/purchase" : "/sales"}/drafts/${params.draft}`);
          const items = d.lines.length ? await api.get<SalesItem[]>("/sales/items", { q: "", ids: d.lines.map((l) => l.variantId).join(","), purchase: bill ? "1" : undefined }).catch(() => [] as SalesItem[]) : [];
          if (live) { resetCart(bill ? "bill" : "invoice"); patchCart(cartFromDraft(d, items, todayIso())); }
        } else {
          const d = await api.get<SalesDoc>(`${want === "bill" ? "/purchase" : "/sales"}/docs/${source}`);
          if (live) { resetCart("invoice"); patchCart(cartFromDoc(d, { edit: !!params.edit, today: todayIso() })); if (params.edit) setSaved(savedBill(d)); }
        }
        applied.current = "skip"; if (live) opened.current = cartSig(getCart());
      } catch (x) { if (live) setError(friendlyError(x)); } finally { if (live) setOpening(false); }
    })();
    return () => { live = false; };
  }, [source, want]);
  const cart = useCart();
  const { leave, sheet } = useUnsaved(!!cart.editId && !opening && !!opened.current && cartSig(cart) !== opened.current);
  const lk = useLookups();
  const buying = cart.kind === "bill";
  const doc = isSalesDoc(cart.kind);
  /** Correcting a bill that is already saved: its number, its book and the money on it stay. */
  const fixing = !!cart.editId && !doc;
  const noun = NOUN[cart.kind];
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [edit, setEdit] = useState<string | null>(null), [packs, setPacks] = useState(false), [inPack, setInPack] = useState<number | null>(null), [pctText, setPctText] = useState<string | null>(null);
  const access = useAccess();
  const key = useRef(idemKey());
  const [ctx, setCtx] = useState<PartyContext | null>(null);

  useEffect(() => { if (!cart.date) patchCart({ date: todayIso() }); }, [cart.date]);
  useEffect(() => { if (lk.data && !cart.godownId && lk.data.godowns[0]) patchCart({ godownId: lk.data.godowns[0].id }); }, [lk.data, cart.godownId]);

  // The chosen party brings its agent, credit days, place of supply, transporter and godown (as on web). Applied once per party.
  const pid = cart.party?.id ?? "";
  useEffect(() => {
    if (!pid) { setCtx(null); applied.current = ""; return; }
    let live = true;
    void api.get<PartyContext>(buying ? "/purchase/party-context" : "/sales/party-context", { partyId: pid }).catch(() => null).then((c) => {
      if (!live) return;
      setCtx(c);
      if (c && applied.current === "skip") applied.current = pid; // opened from a draft, edit or duplicate: keep what was saved
      else if (c && applied.current !== pid) {
        applied.current = pid;
        const date = getDate();
        patchCart({ agentId: c.agentId ?? "", agentName: c.agentName ?? "", agentPct: c.agentId ? c.agentCommissionPct : null, termsDays: String(c.creditDays), dueDate: plusDays(date, c.creditDays), place: c.stateCode ?? (c.gstin ? c.gstin.slice(0, 2) : ""), ...(c.transporterId ? { transporterId: c.transporterId } : {}), ...(c.godownId && !buying ? { godownId: c.godownId } : {}) });
      }
    });
    return () => { live = false; };
  }, [pid, buying]);
  const getDate = () => cart.date || todayIso();

  const lines = cart.lines;
  const live = lines.filter((l) => l.qty > 0);
  const billDisc = cartBillDisc(cart);
  const intra = isIntra(cart.place, lk.data?.companyState);
  const chargeRows = cartCharges(cart);
  // The cash book was switched off since this bill was started: it goes on as a normal bill.
  useEffect(() => { if (access.ready && !access.ch && (cart.chBook || cart.chPercent)) patchCart({ chBook: false, chPercent: "" }); }, [access.ready, access.ch, cart.chBook, cart.chPercent]);
  const tcs = cartTcs(cart), ch = isCh(cart), share = cartShare(cart);
  const calc = useMemo(() => docCalc(live, { intra, billDisc, tcsPct: tcs, charges: chargeRows, ch, chPercent: share }), [live.map((l) => `${l.variantId}:${l.qty}:${l.rate}:${l.discPct}:${l.taxPct}:${l.cessPct ?? 0}`).join("|"), intra, billDisc, tcs, JSON.stringify(chargeRows), ch, share]);
  const gstin = ctx?.gstin ?? "";
  const taxWarn = !buying && !ch && lk.data?.companyState && gstin && (intra && gstin.slice(0, 2) !== lk.data.companyState ? "This customer's GSTIN is in another state, but CGST and SGST are charged. Check the place of supply." : !intra && gstin.slice(0, 2) === lk.data.companyState ? "This customer's GSTIN is in your state, but IGST is charged. Check the place of supply." : "");
  const after = (ctx?.outstanding ?? 0) + calc.total - (fixing && saved?.partyId === cart.party?.id ? saved?.total ?? 0 : 0);
  const overCredit = cart.kind === "invoice" && ctx && ctx.creditLimit > 0 && after > ctx.creditLimit ? after - ctx.creditLimit : 0;
  const recvAmt = cart.recv === "full" ? calc.total : Math.min(Number(cart.recv) || 0, calc.total);
  const pays = recvAmt > 0 ? [{ mode: cart.recvMode, amount: recvAmt }, ...cart.more.map((m) => ({ mode: m.mode, amount: Number(m.amount) || 0 }))].filter((x) => x.amount > 0) : [], paidNow = r2(pays.reduce((a, x) => a + x.amount, 0));

  async function walkIn(on: boolean) {
    if (!on) { patchCart({ retail: false, recv: "" }); setParty(null); return; }
    patchCart({ retail: true, recv: "full", recvMode: "cash" });
    try {
      const found = (await api.get<{ id: string; name: string; phone?: string }[]>("/parties/search", { q: "Walk-in", kind: "customer" })).find((p) => p.name.toLowerCase().startsWith("walk-in"));
      const p = found ?? (await api.post<{ id: string; name: string; phone?: string }>("/parties", { name: "Walk-in customer", kinds: ["customer"], phone: "" }));
      setParty({ id: p.id, name: p.name, phone: p.phone });
    } catch (x) { setError(friendlyError(x)); patchCart({ retail: false }); }
  }

  async function confirm() {
    if (!cart.party) return setError(`Choose a ${buying ? "vendor" : "customer"} first.`);
    if (live.length === 0) return setError("Add at least one item with a quantity.");
    if (!doc && !cart.godownId) return setError("Choose the godown.");
    if (!buying && shipToMissing(cart.shipTo)) return setError(SHIP_MISSING);
    if (!doc && paidNow > calc.total + 0.005) return setError(`The payments come to ${rupees(paidNow)}, more than the bill.`);
    setBusy(true); saving.current = true; setError("");
    try {
      const body = buildDocBody(cart, cart.party.id, cart.godownId);
      const base = buying ? "/purchase" : "/sales";
      let made: SalesDoc;
      if (cart.editId) { const patch = { ...body }; delete patch.kind; made = await api.put<SalesDoc>(doc ? `/sales/docs/${cart.editId}` : `/sales/invoices/${cart.editId}`, patch); leave(() => { clearCart(); router.dismissTo(`/invoice/${made.id}?changed=1`); }); return; }
      else if (doc) made = await api.post<SalesDoc>("/sales/docs", body);
      else if (cart.draftId) { await api.put(`${base}/drafts/${cart.draftId}`, { ...body, kind: buying ? "bill" : "invoice" }); made = await api.post<SalesDoc>(`${base}/drafts/${cart.draftId}/confirm`, {}, key.current); }
      else made = await api.post<SalesDoc>(buying ? "/purchase/bills" : "/sales/invoices", body, key.current);
      let notice = "";
      const disp = !buying && !doc ? dispatchBody(cart) : null;
      if (disp) { try { await api.put(`/sales/docs/${made.id}/dispatch`, disp); } catch (x) { notice = `${made.number} is saved, but the transport details were not: ${friendlyError(x)}`; } }
      if (pays.length && !doc) {
        let toGo = paidNow, room = made.total;
        try {
          const accts = await api.get<AccountInfo[]>("/accounts");
          for (const pay of pays) {
          const acc = accts.find((a) => a.book === made.book && !a.archived && a.kind === (pay.mode === "cash" ? "cash" : "bank")) ?? accts.find((a) => a.book === made.book && !a.archived);
          if (!acc) throw new Error("Add a cash or bank account first, under Cash and bank.");
          const amount = r2(Math.min(pay.amount, room)); if (!(amount > 0)) continue;
          await api.post("/payments", { kind: buying ? "payment" : "receipt", mode: pay.mode, partyId: made.partyId, accountId: acc.id, amount, book: made.book, againstId: made.id, note: `${made.number} (${buying ? "paid" : "received"} at billing)` }, idemKey());
          toGo = r2(toGo - pay.amount); room = r2(room - amount);
          }
        } catch (x) { notice = `${made.number} is saved, but the payment of ${rupees(toGo)} was not recorded (${friendlyError(x)}). Use ${buying ? "Pay vendor" : "Record payment"} below.`; }
      }
      clearCart();
      router.replace(`/invoice/${made.id}?${buying ? "kind=bill&" : ""}${notice ? `notice=${encodeURIComponent(notice)}&` : "fresh=1"}`);
    } catch (x) { saving.current = false; setError(friendlyError(x)); } finally { setBusy(false); }
  }

  async function saveDraft() {
    if (!cart.party) return setError(`Choose a ${buying ? "vendor" : "customer"} first.`);
    setBusy(true); saving.current = true; setError("");
    try {
      const body = { ...buildDocBody(cart, cart.party.id, cart.godownId), kind: buying ? "bill" : "invoice" };
      const base = buying ? "/purchase/drafts" : "/sales/drafts";
      if (cart.draftId) await api.put(`${base}/${cart.draftId}`, body); else await api.post(base, body);
      clearCart();
      router.replace(buying ? "/purchase" : "/invoices");
    } catch (x) { saving.current = false; setError(friendlyError(x)); } finally { setBusy(false); }
  }

  const held = cartBundles(cart), rows = billRows(lines, held), count = rows.packs.length + rows.loose.filter((x) => x.line.qty > 0).length;
  const editing = rows.loose.find((x) => x.line.variantId === edit) ?? null;
  const label = cart.editId ? "Save changes" : buying ? "Save purchase" : cart.kind === "quotation" ? "Save quote" : cart.kind === "order" ? "Save order" : "Confirm bill";
  const partyExtra = ctx ? [ctx.outstanding > 0 ? `${buying ? "You owe" : "Owes"} ${rupees(ctx.outstanding)}` : ctx.outstanding < 0 ? `Advance ${rupees(-ctx.outstanding)}` : "", ctx.creditLimit > 0 && !buying ? `limit ${rupees(ctx.creditLimit)}` : ""].filter(Boolean).join(" · ") : "";

  return (
    <Screen title={cart.editId ? `Edit ${noun}${saved?.number ? ` ${saved.number}` : ""}` : cart.draftId ? "Edit draft" : `New ${noun}`} back={buying ? "/purchase" : "/invoices"}
      bottom={(
        <View style={{ padding: 12, gap: 8, borderTopWidth: 1, borderTopColor: t.line, backgroundColor: t.surface }}>
          {error ? <Note bad>{error}</Note> : null}
          <View style={{ flexDirection: "row", alignItems: "center", gap: 12 }}>
            <View style={{ minWidth: 96 }}>
              <Txt size={12} tone={t.muted}>{count} item{count === 1 ? "" : "s"}</Txt>
              <Txt size={20} weight="700">{rupees(calc.total)}</Txt>
            </View>
            <View style={{ flex: 1 }}><Button label={label} onPress={() => void confirm()} busy={busy} disabled={!cart.party || live.length === 0} /></View>
          </View>
        </View>
      )}>
      {opening ? <Note>Opening...</Note> : null}
      {!buying && !cart.editId && !cart.draftId ? <Chips value={cart.kind} onChange={setKind} items={[{ value: "invoice", label: "Invoice" }, { value: "quotation", label: "Quote" }, { value: "order", label: "Order" }]} /> : null}
      {cart.kind === "invoice" && !cart.draftId && !fixing ? <Seg value={cart.retail ? "b2c" : "b2b"} onChange={(v) => void walkIn(v === "b2c")} items={[{ value: "b2b", label: "B2B  (customer)" }, { value: "b2c", label: "B2C  (walk-in)" }]} /> : null}
      {cart.retail && cart.kind === "invoice" ? (
        <Card><Txt size={15} weight="700">{cart.party?.name ?? "Walk-in customer"}</Txt><Txt size={12} tone={t.muted}>Retail sale to a walk-in customer. Money is taken at the counter.</Txt></Card>
      ) : <PartyDropdown kind={buying ? "vendor" : "customer"} value={cart.party} onChange={(p) => { setParty(p as PickedParty | null); }} extra={partyExtra} />}
      {taxWarn ? <Note bad>{taxWarn}</Note> : null}
      {overCredit > 0 ? <Note bad>{`This bill takes ${cart.party?.name ?? "the customer"} ${rupees(overCredit)} over the credit limit of ${rupees(ctx?.creditLimit ?? 0)}.`}</Note> : null}

      <Card title="Items">
        {lines.length === 0 ? <Note>Add products one by one, or a whole bundle.</Note> : null}
        {rows.packs.map((r, i) => { const c = docCalc(r.parts, { intra, billDisc }); return <BundleLine key={`${r.b.id}${i}`} row={r} first={i === 0} buying={buying} amount={c.subtotal} amountSub={ch ? "No tax" : `+ GST ${rupees(c.tax)}`} onOpen={() => setInPack(i)} onCount={(n) => setBundleCount(i, n)} />; })}
        {rows.loose.map(({ line: l, inside }, i) => <LineRow key={l.variantId} l={l} inside={inside} first={i === 0 && !rows.packs.length} buying={buying} intra={intra} billDisc={billDisc} onEdit={() => setEdit(l.variantId)} ch={ch} />)}
        <View style={{ flexDirection: "row", gap: 10 }}>
          <View style={{ flex: 1 }}><Button kind={lines.length ? "ghost" : "primary"} icon="plus" label="Products" onPress={() => go("/item-picker")} /></View>
          <View style={{ flex: 1 }}><Button kind="ghost" icon="layers" label="Bundles" onPress={() => setPacks(true)} /></View>
        </View>
      </Card>
      <BundleLineSheet row={inPack == null ? null : rows.packs[inPack] ?? null} buying={buying} onPatch={patchLines} onRemove={() => setBundleCount(inPack ?? 0, 0)} onClose={() => setInPack(null)} />
      <BundleSheet visible={packs} partyId={cart.party?.id} purchase={buying} onClose={() => setPacks(false)} onAdd={addBundles} />

      <Fold title="Discount" summary={billDisc > 0 ? (cart.billDiscMode === "pct" ? `${cart.billDisc}% off the bill` : `${rupees(Number(cart.billDisc.replace(/,/g, "")) || 0)} off the bill`) : "None"}>
        <Seg value={cart.billDiscMode} onChange={(v) => patchCart({ billDiscMode: v })} items={[{ value: "pct", label: "Percent %" }, { value: "amt", label: "Rupees" }]} />
        <Field label={cart.billDiscMode === "pct" ? "Bill discount (%)" : "Bill discount (Rs)"} value={cart.billDisc} onChangeText={(v) => patchCart({ billDisc: v })} keyboardType="decimal-pad" placeholder="0" />
        <Note>Line discounts are set by tapping a line. The bill discount is spread over all lines.</Note>
      </Fold>

      {!doc ? (
        <Fold title="Charges, TCS and tax type" summary={[cart.charges.length ? `${cart.charges.length} charge${cart.charges.length > 1 ? "s" : ""}` : "", tcs ? `TCS ${tcs}%` : "", cart.supplyType !== "regular" && !buying ? SUPPLY_TYPES[cart.supplyType] ?? "" : "", cart.rcm ? "Reverse charge" : ""].filter(Boolean).join(" · ") || "Freight, packing, TCS (optional)"} open={cart.charges.length > 0}>
          {cart.charges.map((c, i) => (
            <View key={i} style={{ gap: 8, borderBottomWidth: 1, borderBottomColor: t.line, paddingBottom: 12 }}>
              <Field label="Charge name" value={c.label} onChangeText={(v) => patchCart({ charges: cart.charges.map((x, j) => (j === i ? { ...x, label: v } : x)) })} autoCapitalize="words" />
              <Field label="Amount (Rs)" value={c.amount} onChangeText={(v) => patchCart({ charges: cart.charges.map((x, j) => (j === i ? { ...x, amount: v } : x)) })} keyboardType="decimal-pad" />
              <Field label="SAC (optional)" value={c.sac ?? ""} onChangeText={(v) => patchCart({ charges: cart.charges.map((x, j) => (j === i ? { ...x, sac: v.replace(/\D/g, "").slice(0, 8) } : x)) })} keyboardType="number-pad" placeholder="9965" />
              <Pick label="GST on this charge" value={String(c.taxPct)} onChange={(v) => patchCart({ charges: cart.charges.map((x, j) => (j === i ? { ...x, taxPct: Number(v) } : x)) })} options={(GST_SLABS as readonly number[]).map((x) => ({ value: String(x), label: `${x}%` }))} />
              <Button kind="ghost" label="Remove this charge" onPress={() => patchCart({ charges: cart.charges.filter((_, j) => j !== i) })} />
            </View>
          ))}
          <Button kind="ghost" label="Add freight or other charge" onPress={() => patchCart({ charges: [...cart.charges, { label: cart.charges.length ? "" : "Freight", amount: "", taxPct: 18 }] })} />
          <Field label="TCS (%)" value={cart.tcsPct} onChangeText={(v) => patchCart({ tcsPct: v })} keyboardType="decimal-pad" placeholder="0" />
          {buying ? (
            <View style={{ gap: 6 }}><Txt size={13} weight="600" tone={t.muted}>Reverse charge (GST payable by you)</Txt><Chips value={cart.rcm ? "yes" : "no"} onChange={(v) => patchCart({ rcm: v === "yes" })} items={[{ value: "no", label: "No" }, { value: "yes", label: "Yes" }]} /></View>
          ) : cart.kind === "invoice" ? (
            <Pick label="Type of supply" value={cart.supplyType} onChange={(v) => patchCart({ supplyType: v })} options={Object.entries(SUPPLY_TYPES).map(([v, l]) => ({ value: v, label: l }))} />
          ) : null}
        </Fold>
      ) : null}

      <Card title="Total">
        <TotalLine label="Items" value={rupees(calc.gross)} />
        {calc.discount > 0 ? <TotalLine label="Discount" value={`-${rupees(calc.discount)}`} tone={t.receive.text} /> : null}
        <TotalLine label={chargeRows.length ? "Taxable value (with charges)" : "Taxable value"} value={rupees(calc.subtotal)} />
        {!ch && calc.rows.filter((r) => r.rate > 0).map((r) => (
          <TotalLine key={r.rate} sub label={`GST ${r.rate}% on ${rupees(r.taxable)}`} value={rupees(r.tax)} />
        ))}
        {ch ? <TotalLine label="CH bill, no tax" value="" /> : intra ? <><TotalLine label="CGST" value={rupees(calc.cgst)} /><TotalLine label="SGST" value={rupees(calc.sgst)} /></> : <TotalLine label="IGST" value={rupees(calc.igst)} />}
        {calc.cess > 0 ? <TotalLine label="Cess" value={rupees(calc.cess)} /> : null}
        {calc.tcs > 0 ? <TotalLine label={`TCS ${tcs}%`} value={rupees(calc.tcs)} /> : null}
        {calc.roundOff !== 0 ? <TotalLine label="Round off" value={`${calc.roundOff < 0 ? "-" : ""}${rupees(Math.abs(calc.roundOff)).replace("-", "")}`} /> : null}
        <TotalLine label={share > 0 ? "GST bill total" : "Total"} value={rupees(calc.total)} big />
        {share > 0 ? <TotalLine label={`CH bill (${share}%, no tax)`} value={rupees(calc.chTotal)} /> : null}
        {cart.kind === "invoice" ? <TotalLine label={`Due ${shortDate(cartDue(cart), true)}`} value={cart.termsDays && cart.termsDays !== "0" ? `${cart.termsDays} days` : "Cash"} sub /> : null}
      </Card>

      {access.ch && !buying && !fixing ? (
        <Card title="Cash book (CH)">
          {cart.kind === "invoice" ? <Toggle label="Bill this fully in the CH book" hint="No tax is charged" value={cart.chBook} onChange={(v) => patchCart({ chBook: v, ...(v ? { chPercent: "" } : {}) })} /> : null}
          {!ch ? <Field label="Share to CH (%)" value={cart.chPercent} onChangeText={(v) => patchCart({ chPercent: v.replace(/[^\d.]/g, "") })} keyboardType="decimal-pad" placeholder="0" /> : null}
        </Card>
      ) : null}

      {fixing ? <PaidStays saved={saved} total={calc.total} buying={buying} /> : null}
      {!doc && !fixing ? (
        <Card title={buying ? "Paid now" : "Received now"}>
          <Chips value={cart.recv === "full" ? "full" : cart.recv === "" ? "none" : "part"} onChange={(v) => patchCart({ ...(v !== "part" ? { more: [] } : {}), recv: v === "full" ? "full" : v === "none" ? "" : cart.recv === "full" || cart.recv === "" ? String(Math.round(calc.total / 2)) : cart.recv })} items={[{ value: "none", label: "Not yet" }, { value: "part", label: "Part" }, { value: "full", label: "Full amount" }]} />
          {cart.recv !== "" && cart.recv !== "full" ? <Field label="Amount" value={cart.recv} onChangeText={(v) => patchCart({ recv: v })} keyboardType="decimal-pad" /> : null}
          {cart.recv !== "" ? <Chips value={cart.recvMode} onChange={(v) => patchCart({ recvMode: v })} items={[{ value: "cash", label: "Cash" }, { value: "upi", label: "UPI" }, { value: "bank", label: "Bank" }, { value: "cheque", label: "Cheque" }, { value: "card", label: "Card" }]} /> : null}
          {cart.recv !== "" ? cart.more.map((m, i) => (
            <View key={i} style={{ gap: 8, borderTopWidth: 1, borderTopColor: t.line, paddingTop: 10 }}>
              <Field label={`Payment ${i + 2} amount`} value={m.amount} onChangeText={(v) => patchCart({ more: cart.more.map((x, j) => (j === i ? { ...x, amount: v.replace(/[^\d.]/g, "") } : x)) })} keyboardType="decimal-pad" placeholder="0" />
              <Chips value={m.mode} onChange={(v) => patchCart({ more: cart.more.map((x, j) => (j === i ? { ...x, mode: v } : x)) })} items={PAY} />
              <Button kind="ghost" label={`Remove payment ${i + 2}`} onPress={() => patchCart({ more: cart.more.filter((_, j) => j !== i) })} />
            </View>
          )) : null}
          {recvAmt > 0 && cart.recv !== "full" && cart.more.length < 4 && paidNow < calc.total ? <Button kind="ghost" label="Add another payment" onPress={() => patchCart({ more: [...cart.more, { mode: PAY.find((x) => x.value !== cart.recvMode && !cart.more.some((m) => m.mode === x.value))?.value ?? "cash", amount: String(r2(calc.total - paidNow)) }] })} /> : null}
          {recvAmt > 0 && paidNow < calc.total ? <Note>{rupees(calc.total - paidNow)} stays as balance on this bill.</Note> : null}
          {paidNow > calc.total + 0.005 ? <Note bad>{`${rupees(paidNow - calc.total)} more than the bill.`}</Note> : null}
        </Card>
      ) : null}

      <Fold title="Terms and dates" summary={cart.kind === "invoice" ? `${shortDate(getDate(), true)} · ${cart.termsDays && cart.termsDays !== "0" ? `${cart.termsDays} days` : "cash"}` : shortDate(getDate(), true)}>
        <DateInput label="Date" value={getDate()} onChange={(v) => patchCart({ date: v })} from={todayIso()} quick={[{ label: "Today", days: 0 }, { label: "Yesterday", days: -1 }]} />
        {buying ? (
          <DateInput label="Due date" value={cart.dueDate} onChange={(v) => patchCart({ dueDate: v })} from={getDate()} quick={[{ label: "On date", days: 0 }, { label: "15 days", days: 15 }, { label: "30 days", days: 30 }, { label: "60 days", days: 60 }]} />
        ) : cart.kind === "quotation" ? (
          <DateInput label="Valid till" value={cart.validTill || plusDays(getDate(), 7)} onChange={(v) => patchCart({ validTill: v })} from={getDate()} quick={[{ label: "7 days", days: 7 }, { label: "15 days", days: 15 }, { label: "30 days", days: 30 }]} />
        ) : (
          <>
            <Chips value={cart.termsDays} onChange={(v) => patchCart({ termsDays: v })} items={uniqueDays(lk.data?.terms ?? [], cart.termsDays)} />
            <Field label="Credit days" value={cart.termsDays} onChangeText={(v) => patchCart({ termsDays: v.replace(/\D/g, "").slice(0, 3) })} keyboardType="number-pad" />
            <Note>{`Due date: ${shortDate(cartDue(cart), true)}`}</Note>
          </>
        )}
        {buying ? <Field label="Vendor bill no. (optional)" value={cart.vendorBillNo} onChangeText={setVendorBillNo} /> : null}
        {!doc && (lk.data?.godowns.length ?? 0) > 1 ? <Pick label={buying ? "Receive into" : "Send from"} value={cart.godownId} onChange={(v) => patchCart({ godownId: v })} options={(lk.data?.godowns ?? []).map((g) => ({ value: g.id, label: g.name }))} /> : null}
        <Pick label="Place of supply" value={cart.place} onChange={(v) => patchCart({ place: v })} options={STATE_OPTS} allowEmpty emptyLabel="Same state as my company" hint={`${intra ? "CGST + SGST" : "IGST"} is charged.`} />
        {!buying && cart.party && !cart.retail ? <DeliverTo ctx={ctx} value={cart.shipTo} onChange={(shipTo) => patchCart({ shipTo })} /> : null}
      </Fold>

      {!buying ? (
        <Fold title="Agent and transport" summary={[cart.agentName && `Agent ${cart.agentName}`, cart.transporterName && cart.transporterName, cart.lrNo && `LR ${cart.lrNo}`].filter(Boolean).join(" · ") || "Optional"}>
          <Pick label="Agent" value={cart.agentId} onChange={(v) => { const a = lk.data?.agents.find((x) => x.id === v); patchCart({ agentId: v, agentName: a?.name ?? "", agentPct: v && v === ctx?.agentId ? ctx.agentCommissionPct : v ? (a as { commissionRate?: number } | undefined)?.commissionRate ?? null : null }); }}
            options={(lk.data?.agents ?? []).map((a) => ({ value: a.id, label: a.name }))} allowEmpty emptyLabel="Direct (no agent)" hint={cart.agentId && cart.agentPct ? `Commission ${cart.agentPct}% = ${rupees(Math.round((calc.subtotal * cart.agentPct) / 100))}` : undefined} />
          {cart.agentId ? <Field label="Commission % on this bill" value={pctText ?? (cart.agentPct == null ? "" : String(cart.agentPct))} onChangeText={(v) => { const x = v.replace(/[^\d.]/g, ""); setPctText(x); patchCart({ agentPct: Math.min(100, Math.max(0, Number(x) || 0)) }); }} onBlur={() => setPctText(null)} keyboardType="decimal-pad" placeholder="0" /> : null}
          {doc ? null : (
            <>
              <Pick label="Transporter" value={cart.transporterId} onChange={(v) => patchCart({ transporterId: v, transporterName: lk.data?.transporters.find((x) => x.id === v)?.name ?? "" })} options={(lk.data?.transporters ?? []).map((a) => ({ value: a.id, label: a.name }))} allowEmpty emptyLabel="No transporter" />
              <Field label="LR number" value={cart.lrNo} onChangeText={(v) => patchCart({ lrNo: v })} autoCapitalize="characters" />
              {fixing ? <Note>To change the vehicle, bales or freight, use Dispatch details on the bill page.</Note> : <>
              <Field label="Vehicle number" value={cart.vehicleNo} onChangeText={(v) => patchCart({ vehicleNo: v.toUpperCase() })} autoCapitalize="characters" />
              <Field label="Bales" value={cart.bales} onChangeText={(v) => patchCart({ bales: v.replace(/\D/g, "") })} keyboardType="number-pad" />
              <View style={{ gap: 6 }}><Txt size={13} weight="600" tone={t.muted}>Freight</Txt><Chips value={cart.freightTerms} onChange={(v) => patchCart({ freightTerms: v })} items={FREIGHT} /></View>
              <Note>The e-way bill is made from the invoice page after you confirm.</Note></>}
            </>
          )}
        </Fold>
      ) : null}

      <Field label="Note on the document (optional)" value={cart.note} onChangeText={setNote} autoCapitalize="sentences" multiline />
      {!doc && !fixing ? <Button kind="ghost" label="Save as draft" onPress={() => void saveDraft()} disabled={!cart.party || busy} /> : null}

      {sheet}
      <LineSheet l={editing?.line ?? null} inside={editing?.inside ?? 0} buying={buying} intra={intra} billDisc={billDisc} onClose={() => setEdit(null)} />
    </Screen>
  );
}

function uniqueDays(terms: { name: string; days: number }[], cur: string): { value: string; label: string }[] {
  const base = terms.length ? terms : [{ name: "Cash", days: 0 }, { name: "15 days", days: 15 }, { name: "30 days", days: 30 }, { name: "60 days", days: 60 }];
  const seen = new Set<string>();
  const out = base.filter((x) => (seen.has(String(x.days)) ? false : (seen.add(String(x.days)), true))).map((x) => ({ value: String(x.days), label: x.days === 0 ? "Cash" : x.name }));
  return seen.has(cur) || cur === "" ? out : [...out, { value: cur, label: `${cur} days` }];
}

/** Take an item off the bill; what is inside a bundle stays with its bundle. */
const dropLoose = (l: CartLine, inside: number) => (inside ? patchLine(l.variantId, { qty: inside }) : removeLine(l.variantId));

/** One line on the bill: name, price, inline quantity stepper and amount. Tap the name to edit price, GST and discount. */
function LineRow({ l, inside, first, buying, intra, billDisc, onEdit, ch }: { ch: boolean; l: CartLine; /** How much of this item is inside bundles, which have their own rows. */ inside: number; first: boolean; buying: boolean; intra: boolean; billDisc: number; onEdit: () => void }) {
  const c = docCalc([l], { intra, billDisc });
  const over = !buying && l.stock != null && l.qty + inside > l.stock;
  return (
    <View style={{ borderTopWidth: first ? 0 : 1, borderTopColor: t.line, paddingTop: first ? 0 : 10, gap: 8 }}>
      <View style={{ flexDirection: "row", alignItems: "flex-start", gap: 8 }}>
        <Pressable accessibilityRole="button" accessibilityLabel={`Edit ${l.label}`} onPress={onEdit} style={{ flex: 1, minHeight: 44, justifyContent: "center", gap: 2 }}>
          <Txt size={15} weight="700">{l.name || l.label}</Txt>
          <Txt size={12} tone={t.muted}>{[l.colour, l.size, l.designNo].filter(Boolean).join(" · ")}</Txt>
          <Txt size={13} tone={t.muted}>{`${rupees(l.rate)}${l.unit ? ` / ${l.unit}` : ""}${l.discPct ? ` · ${l.discPct}% off` : ""}${ch ? "" : ` · GST ${c.rows[0]?.rate ?? l.taxPct}%${l.cessPct ? ` + cess ${l.cessPct}%` : ""}`}`}</Txt>
          {over ? <Txt size={12} tone={t.alert}>{`Only ${inr(l.stock ?? 0)} in stock`}</Txt> : null}
        </Pressable>
        <Pressable accessibilityLabel={`Remove ${l.label}`} accessibilityRole="button" onPress={() => dropLoose(l, inside)} style={{ width: 44, height: 44, alignItems: "center", justifyContent: "center", marginRight: -8 }}><Ico n="close" size={18} color={t.muted} /></Pressable>
      </View>
      <View style={{ flexDirection: "row", alignItems: "center", justifyContent: "space-between" }}>
        <Qty value={l.qty} onChange={(n) => patchLine(l.variantId, { qty: roundQty(n + inside) })} />
        <View style={{ alignItems: "flex-end" }}>
          <Txt size={16} weight="700">{rupees(c.subtotal)}</Txt>
          <Txt size={11} tone={t.muted}>{ch ? "No tax" : `+ GST ${rupees(c.tax)}`}</Txt>
        </View>
      </View>
    </View>
  );
}

/** Tap a line: change quantity, price, GST rate and discount. Removing is its own button, never a tap on the line. */
function LineSheet({ l, inside, buying, intra, billDisc, onClose }: { l: CartLine | null; inside: number; buying: boolean; intra: boolean; billDisc: number; onClose: () => void }) {
  const [rate, setRate] = useState("");
  const [disc, setDisc] = useState(""), [cess, setCess] = useState("");
  const id = l?.variantId;
  useEffect(() => { if (l) { setRate(String(l.rate)); setDisc(l.discPct ? String(l.discPct) : ""); setCess(l.cessPct ? String(l.cessPct) : ""); } }, [id]);
  const push = (r: string, d: string) => { const rn = Number(r), dn = Number(d); if (l) patchLine(l.variantId, { ...(r !== "" && Number.isFinite(rn) && rn >= 0 ? { rate: rn } : {}), discPct: Number.isFinite(dn) ? Math.min(100, Math.max(0, dn)) : 0 }); };
  const c = l ? docCalc([l], { intra, billDisc }) : null;
  const slabs = (GST_SLABS as readonly number[]).map((s) => ({ value: String(s), label: `${s}%` }));
  return (
    <Sheet visible={!!l} title={l?.name || l?.label} onClose={onClose} footer={<Button label="Done" onPress={onClose} />}>
      {l && c ? (
        <>
          <Txt size={12} tone={t.muted}>{[l.colour, l.size, l.designNo].filter(Boolean).join(" · ")}</Txt>
          <View style={{ gap: 6 }}><Txt size={13} weight="600" tone={t.muted}>Quantity{l.unit ? ` (${l.unit})` : ""}</Txt><Qty value={l.qty} onChange={(n) => patchLine(l.variantId, { qty: roundQty(n + inside) })} /></View>
          <Field label={buying ? "Cost per unit (Rs)" : "Price per unit (Rs)"} value={rate} onChangeText={(v) => { setRate(v); push(v, disc); }} keyboardType="decimal-pad" />
          {<Field label="Discount on this line (%)" value={disc} onChangeText={(v) => { setDisc(v); push(rate, v); }} keyboardType="decimal-pad" placeholder="0" />}
          <Pick label="GST rate" value={String(l.taxPct)} onChange={(v) => patchLine(l.variantId, { taxPct: Number(v) })} options={slabs} />
          <Field label="Cess % (only if it applies)" value={cess} onChangeText={(v) => { setCess(v); patchLine(l.variantId, { cessPct: Math.min(100, Math.max(0, Number(v) || 0)) }); }} keyboardType="decimal-pad" placeholder="0" />
          <View style={{ backgroundColor: t.bg, borderRadius: 14, padding: 12, gap: 2 }}>
            <TotalLine sub label="Value" value={rupees(c.subtotal)} />
            <TotalLine sub label={intra ? `CGST ${l.taxPct / 2}% + SGST ${l.taxPct / 2}%` : `IGST ${l.taxPct}%`} value={rupees(c.tax)} />
            {c.cess > 0 ? <TotalLine sub label={`Cess ${l.cessPct}%`} value={rupees(c.cess)} /> : null}
            <TotalLine label="Line total" value={rupees(c.subtotal + c.tax + c.cess)} />
          </View>
          <Button kind="danger" label="Remove this item" onPress={() => { dropLoose(l, inside); onClose(); }} />
        </>
      ) : null}
    </Sheet>
  );
}
