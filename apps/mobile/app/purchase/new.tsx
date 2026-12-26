import { useEffect, useMemo, useRef, useState } from "react";
import { Switch, View } from "react-native";
import { router, useLocalSearchParams, type Href } from "expo-router";
import { GST_SLABS, fitBundles, roundQty, type DocBundle, type PurchaseOrder, type PurchaseOrderItem, type Company, type DraftInfo, type PartyContext, type PartyListItem, type SalesDoc, type SalesItem } from "@dhagabook/shared";
import { api, idemKey } from "../../lib/client";
import { mergeBundles, moveBundle, type AddedBundles } from "../../lib/doc-bundle-logic";
import { BundleSheet } from "../../lib/doc-bundles";
import { friendlyError } from "../../lib/errors";
import { useLoad } from "../../lib/hooks";
import { rupees, todayIso } from "../../lib/format";
import { PartyPicker, type PickedParty } from "../../lib/party-picker";
import { billCalc, billDiscPct, daysBetween, dueFrom, sameState, type Charge, type PLine } from "../../lib/purchase-calc";
import { ItemPicker, LinesEditor, lineFromItem } from "../../lib/purchase-lines";
import { PaidStays, savedBill, type SavedBill } from "../../lib/bill-edit";
import { useUnsaved } from "../../lib/unsaved";
import { DateBox, DateField, Select } from "../../lib/ui-forms";
import { Button, Card, Chips, Field, Note, Screen, Txt, t } from "../../lib/ui";

const num = (s: string) => { const n = Number(s.replace(/,/g, "")); return Number.isFinite(n) ? n : 0; };

/** An extra charge as it is typed. */
interface ChargeText { label: string; sac: string; amount: string; taxPct: number }

