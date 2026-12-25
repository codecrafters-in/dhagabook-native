import { useEffect, useMemo, useState } from "react";
import { Platform, Pressable, View } from "react-native";
import { SvgXml } from "react-native-svg";
import * as Print from "expo-print";
import * as Sharing from "expo-sharing";
import { useLocalSearchParams } from "expo-router";
import type { ProductDetail, ProductListItem, ProductPage } from "@dhagabook/shared";
import { api } from "../lib/client";
import { useDebounced, useLoad } from "../lib/hooks";
import { friendlyError } from "../lib/errors";
import { barcodeSvg, defaultShow, isRoll, LABEL_SIZES, labelsDocument, PAPERS, paginate, flatten, perSheet, qrSvg, SHOW_KEYS, sizeMm, totalLabels, type LabelItem, type LabelMode, type LabelOpts } from "../lib/label-logic";
import { BottomSheet, Select, Toggle, SearchBar } from "../lib/ui-items";
import { Stepper } from "../lib/ui-forms";
import { Button, Card, Chips, Field, IconButton, Note, Screen, Txt, t } from "../lib/ui";

const toItems = (p: ProductDetail): LabelItem[] => p.variants.filter((v) => !v.archived).map((v) => ({ variantId: v.id, name: p.name, designNo: p.designNo, colour: v.colour ?? "", size: v.size, sku: v.sku, ean13: v.ean13, price: v.mrp ?? p.mrp, unit: p.unitCode ?? "", count: 1 }));
const nosize = (svg: string) => svg.replace(/ width="[^"]*mm" height="[^"]*mm"/, "");

