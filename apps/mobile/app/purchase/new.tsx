import { useEffect, useMemo, useRef, useState } from "react";
import { Switch, View } from "react-native";
import { router, useLocalSearchParams, type Href } from "expo-router";
import type { Company, DraftInfo, PartyContext, PartyListItem, SalesDoc, SalesItem } from "@dhagabook/shared";
import { api, idemKey } from "../../lib/client";
import { friendlyError } from "../../lib/errors";
import { useLoad } from "../../lib/hooks";
import { rupees, todayIso } from "../../lib/format";
import { PartyPicker, type PickedParty } from "../../lib/party-picker";
import { billCalc, billDiscPct, daysBetween, dueFrom, sameState, type Charge, type PLine } from "../../lib/purchase-calc";
import { ItemPicker, LinesEditor, lineFromItem } from "../../lib/purchase-lines";
import { DateField, Select } from "../../lib/ui-forms";
import { Button, Card, Chips, Field, Note, Screen, Txt, t } from "../../lib/ui";

const num = (s: string) => { const n = Number(s.replace(/,/g, "")); return Number.isFinite(n) ? n : 0; };

/** New vendor bill (or open a saved draft with ?draft=ID, or copy a bill with ?copy=ID). Same fields and payload as web. */
export default function NewVendorBill() {
  const p = useLocalSearchParams<{ draft?: string; copy?: string; partyId?: string }>();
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
  const [charge, setCharge] = useState<Charge>({ label: "", amount: 0, taxPct: 18 });
  const [tcs, setTcs] = useState("");
  const [rcm, setRcm] = useState(false);
  const [transporterId, setTransporterId] = useState("");
  const [lr, setLr] = useState("");
  const [picker, setPicker] = useState(false);
  const [busy, setBusy] = useState("");
  const [error, setError] = useState("");
  const key = useRef(idemKey());
  const draftId = p.draft;

  const godowns = useLoad(() => api.get<{ id: string; name: string }[]>("/masters/godowns"));
  const company = useLoad(() => api.get<Company>("/company"));
  const transporters = useLoad(() => api.get<{ items: PartyListItem[] }>("/parties", { kind: "transporter", limit: 50 }).then((r) => r.items).catch(() => [] as PartyListItem[]));
  const ctx = useLoad(() => (vendor ? api.get<PartyContext>("/purchase/party-context", { partyId: vendor.id }) : Promise.resolve(null)), [vendor?.id]);
  useEffect(() => { if (!godownId && godowns.data?.[0]) setGodownId(godowns.data[0].id); }, [godowns.data, godownId]);

  // The vendor's usual credit days fill the due date; changing either keeps the other in step.
  const userDue = useRef(false);
  useEffect(() => { if (ctx.data && !userDue.current && !draftId) { setTerms(String(ctx.data.creditDays)); setDue(dueFrom(date, ctx.data.creditDays)); } }, [ctx.data?.id]);

  // Load a draft or a bill to copy.
  useEffect(() => {
    const id = p.draft ?? p.copy;
    if (!id) return;
    void (async () => {
      try {
        const items = await api.get<SalesItem[]>("/sales/items", { q: "", purchase: 1 }).catch(() => [] as SalesItem[]);
        const hyd = (ls: { variantId: string; qty: number; rate: number; taxPct: number; discPct?: number; cessPct?: number }[]): PLine[] => ls.map((l) => {
          const f = items.find((x) => x.variantId === l.variantId);
          return { variantId: l.variantId, label: f?.label ?? "Item", designNo: f?.designNo ?? "", name: f?.name ?? "Item", colour: f?.colour ?? "", size: f?.size ?? "", sku: f?.sku ?? "", unit: f?.unit ?? "", qty: l.qty, rate: l.rate, taxPct: l.taxPct, discPct: l.discPct ?? 0, cessPct: l.cessPct ?? 0 };
        });
        if (p.draft) {
          const d = await api.get<DraftInfo>(`/purchase/drafts/${p.draft}`);
          userDue.current = true;
          setVendor({ id: d.partyId, name: d.partyName }); setDate(d.date ?? today); setNote(d.note); setBillNo(d.vendorBillNo); if (d.godownId) setGodownId(d.godownId);
          setTerms(String(d.termsDays ?? 0)); setDue(dueFrom(d.date ?? today, d.termsDays ?? 0)); setLines(hyd(d.lines)); setTcs(d.tcsPct ? String(d.tcsPct) : "");
          const c = d.charges?.[0]; if (c) { setCharge({ label: c.label, amount: c.amount, taxPct: c.taxPct }); setMore(true); }
          setTransporterId(d.transporterId ?? ""); setLr(d.lrNo ?? ""); setRcm(!!d.reverseCharge);
        } else {
          const d = await api.get<SalesDoc>(`/purchase/docs/${p.copy}`);
          setVendor({ id: d.partyId, name: d.partyName }); setNote(d.note); setLines(hyd(d.lines));
        }
      } catch (x) { setError(friendlyError(x)); }
    })();
  }, [p.draft, p.copy]);
  useEffect(() => { if (p.partyId && !vendor) void api.get<{ id: string; name: string; phone?: string }>(`/parties/${p.partyId}`).then((d) => setVendor({ id: d.id, name: d.name, phone: d.phone }), () => undefined); }, [p.partyId]);

  const intra = sameState(ctx.data?.stateCode ?? (ctx.data?.gstin ? ctx.data.gstin.slice(0, 2) : null), company.data?.gstin);
  const bd = billDiscPct(lines, discMode, num(discVal));
  const charges = charge.label.trim() && charge.amount > 0 ? [charge] : [];
  const calc = useMemo(() => billCalc(lines, { intra, billDisc: bd, tcsPct: num(tcs), charges }), [lines, intra, bd, tcs, charge]);

  const onSet = (i: SalesItem, qty: number) => setLines((ls) => (qty <= 0 ? ls.filter((l) => l.variantId !== i.variantId) : ls.some((l) => l.variantId === i.variantId) ? ls.map((l) => (l.variantId === i.variantId ? { ...l, qty } : l)) : [...ls, lineFromItem(i, qty)]));

  const body = () => ({
    partyId: vendor!.id, date, note: note.trim(), book: "gst" as const, chPercent: 0, godownId: godownId || undefined,
    lines: lines.map((l) => ({ variantId: l.variantId, qty: l.qty, rate: l.rate, taxPct: l.taxPct, discPct: Math.min(99.99, Math.max(0, +((100 - ((100 - l.discPct) * (100 - bd)) / 100).toFixed(2)))), cessPct: l.cessPct })),
    charges: charges.map((c) => ({ label: c.label.trim(), sac: "", amount: c.amount, taxPct: c.taxPct })), tcsPct: num(tcs),
    agentId: null, termsDays: daysBetween(date, due), placeOfSupply: null, transporterId: transporterId || null, lrNo: lr.trim(),
    ...(rcm ? { reverseCharge: true } : {}), vendorBillNo: billNo.trim(), purchaseOrderId: null,
  });
  const need = () => (!vendor ? "Choose the vendor first." : lines.length === 0 ? "Add at least one item." : !godownId ? "Choose the godown." : null);

  async function save(after: "view" | "pay") {
    const m = need(); if (m) return setError(m);
    setBusy(after); setError("");
    try {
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
    <Screen title={draftId ? "Edit draft bill" : "New vendor bill"} back="/purchase">
      <PartyPicker kind="vendor" value={vendor} onChange={setVendor} />
      {ctx.data ? <Note>{ctx.data.gstin ? `GSTIN ${ctx.data.gstin}` : "No GSTIN on file"} · You owe {rupees(Math.max(0, ctx.data.outstanding))} · {ctx.data.creditDays} credit days</Note> : null}
      <Card title="Bill details">
        <Field label="Vendor bill no." value={billNo} onChangeText={setBillNo} placeholder="Number on the vendor's bill" />
        <DateField label="Bill date" value={date} onChange={(v) => { setDate(v); setDue(dueFrom(v, num(terms))); }} quick={[0]} />
        <View style={{ flexDirection: "row", gap: 10 }}>
          <View style={{ width: 110 }}><Field label="Credit days" value={terms} keyboardType="number-pad" onChangeText={(v) => { userDue.current = true; setTerms(v); setDue(dueFrom(date, num(v))); }} /></View>
          <View style={{ flex: 1 }}><Field label="Due date" value={due} onChangeText={(v) => { userDue.current = true; setDue(v); if (/^\d{4}-\d{2}-\d{2}$/.test(v)) setTerms(String(daysBetween(date, v))); }} placeholder="yyyy-mm-dd" /></View>
        </View>
        <Chips<string> value={terms} onChange={(v) => { userDue.current = true; setTerms(v); setDue(dueFrom(date, num(v))); }} items={[{ value: "0", label: "Immediate" }, { value: "15", label: "Net 15" }, { value: "30", label: "Net 30" }, { value: "45", label: "Net 45" }, { value: "60", label: "Net 60" }]} />
        {(godowns.data?.length ?? 0) > 1 ? <Select label="Goods arrive in" value={godownId} options={(godowns.data ?? []).map((g) => ({ value: g.id, label: g.name }))} onChange={setGodownId} /> : <Note>Goods arrive in {godowns.data?.[0]?.name ?? "your godown"}.</Note>}
      </Card>
      <LinesEditor lines={lines} onChange={setLines} onAdd={() => setPicker(true)} withDisc amounts={calc.lineAmounts} />
      <Card title="Discount on the bill">
        <Chips<"pct" | "amt"> value={discMode} onChange={setDiscMode} items={[{ value: "pct", label: "Percent" }, { value: "amt", label: "Amount" }]} />
        <Field label={discMode === "pct" ? "Discount %" : "Discount amount"} value={discVal} onChangeText={setDiscVal} keyboardType="decimal-pad" placeholder="0" />
      </Card>
      <Card title="More details" action={undefined}>
        {!more ? <Button kind="ghost" label="Freight, TCS, reverse charge, transporter" onPress={() => setMore(true)} /> : (
          <>
            <Field label="Other charge (freight, packing)" value={charge.label} onChangeText={(v) => setCharge({ ...charge, label: v })} autoCapitalize="sentences" />
            <View style={{ flexDirection: "row", gap: 10 }}>
              <View style={{ flex: 1 }}><Field label="Charge amount" value={charge.amount ? String(charge.amount) : ""} onChangeText={(v) => setCharge({ ...charge, amount: Math.max(0, num(v)) })} keyboardType="decimal-pad" /></View>
              <View style={{ width: 100 }}><Field label="GST %" value={String(charge.taxPct)} onChangeText={(v) => setCharge({ ...charge, taxPct: num(v) })} keyboardType="decimal-pad" /></View>
            </View>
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
        {calc.tcs ? <Row2 l="TCS" v={rupees(calc.tcs)} /> : null}
        {calc.roundOff !== 0 ? <Row2 l="Round off" v={rupees(calc.roundOff)} /> : null}
        <Row2 l="Total" v={rupees(calc.total)} big />
        <Note>Due {due}{ctx.data ? "" : ""}</Note>
      </Card>
      {error ? <Note bad>{error}</Note> : null}
      <Button label="Confirm bill" onPress={() => void save("view")} busy={busy === "view"} disabled={!!busy} />
      <Button kind="ghost" label="Confirm and pay now" onPress={() => void save("pay")} busy={busy === "pay"} disabled={!!busy} />
      <Button kind="ghost" label="Save as draft" onPress={() => void saveDraft()} busy={busy === "draft"} disabled={!!busy} />
      <ItemPicker visible={picker} onClose={() => setPicker(false)} vendorId={vendor?.id} lines={lines} onSet={onSet} />
    </Screen>
  );
}

const Row2 = ({ l, v, big }: { l: string; v: string; big?: boolean }) => (
  <View style={{ flexDirection: "row", justifyContent: "space-between", alignItems: "center", minHeight: 28 }}>
    <Txt size={big ? 16 : 14} weight={big ? "700" : "400"} tone={big ? t.ink : t.muted}>{l}</Txt><Txt size={big ? 20 : 14} weight="700">{v}</Txt>
  </View>
);