/** New vendor bill (or open a saved draft with ?draft=ID, copy a bill with ?copy=ID, or correct a saved one with ?edit=ID). Same fields and payload as web. */
export default function NewVendorBill() {
  const p = useLocalSearchParams<{ draft?: string; copy?: string; edit?: string; partyId?: string }>();
  const today = todayIso();
  const [vendor, setVendor] = useState<PickedParty | null>(null);
  const [lines, setLines] = useState<PLine[]>([]);
  const [billNo, setBillNo] = useState("");
  const [date, setDate] = useState(today);
  const [terms, setTerms] = useState("0");
  const [due, setDue] = useState(today);
  const [godownId, setGodownId] = useState("");
  const [discMode, setDiscMode] = useState<"pct" | "amt">("pct");
  const [discVal, setDiscVal] = useState("");
  const [note, setNote] = useState("");
  const [more, setMore] = useState(false);
  const [extras, setExtras] = useState<ChargeText[]>([]), [packs, setPacks] = useState<DocBundle[]>([]), [packing, setPacking] = useState(false), [poId, setPoId] = useState("");
  const setExtra = (i: number, p: Partial<ChargeText>) => setExtras((o) => o.map((x, k) => (k === i ? { ...x, ...p } : x)));
  const [tcs, setTcs] = useState("");
  const [rcm, setRcm] = useState(false);
  const [transporterId, setTransporterId] = useState("");
  const [lr, setLr] = useState("");
  const [picker, setPicker] = useState(false);
  const [busy, setBusy] = useState("");
  const [error, setError] = useState("");
  const key = useRef(idemKey());
  const draftId = p.draft, editId = p.edit;
  const [saved, setSaved] = useState<SavedBill | null>(null), opened = useRef("");

  const godowns = useLoad(() => api.get<{ id: string; name: string }[]>("/masters/godowns"));
  const company = useLoad(() => api.get<Company>("/company"));
  const transporters = useLoad(() => api.get<{ items: PartyListItem[] }>("/parties", { kind: "transporter", limit: 50 }).then((r) => r.items).catch(() => [] as PartyListItem[]));
  const ctx = useLoad(() => (vendor ? api.get<PartyContext>("/purchase/party-context", { partyId: vendor.id }) : Promise.resolve(null)), [vendor?.id]);
  useEffect(() => { if (!godownId && godowns.data?.[0]) setGodownId(godowns.data[0].id); }, [godowns.data, godownId]);

  // The vendor's usual credit days fill the due date; changing either keeps the other in step.
  const userDue = useRef(false);
  useEffect(() => { if (ctx.data && !userDue.current && !draftId && !editId) { setTerms(String(ctx.data.creditDays)); setDue(dueFrom(date, ctx.data.creditDays)); } }, [ctx.data?.id]);

  // Load a draft or a bill to copy.
  useEffect(() => {
    const id = p.draft ?? p.copy ?? p.edit;
    if (!id) return;
    void (async () => {
      try {
        const names = (ls: { variantId: string }[]) => (ls.length ? api.get<SalesItem[]>("/sales/items", { q: "", purchase: 1, ids: ls.map((l) => l.variantId).join(",") }).catch(() => [] as SalesItem[]) : Promise.resolve([] as SalesItem[]));
        const hyd = (items: SalesItem[], ls: { variantId: string; qty: number; rate: number; taxPct: number; discPct?: number; cessPct?: number }[]): PLine[] => ls.map((l) => {
          const f = items.find((x) => x.variantId === l.variantId);
          return { variantId: l.variantId, label: f?.label ?? "Item", designNo: f?.designNo ?? "", name: f?.name ?? "Item", colour: f?.colour ?? "", size: f?.size ?? "", sku: f?.sku ?? "", unit: f?.unit ?? "", qty: l.qty, rate: l.rate, taxPct: l.taxPct, discPct: l.discPct ?? 0, cessPct: l.cessPct ?? 0 };
        });
        if (p.draft) {
          const d = await api.get<DraftInfo>(`/purchase/drafts/${p.draft}`), items = await names(d.lines);
          userDue.current = true;
          setVendor({ id: d.partyId, name: d.partyName }); setDate(d.date ?? today); setNote(d.note); setBillNo(d.vendorBillNo); if (d.godownId) setGodownId(d.godownId);
          setTerms(String(d.termsDays ?? 0)); setDue(dueFrom(d.date ?? today, d.termsDays ?? 0)); setLines(hyd(items, d.lines)); setTcs(d.tcsPct ? String(d.tcsPct) : "");
          if (d.charges?.length) { setExtras(d.charges.map((c) => ({ label: c.label, sac: c.sac, amount: String(c.amount), taxPct: c.taxPct }))); setMore(true); }
          setPacks(d.bundles ?? []); setPoId(d.purchaseOrderId ?? "");
          setTransporterId(d.transporterId ?? ""); setLr(d.lrNo ?? ""); setRcm(!!d.reverseCharge);
        } else {
          const d = await api.get<SalesDoc>(`/purchase/docs/${p.edit ?? p.copy}`), items = await names(d.lines);
          if (p.edit) {
            userDue.current = true; setSaved(savedBill(d)); setDate(d.date); setBillNo(d.vendorBillNo); if (d.godownId) setGodownId(d.godownId);
            const days = d.dueDate ? daysBetween(d.date, d.dueDate) : d.termsDays ?? 0; setTerms(String(days)); setDue(dueFrom(d.date, days)); setTcs(d.tcsPct ? String(d.tcsPct) : "");
            if (d.charges.length) setExtras(d.charges.map((c) => ({ label: c.label, sac: c.sac, amount: String(c.amount), taxPct: c.taxPct })));
            setTransporterId(d.transporterId ?? ""); setLr(d.lrNo ?? ""); setRcm(!!d.reverseCharge); setMore(!!(d.charges.length || d.tcsPct || d.reverseCharge || d.transporterId || d.lrNo));
          }
          setVendor({ id: d.partyId, name: d.partyName }); setNote(d.note); setLines(hyd(items, d.lines)); setPacks(d.bundles ?? []);
        }
      } catch (x) { setError(friendlyError(x)); }
    })();
  }, [p.draft, p.copy, p.edit]);
  useEffect(() => { if (p.partyId && !vendor) void api.get<{ id: string; name: string; phone?: string }>(`/parties/${p.partyId}`).then((d) => setVendor({ id: d.id, name: d.name, phone: d.phone }), () => undefined); }, [p.partyId]);

  /** The place of supply already on the bill stays while its vendor does. */
  const keptPlace = saved && saved.partyId === vendor?.id ? saved.placeOfSupply : null;
  const intra = sameState(keptPlace ?? ctx.data?.stateCode ?? (ctx.data?.gstin ? ctx.data.gstin.slice(0, 2) : null), company.data?.gstin);
  const bd = billDiscPct(lines, discMode, num(discVal));
  const charges: Charge[] = extras.map((c) => ({ label: c.label.trim(), sac: c.sac, amount: num(c.amount), taxPct: c.taxPct })).filter((c) => c.label && c.amount > 0);
  const calc = useMemo(() => billCalc(lines, { intra, billDisc: bd, tcsPct: num(tcs), charges }), [lines, intra, bd, tcs, extras]);
  const held = fitBundles(packs, lines);

  // Open purchase orders of this vendor: choosing one brings the goods not billed yet, and they are not taken into stock again.
  const pos = useLoad(() => (vendor ? api.get<{ items: PurchaseOrderItem[] }>("/purchase/orders", { partyId: vendor.id, limit: 50 }).then((r) => r.items.filter((o) => o.status === "sent" || o.status === "part_received")).catch(() => [] as PurchaseOrderItem[]) : Promise.resolve([] as PurchaseOrderItem[])), [vendor?.id]);
  async function pickPo(id: string) {
    setPoId(id); if (!id) return;
    setError("");
    try {
      const po = await api.get<PurchaseOrder>(`/purchase/orders/${id}`);
      setLines(po.lines.filter((l) => l.qty > l.billedQty).map((l) => ({ variantId: l.variantId, label: l.label, designNo: "", name: l.label, colour: "", size: "", sku: l.sku, unit: l.unit, qty: roundQty(l.qty - l.billedQty), rate: l.rate, taxPct: l.taxPct, discPct: 0, cessPct: 0 })));
      setPacks([]); if (po.godownId) setGodownId(po.godownId);
    } catch (x) { setPoId(""); setError(friendlyError(x)); }
  }
  const addPacks = (r: AddedBundles) => {
    setLines((ls) => r.items.reduce((a, { item, qty }) => (a.some((l) => l.variantId === item.variantId) ? a.map((l) => (l.variantId === item.variantId ? { ...l, qty: roundQty(l.qty + qty) } : l)) : [...a, lineFromItem(item, qty)]), ls));
    setPacks(mergeBundles(held, r.bundles));
  };
  const countPack = (i: number, n: number) => { const b = held[i]; if (!b) return; setLines((ls) => moveBundle(ls, b, n)); setPacks(n > 0 ? held.map((x, k) => (k === i ? { ...x, count: n } : x)) : held.filter((_, k) => k !== i)); };

  const onSet = (i: SalesItem, qty: number) => setLines((ls) => (qty <= 0 ? ls.filter((l) => l.variantId !== i.variantId) : ls.some((l) => l.variantId === i.variantId) ? ls.map((l) => (l.variantId === i.variantId ? { ...l, qty } : l)) : [...ls, lineFromItem(i, qty)]));

  const body = () => ({
    partyId: vendor!.id, date, note: note.trim(), book: "gst" as const, chPercent: 0, godownId: godownId || undefined,
    lines: lines.map((l) => ({ variantId: l.variantId, qty: l.qty, rate: l.rate, taxPct: l.taxPct, discPct: Math.min(99.99, Math.max(0, +((100 - ((100 - l.discPct) * (100 - bd)) / 100).toFixed(2)))), cessPct: l.cessPct })),
    bundles: held, charges: charges.map((c) => ({ ...c, sac: c.sac ?? "" })), tcsPct: num(tcs),
    agentId: null, termsDays: daysBetween(date, due), placeOfSupply: null, transporterId: transporterId || null, lrNo: lr.trim(),
    ...(rcm ? { reverseCharge: true } : {}), vendorBillNo: billNo.trim(), purchaseOrderId: poId || null,
  });
  // What is on the screen, compared with the bill as it was opened: going back with changes asks first.
  const sig = JSON.stringify([vendor?.id, lines.map((l) => [l.variantId, l.qty, l.rate, l.taxPct, l.discPct, l.cessPct]), billNo, date, due, note, extras, tcs, rcm, transporterId, lr, discVal]);
  useEffect(() => { if (saved && !opened.current && vendor && lines.length) opened.current = sig; }, [saved, sig]);
  const { leave, sheet } = useUnsaved(!!saved && !!opened.current && sig !== opened.current);
  const need = () => (!vendor ? "Choose the vendor first." : lines.length === 0 ? "Add at least one item." : !godownId ? "Choose the godown." : null);

  async function save(after: "view" | "pay") {
    const m = need(); if (m) return setError(m);
    setBusy(after); setError("");
    try {
      if (editId) {
        const b: Record<string, unknown> = body(); delete b.placeOfSupply; delete b.purchaseOrderId; // left out: the server keeps the place while the vendor stays
        const d = await api.put<SalesDoc>(`/purchase/bills/${editId}`, b);
        return leave(() => router.dismissTo(`/purchase/${d.id}?changed=1` as Href));
      }
      if (draftId) await api.put(`/purchase/drafts/${draftId}`, { ...body(), kind: "bill" });
      const d = draftId ? await api.post<SalesDoc>(`/purchase/drafts/${draftId}/confirm`, {}, key.current) : await api.post<SalesDoc>("/purchase/bills", body(), key.current);
      router.replace((after === "pay" ? `/payment?kind=payment&partyId=${d.partyId}&againstId=${d.id}&amount=${d.total}` : `/purchase/${d.id}`) as Href);
    } catch (x) { setError(friendlyError(x)); setBusy(""); }
  }
  async function saveDraft() {
    if (!vendor) return setError("Choose the vendor first.");
    setBusy("draft"); setError("");
    try {
      const payload = { ...body(), kind: "bill", vendorBillNo: billNo.trim() };
      if (draftId) await api.put(`/purchase/drafts/${draftId}`, payload); else await api.post("/purchase/drafts", payload);
      router.replace("/purchase");
    } catch (x) { setError(friendlyError(x)); setBusy(""); }
  }

  const gstRows = intra
    ? [["CGST", calc.cgst], ["SGST", calc.sgst]] as const
    : [["IGST", calc.igst]] as const;
  return (
    <Screen title={editId ? `Edit bill${saved ? ` ${saved.number}` : ""}` : draftId ? "Edit draft bill" : "New vendor bill"} back="/purchase"
      bottom={editId ? (
        <View style={{ padding: 12, gap: 8, borderTopWidth: 1, borderTopColor: t.line, backgroundColor: t.surface }}>
          {error ? <Note bad>{error}</Note> : null}
          <View style={{ flexDirection: "row", alignItems: "center", gap: 12 }}>
            <View style={{ minWidth: 96 }}><Txt size={12} tone={t.muted}>{`${lines.length} item${lines.length === 1 ? "" : "s"}`}</Txt><Txt size={20} weight="700">{rupees(calc.total)}</Txt></View>
            <View style={{ flex: 1 }}><Button label="Save changes" onPress={() => void save("view")} busy={busy === "view"} disabled={!!busy || !saved} /></View>
          </View>
        </View>
      ) : undefined}>
      <PartyPicker kind="vendor" value={vendor} onChange={(v) => { if (v?.id !== vendor?.id) setPoId(""); setVendor(v); }} />
      {ctx.data ? <Note>{ctx.data.gstin ? `GSTIN ${ctx.data.gstin}` : "No GSTIN on file"} · You owe {rupees(Math.max(0, ctx.data.outstanding))} · {ctx.data.creditDays} credit days</Note> : null}
      <Card title="Bill details">
        <Field label="Vendor bill no." value={billNo} onChangeText={setBillNo} placeholder="Number on the vendor's bill" />
        <DateField label="Bill date" value={date} onChange={(v) => { setDate(v); setDue(dueFrom(v, num(terms))); }} quick={[0]} />
        <View style={{ flexDirection: "row", gap: 10 }}>
          <View style={{ width: 110 }}><Field label="Credit days" value={terms} keyboardType="number-pad" onChangeText={(v) => { userDue.current = true; setTerms(v); setDue(dueFrom(date, num(v))); }} /></View>
          <View style={{ flex: 1 }}><DateBox label="Due date" value={due} min={date} onChange={(v) => { userDue.current = true; setDue(v); setTerms(String(daysBetween(date, v))); }} /></View>
        </View>
        <Chips<string> value={terms} onChange={(v) => { userDue.current = true; setTerms(v); setDue(dueFrom(date, num(v))); }} items={[{ value: "0", label: "Immediate" }, { value: "15", label: "Net 15" }, { value: "30", label: "Net 30" }, { value: "45", label: "Net 45" }, { value: "60", label: "Net 60" }]} />
        {(godowns.data?.length ?? 0) > 1 ? <Select label="Goods arrive in" value={godownId} options={(godowns.data ?? []).map((g) => ({ value: g.id, label: g.name }))} onChange={setGodownId} /> : <Note>Goods arrive in {godowns.data?.[0]?.name ?? "your godown"}.</Note>}
      </Card>
      {vendor && !draftId && !editId && (pos.data?.length || poId) ? <Card title="Purchase order" sub="Choose it when these goods came against an order."><Select label="Order" value={poId} onChange={(v) => void pickPo(v)} allowEmpty emptyLabel="None" placeholder="None" options={(pos.data ?? []).map((o) => ({ value: o.id, label: o.number, sub: rupees(o.total) }))} /></Card> : null}
      <LinesEditor lines={lines} onChange={setLines} onAdd={() => setPicker(true)} withDisc amounts={calc.lineAmounts} packs={{ bundles: held, onCount: countPack, onAdd: () => setPacking(true) }} />
      <BundleSheet visible={packing} partyId={vendor?.id} purchase onClose={() => setPacking(false)} onAdd={addPacks} />
      <Card title="Discount on the bill">
        <Chips<"pct" | "amt"> value={discMode} onChange={setDiscMode} items={[{ value: "pct", label: "Percent" }, { value: "amt", label: "Amount" }]} />
        <Field label={discMode === "pct" ? "Discount %" : "Discount amount"} value={discVal} onChangeText={setDiscVal} keyboardType="decimal-pad" placeholder="0" />
      </Card>
      <Card title="More details" action={undefined}>
        {!more ? <Button kind="ghost" label="Freight, TCS, reverse charge, transporter" onPress={() => setMore(true)} /> : (
          <>
            {extras.map((c, i) => (
              <View key={i} style={{ gap: 10, borderBottomWidth: 1, borderBottomColor: t.line, paddingBottom: 12 }}>
                <Field label={`Charge ${i + 1} (freight, packing)`} value={c.label} onChangeText={(label) => setExtra(i, { label })} autoCapitalize="sentences" maxLength={80} />
                <View style={{ flexDirection: "row", gap: 10 }}>
                  <View style={{ flex: 1 }}><Field label="Charge amount" value={c.amount} onChangeText={(v) => setExtra(i, { amount: v.replace(/[^\d.]/g, "") })} keyboardType="decimal-pad" placeholder="0" /></View>
                  <View style={{ width: 90 }}><Field label="SAC" value={c.sac} onChangeText={(v) => setExtra(i, { sac: v.replace(/\D/g, "").slice(0, 8) })} keyboardType="number-pad" placeholder="9965" /></View>
                </View>
                <Txt size={13} weight="600" tone={t.muted}>GST on this charge</Txt>
                <Chips value={String(c.taxPct)} onChange={(v) => setExtra(i, { taxPct: Number(v) })} items={(GST_SLABS as readonly number[]).map((x) => ({ value: String(x), label: `${x}%` }))} />
                <Button kind="ghost" label={`Remove charge ${i + 1}`} onPress={() => setExtras(extras.filter((_, k) => k !== i))} />
              </View>
            ))}
            <Button kind="ghost" icon="plus" label="Add a charge" onPress={() => setExtras([...extras, { label: extras.length ? "" : "Freight", sac: "", amount: "", taxPct: 18 }])} />
            <Field label="TCS % (collected by the vendor)" value={tcs} onChangeText={setTcs} keyboardType="decimal-pad" placeholder="0" />
            <View style={{ flexDirection: "row", alignItems: "center", gap: 10, minHeight: 48 }}><Txt style={{ flex: 1 }}>Reverse charge (you pay the GST)</Txt><Switch value={rcm} onValueChange={setRcm} /></View>
            <Select label="Transporter" value={transporterId} options={(transporters.data ?? []).map((x) => ({ value: x.id, label: x.name, sub: x.city }))} onChange={setTransporterId} allowEmpty emptyLabel="None" placeholder="None" />
            <Field label="LR number" value={lr} onChangeText={setLr} />
          </>
        )}
      </Card>
      <Field label="Notes (optional)" value={note} onChangeText={setNote} autoCapitalize="sentences" />
      <Card title="Total">
        <Row2 l={`Items (${calc.qty})`} v={rupees(calc.subtotal)} />
        {bd > 0 ? <Row2 l="Discount included above" v={`${bd}%`} /> : null}
        {gstRows.map(([l, v]) => <Row2 key={l} l={l} v={rupees(v)} />)}
        {calc.byRate.length > 1 ? <Note>{calc.byRate.map((r) => `${r.rate}%: ${rupees(r.taxable)} taxable`).join(" · ")}</Note> : null}
        {calc.cess ? <Row2 l="Cess" v={rupees(calc.cess)} /> : null}
        {calc.tcs ? <Row2 l="TCS" v={rupees(calc.tcs)} /> : null}
        {calc.roundOff !== 0 ? <Row2 l="Round off" v={rupees(calc.roundOff)} /> : null}
        <Row2 l="Total" v={rupees(calc.total)} big />
        <Note>Due {due}{ctx.data ? "" : ""}</Note>
      </Card>
      <PaidStays saved={saved} total={calc.total} buying />
      {editId ? sheet : (
        <>
          {error ? <Note bad>{error}</Note> : null}
          <Button label="Confirm bill" onPress={() => void save("view")} busy={busy === "view"} disabled={!!busy} />
          <Button kind="ghost" label="Confirm and pay now" onPress={() => void save("pay")} busy={busy === "pay"} disabled={!!busy} />
          <Button kind="ghost" label="Save as draft" onPress={() => void saveDraft()} busy={busy === "draft"} disabled={!!busy} />
        </>
      )}
      <ItemPicker visible={picker} onClose={() => setPicker(false)} vendorId={vendor?.id} lines={lines} onSet={onSet} />
    </Screen>
  );
}

const Row2 = ({ l, v, big }: { l: string; v: string; big?: boolean }) => (
  <View style={{ flexDirection: "row", justifyContent: "space-between", alignItems: "center", minHeight: 28 }}>
    <Txt size={big ? 16 : 14} weight={big ? "700" : "400"} tone={big ? t.ink : t.muted}>{l}</Txt><Txt size={big ? 20 : 14} weight="700">{v}</Txt>
  </View>
);