/** Label studio: pick products, set size, copies and what to show, preview, then print or share a PDF. Same data and layout as the web barcode and QR label pages. */
export default function Labels() {
  const params = useLocalSearchParams<{ products?: string; designs?: string; mode?: string }>();
  const [mode, setMode] = useState<LabelMode>(params.mode === "qr" ? "qr" : "barcode");
  const [items, setItems] = useState<LabelItem[]>([]);
  const [size, setSize] = useState(LABEL_SIZES.barcode[0]!);
  const [paper, setPaper] = useState<string>(PAPERS[0][0]);
  const [code, setCode] = useState<"CODE128" | "EAN13">("CODE128");
  const [show, setShow] = useState(defaultShow());
  const [start, setStart] = useState(1);
  const [picker, setPicker] = useState(false);
  const [msg, setMsg] = useState(""); const [bad, setBad] = useState(false);
  const [busy, setBusy] = useState("");
  const company = useLoad(() => api.get<{ legalName?: string }>("/company").then((c) => c.legalName ?? "").catch(() => ""));
  const opts: LabelOpts = { mode, size, code, show, company: company.data ?? "" };

  useEffect(() => { setSize(LABEL_SIZES[mode][0]!); setPaper(mode === "qr" ? "Roll, 1 across" : PAPERS[0][0]); }, [mode]);
  // Opened from a product, or from the multi-select on the Items list.
  useEffect(() => {
    const ids = (params.products ?? "").split(",").filter(Boolean).slice(0, 30);
    const designs = (params.designs ?? "").split(",").filter(Boolean).slice(0, 30);
    if (!ids.length && !designs.length) return;
    void (async () => {
      try {
        const all = ids.length ? ids : (await Promise.all(designs.map((d) => api.get<ProductPage>("/products", { q: d, limit: 5 }).then((p) => p.items.find((i) => i.designNo === d)?.id ?? "")))).filter(Boolean);
        const ps = await Promise.all(all.map((id) => api.get<ProductDetail>(`/products/${id}`)));
        setItems(ps.flatMap(toItems));
      } catch (x) { setBad(true); setMsg(friendlyError(x)); }
    })();
  }, [params.products, params.designs]);

  const total = totalLabels(items);
  const roll = isRoll(paper);
  const per = perSheet(paper, size);
  const sheets = roll ? 1 : Math.max(1, Math.ceil((total + start - 1) / Math.max(1, per)));
  const setCount = (id: string, n: number) => setItems((l) => l.map((i) => (i.variantId === id ? { ...i, count: Math.max(0, Math.min(999, n)) } : i)));
  const pages = useMemo(() => paginate(flatten(items), paper, size, start), [items, paper, size, start]);
  const html = () => labelsDocument(items, paper, start, opts);
  const [w, h] = sizeMm(size);
  const [pw, ph] = roll ? [w, h] : [210, 297];

  async function doPrint() {
    setBusy("print"); setMsg("");
    try { await Print.printAsync({ html: html(), width: pw * 2.835, height: ph * 2.835 }); } catch (x) { setBad(true); setMsg(friendlyError(x)); } finally { setBusy(""); }
  }
  async function doShare() {
    setBusy("pdf"); setMsg("");
    try {
      if (Platform.OS === "web") { await Print.printAsync({ html: html() }); return; }
      const f = await Print.printToFileAsync({ html: html(), width: pw * 2.835, height: ph * 2.835 });
      if (await Sharing.isAvailableAsync()) await Sharing.shareAsync(f.uri, { mimeType: "application/pdf", dialogTitle: "Labels PDF", UTI: "com.adobe.pdf" });
      else { setBad(false); setMsg(`PDF saved: ${f.uri}`); }
    } catch (x) { setBad(true); setMsg(friendlyError(x)); } finally { setBusy(""); }
  }

  const first = items.find((i) => i.count > 0) ?? items[0];
  const labelSvg = (i: LabelItem) => {
    const value = mode === "qr" ? i.sku : code === "EAN13" ? i.ean13 : i.sku;
    return mode === "qr" ? qrSvg(value, 1) : barcodeSvg(value, 1, 1, code === "EAN13");
  };
  const scale = 4.2; // px per mm on screen

  return (
    <Screen title="Print labels" back="/catalog" right={<IconButton glyph="plus" label="Add products" onPress={() => setPicker(true)} />}
      bottom={<View style={{ flexDirection: "row", gap: 10, padding: 12, borderTopWidth: 1, borderTopColor: t.line, backgroundColor: t.surface }}>
        <View style={{ flex: 1 }}><Button kind="ghost" label={Platform.OS === "web" ? "Print preview" : "Share PDF"} onPress={() => void doShare()} busy={busy === "pdf"} disabled={!total} /></View>
        <View style={{ flex: 1 }}><Button label={total ? `Print ${total}` : "Print"} onPress={() => void doPrint()} busy={busy === "print"} disabled={!total} /></View>
      </View>}>
      <Chips value={mode} onChange={setMode} items={[{ value: "barcode", label: "Barcode labels" }, { value: "qr", label: "QR labels" }]} />
      <Card title={`1. What to print${items.length ? ` (${total})` : ""}`}>
        {items.length === 0 ? <Note>Nothing picked yet. Add products, or open this from a product or from selected items.</Note> : items.map((i) => (
          <View key={i.variantId} style={{ flexDirection: "row", alignItems: "center", gap: 6, minHeight: 56, borderTopWidth: 1, borderTopColor: t.line }}>
            <View style={{ flex: 1 }}><Txt size={14} weight="600">{i.name}{i.colour ? `, ${i.colour}` : ""}</Txt><Txt size={12} tone={t.muted}>{i.size} · {i.sku}</Txt></View>
            <Stepper value={i.count} onChange={(n) => setCount(i.variantId, Math.floor(n))} />
            <Pressable accessibilityLabel={`Remove ${i.name} ${i.colour} ${i.size}`} onPress={() => setItems((l) => l.filter((x) => x.variantId !== i.variantId))} hitSlop={8} style={{ minWidth: 44, minHeight: 44, alignItems: "center", justifyContent: "center" }}><Txt size={12} weight="700" tone={t.alert}>Remove</Txt></Pressable>
          </View>
        ))}
        <View style={{ flexDirection: "row", gap: 8 }}>
          <View style={{ flex: 1 }}><Button kind="ghost" label="Add products" onPress={() => setPicker(true)} /></View>
          {items.length > 0 ? <View style={{ flex: 1 }}><Button kind="ghost" label="Set all to 1" onPress={() => setItems((l) => l.map((i) => ({ ...i, count: 1 })))} /></View> : null}
        </View>
      </Card>
      <Card title="2. Label design">
        <Select label="Label size" value={size} onChange={setSize} options={LABEL_SIZES[mode].map((x) => ({ value: x, label: x }))} />
        <Select label="Paper" value={paper} onChange={setPaper} options={PAPERS.map(([n]) => ({ value: n, label: n }))} />
        {mode === "barcode" ? <Select label="Barcode type" value={code} onChange={(v) => setCode(v as "CODE128" | "EAN13")} options={[{ value: "CODE128", label: "Code 128 (SKU)" }, { value: "EAN13", label: "EAN-13" }]} /> : <Note>QR code holds the SKU. Scan it to see stock.</Note>}
        {!roll ? <Field label={`Start at label (1 to ${per}) to reuse a part-used sheet`} value={String(start)} onChangeText={(v) => setStart(Math.max(1, Math.min(per || 1, Number(v.replace(/\D/g, "")) || 1)))} keyboardType="number-pad" /> : null}
        <Txt size={13} weight="600" tone={t.muted}>Show on label</Txt>
        {SHOW_KEYS.map((k) => <Toggle key={k} label={k} value={show[k]} onChange={(v) => setShow({ ...show, [k]: v })} />)}
      </Card>
      <Card title="Preview">
        {first ? (
          <View style={{ gap: 8 }}>
            <View style={{ alignSelf: "center", width: w * scale, height: h * scale, borderWidth: 1, borderColor: t.line, borderRadius: 4, backgroundColor: "#fff", padding: 4, justifyContent: "space-between" }}>
              <View style={{ flexDirection: "row", justifyContent: "space-between", gap: 4 }}>
                <View style={{ flex: 1 }}>{show["Product name"] ? <Txt size={11} weight="700" style={{ color: "#000" }}>{first.name}</Txt> : null}<Txt size={9} style={{ color: "#000" }}>{[show["Product code"] && first.designNo, show.Color && first.colour, show.Width && first.size].filter(Boolean).join(" · ")}</Txt></View>
                {show["Price per meter"] ? <Txt size={11} weight="700" style={{ color: "#000" }}>Rs {first.price}</Txt> : null}
              </View>
              <View style={{ alignItems: "center", justifyContent: "center", flex: 1 }}><SvgXml xml={nosize(labelSvg(first))} width={mode === "qr" ? Math.max(30, (h - 11) * scale * 0.8) : (w - 6) * scale * 0.9} height={mode === "qr" ? Math.max(30, (h - 11) * scale * 0.8) : Math.max(20, (h - 13) * scale * 0.7)} /></View>
              <Txt size={9} style={{ textAlign: "center", color: "#000" }}>{mode === "qr" || code === "CODE128" ? first.sku : first.ean13}</Txt>
              {show["Company name"] ? <Txt size={8} tone={t.muted} style={{ textAlign: "center" }}>{opts.company}</Txt> : null}
            </View>
            <Txt size={12} tone={t.muted} style={{ textAlign: "center" }}>{roll ? `${total} label${total === 1 ? "" : "s"} on a roll (${w} x ${h} mm each).` : `${total} label${total === 1 ? "" : "s"} fill ${sheets} A4 sheet${sheets === 1 ? "" : "s"} (${per} per sheet, ${pages.length} page${pages.length === 1 ? "" : "s"}).`}</Txt>
          </View>
        ) : <Note>The first label shows here once you pick a product.</Note>}
      </Card>
      {msg ? <Note bad={bad}>{msg}</Note> : null}
      <Picker visible={picker} onClose={() => setPicker(false)} onAdd={(add) => { setItems((l) => [...l.filter((x) => !add.some((a) => a.variantId === x.variantId)), ...add]); setPicker(false); }} />
    </Screen>
  );
}

function Picker({ visible, onClose, onAdd }: { visible: boolean; onClose: () => void; onAdd: (i: LabelItem[]) => void }) {
  const [q, setQ] = useState("");
  const dq = useDebounced(q);
  const list = useLoad(() => (visible ? api.get<ProductPage>("/products", { q: dq || undefined, limit: 20 }) : Promise.resolve({ items: [] as ProductListItem[], nextCursor: null, total: 0, found: 0 })), [dq, visible]);
  const [chosen, setChosen] = useState<string[]>([]);
  const [busy, setBusy] = useState(false); const [err, setErr] = useState("");
  async function add() {
    setBusy(true); setErr("");
    try { const ps = await Promise.all(chosen.map((id) => api.get<ProductDetail>(`/products/${id}`))); setChosen([]); onAdd(ps.flatMap(toItems)); } catch (x) { setErr(friendlyError(x)); } finally { setBusy(false); }
  }
  return (
    <BottomSheet visible={visible} title="Pick products" onClose={onClose} footer={<Button label={chosen.length ? `Add all colours and widths (${chosen.length})` : "Add all colours and widths"} onPress={() => void add()} busy={busy} disabled={!chosen.length} />}>
      <SearchBar value={q} onChange={setQ} placeholder="Search name, code or barcode" />
      {(list.data?.items ?? []).map((p) => {
        const on = chosen.includes(p.id);
        return (
          <Pressable key={p.id} accessibilityRole="checkbox" accessibilityState={{ checked: on }} onPress={() => setChosen(on ? chosen.filter((x) => x !== p.id) : [...chosen, p.id])} style={{ minHeight: 52, flexDirection: "row", alignItems: "center", gap: 12, paddingHorizontal: 8, borderRadius: 12, backgroundColor: on ? t.primaryTint : "transparent" }}>
            <View style={{ width: 24, height: 24, borderRadius: 7, borderWidth: 2, borderColor: on ? t.primary : t.muted, backgroundColor: on ? t.primary : "transparent" }} />
            <View style={{ flex: 1 }}><Txt size={14} weight="600">{p.name}</Txt><Txt size={12} tone={t.muted}>{p.designNo}</Txt></View>
          </Pressable>
        );
      })}
      {err ? <Note bad>{err}</Note> : null}
    </BottomSheet>
  );
}
