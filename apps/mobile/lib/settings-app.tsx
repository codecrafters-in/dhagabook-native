import { useState } from "react";
import { Image, Pressable, View } from "react-native";
import * as Manip from "expo-image-manipulator";
import { PAPER_SIZES, paperOf, whatsappNumber, type WhatsappStatus } from "@dhagabook/shared";
import { useAccess } from "./access";
import { api } from "./client";
import { friendlyError } from "./errors";
import { todayIso } from "./format";
import { useLoad } from "./hooks";
import { pickPhotos } from "./product-photos";
import { saveCsv, saveFile } from "./save-file";
import { ConfirmSheet } from "./sheets";
import { Intro, SaveBar, Told, useMayEdit, usePref, type Msg } from "./settings-ui";
import { openWeb } from "./web-page";
import { Actions, Async, Badge, Button, Card, Field, Ico, Note, Row, Txt, t } from "./ui";
import { Select } from "./ui-forms";
import { Toggle } from "./ui-items";

const PAPER = { A4: "A4", A5: "A5 (half page)", "3 inch": "3 inch receipt (counter printer)" } as const;
const LOGO_MAX = 330_000;
/** A small PNG keeps a see-through background; a photo that is still too big goes as JPEG. */
async function pickLogo(): Promise<string | null> {
  const a = (await pickPhotos("gallery"))?.[0];
  if (!a) return null;
  for (const [max, format] of [[480, Manip.SaveFormat.PNG], [320, Manip.SaveFormat.PNG], [480, Manip.SaveFormat.JPEG]] as const) {
    const size = Math.max(a.width, a.height) > max ? [{ resize: a.width >= a.height ? { width: max } : { height: max } }] : [];
    const r = await Manip.manipulateAsync(a.uri, size, { format, compress: 0.85, base64: true });
    const url = `data:image/${format === Manip.SaveFormat.PNG ? "png" : "jpeg"};base64,${r.base64 ?? ""}`;
    if (r.base64 && url.length <= LOGO_MAX) return url;
  }
  throw new Error("That picture is too large. Choose a smaller one.");
}

/** Logo, look, paper and footer note of printed bills: the same settings as the web page. */
export function BrandingSection() {
  const p = usePref("branding"), edit = useMayEdit();
  const pick = async () => { try { const logo = await pickLogo(); if (logo) p.patch({ logo }); } catch (x) { p.setMsg({ bad: true, text: friendlyError(x) }); } };
  return (
    <Async load={p.load}>{() => { const v = p.v!; const look = v.template === "modern" ? "modern" : "classic"; return (
      <>
        <Intro>How your printed bills, estimates, orders and challans look.</Intro>
        <Card title="Logo">
          <View style={{ height: 110, borderRadius: 14, borderWidth: 1, borderColor: t.line, backgroundColor: t.bg, alignItems: "center", justifyContent: "center", gap: 6 }}>
            {v.logo ? <Image accessibilityLabel="Your logo" source={{ uri: v.logo }} style={{ width: "80%", height: 86 }} resizeMode="contain" /> : <><Ico n="image" size={26} color={t.muted} /><Txt size={13} tone={t.muted}>No logo yet</Txt></>}
          </View>
          {edit ? <Actions><Button kind="ghost" label={v.logo ? "Change logo" : "Choose logo"} onPress={() => void pick()} />{v.logo ? <Button kind="ghost" label="Remove" onPress={() => p.patch({ logo: null })} /> : null}</Actions> : null}
        </Card>
        <Card title="Bill look">
          <View style={{ flexDirection: "row", gap: 10 }}>{([["classic", "Classic"], ["modern", "Modern"]] as const).map(([id, label]) => (
            <Pressable key={id} accessibilityRole="radio" accessibilityState={{ checked: look === id }} disabled={!edit} onPress={() => p.patch({ template: id })} style={{ flex: 1, borderRadius: 14, borderWidth: look === id ? 2 : 1, borderColor: look === id ? t.primary : t.line, padding: 10, gap: 8 }}>
              <View style={{ height: 66, borderRadius: 8, borderWidth: 1, borderColor: t.line, overflow: "hidden", backgroundColor: t.surface }}>
                <View style={{ height: 18, backgroundColor: id === "modern" ? t.primary : t.surface, borderBottomWidth: 1, borderBottomColor: t.line }} />
                {[70, 90, 50].map((w) => <View key={w} style={{ height: 4, width: `${w}%`, backgroundColor: t.line, borderRadius: 2, marginLeft: 6, marginTop: 7 }} />)}
              </View>
              <Txt size={14} weight={look === id ? "700" : "500"} tone={look === id ? t.primary : t.ink} style={{ textAlign: "center" }}>{label}</Txt>
            </Pressable>
          ))}</View>
          <Toggle label="UPI QR on unpaid bills" hint="Needs a UPI ID in Company details" value={v.showUpiQr} onChange={(showUpiQr) => edit && p.patch({ showUpiQr })} />
          <Toggle label="Bank details" hint="Printed at the bottom of a bill" value={v.showTerms} onChange={(showTerms) => edit && p.patch({ showTerms })} />
        </Card>
        <Card title="Paper and footer">
          <Select label="Bill, estimate and order paper" value={paperOf(v.invoicePaper)} onChange={(x) => x && edit && p.patch({ invoicePaper: x })} options={PAPER_SIZES.map((x) => ({ value: x, label: PAPER[x] }))} />
          <Select label="Challan paper" value={paperOf(v.challanPaper) === "A4" ? "A4" : "A5"} onChange={(x) => x && edit && p.patch({ challanPaper: x })} options={(["A4", "A5"] as const).map((x) => ({ value: x, label: PAPER[x] }))} />
          <Field label="Footer note" value={v.footerNote} onChangeText={(footerNote) => p.patch({ footerNote })} editable={edit} multiline maxLength={300} autoCapitalize="sentences" placeholder="Goods once sold are not taken back" style={{ minHeight: 80, paddingTop: 12, textAlignVertical: "top" }} />
        </Card>
        <SaveBar msg={p.msg} busy={p.busy} onSave={() => void p.save()} />
      </>
    ); }}</Async>
  );
}

/** The WhatsApp Business number: whether it is connected, a test message, and disconnect. */
export function WhatsappSection() {
  const load = useLoad(() => api.get<WhatsappStatus>("/whatsapp/status")), edit = useMayEdit(), [to, setTo] = useState(""), [msg, setMsg] = useState<Msg>(null), [busy, setBusy] = useState(false), [off, setOff] = useState(false), num = whatsappNumber(to);
  const test = async () => { setBusy(true); setMsg(null); try { const r = await api.post<WhatsappStatus>("/whatsapp/test", { to }); setMsg(r.error ? { bad: true, text: r.error } : { bad: false, text: "Test message sent. Check WhatsApp on that phone." }); } catch (x) { setMsg({ bad: true, text: friendlyError(x) }); } finally { setBusy(false); } };
  return (
    <Async load={load}>{(s) => (
      <>
        <Intro>With your business number connected, bills go out as PDFs from the app itself.</Intro>
        <Card title="Your number">
          <Row first title={s.connected ? s.displayNumber || "Business number" : "No number yet"} sub={s.connected ? s.verifiedName || undefined : "Bills are shared from the WhatsApp on this phone"} right={<Badge label={s.connected ? "Connected" : "Not connected"} tone={s.connected ? "good" : "muted"} />} />
          {s.connected ? <Row title="This month" sub={`${s.sentThisMonth} sent · ${s.receivedThisMonth} received`} /> : null}
        </Card>
        {s.connected && edit ? (
          <Card title="Send a test message">
            <Field label="To" value={to} onChangeText={setTo} keyboardType="phone-pad" placeholder="Your own number" maxLength={20} />
            <Button kind="ghost" label="Send test" busy={busy} disabled={!num} onPress={() => void test()} />
          </Card>
        ) : null}
        <Told msg={msg} />
        {!edit ? null : s.connected ? <Button kind="danger" label="Disconnect" onPress={() => setOff(true)} /> : <><Button label="Connect on the web app" onPress={() => openWeb("settings/whatsapp")} /><Note>Opens in your browser. It needs codes copied from your Meta account, which is easier on a computer.</Note></>}
        <ConfirmSheet visible={off} title="Disconnect WhatsApp?" message="Bills and replies stop going through this number until you connect it again." confirmLabel="Disconnect" onClose={() => setOff(false)} onConfirm={async () => { await api.del("/whatsapp/connection"); load.reload(); }} />
      </>
    )}</Async>
  );
}

/** Every page of a list, so a copy holds all of it. */
async function everything<T>(path: string, q: Record<string, string> = {}): Promise<T[]> {
  const out: T[] = [];
  let cursor: string | null = null;
  do { const r: { items: T[]; nextCursor?: string | null } = await api.get(path, { ...q, limit: 100, cursor: cursor ?? undefined }); out.push(...r.items); cursor = r.nextCursor ?? null; } while (cursor && out.length < 20_000);
  return out;
}
type Doc = { number: string; vendorBillNo: string; date: string; partyName: string; total: number; paid: number; outstanding: number; status: string };
const COPIES: { id: string; label: string; make: () => Promise<(string | number | null)[][]> }[] = [
  { id: "invoices", label: "Bills", make: async () => [["Number", "Date", "Party", "Total", "Paid", "Outstanding", "Status"], ...(await everything<Doc>("/sales/docs", { kind: "invoice" })).map((r) => [r.number, r.date, r.partyName, r.total, r.paid, r.outstanding, r.status])] },
  { id: "vendor-bills", label: "Purchase bills", make: async () => [["Number", "Supplier bill no", "Date", "Supplier", "Total", "Paid", "Outstanding", "Status"], ...(await everything<Doc>("/purchase/docs", { kind: "bill" })).map((r) => [r.number, r.vendorBillNo, r.date, r.partyName, r.total, r.paid, r.outstanding, r.status])] },
  { id: "payments", label: "Receipts and payments", make: async () => [["Number", "Type", "Date", "Party", "Amount", "How", "Reference", "Status"], ...(await everything<{ number: string; kind: string; date: string; partyName: string; amount: number; mode: string; reference: string; status: string }>("/payments")).map((r) => [r.number, r.kind === "receipt" ? "Received" : "Paid", r.date, r.partyName, r.amount, r.mode, r.reference, r.status])] },
  { id: "expenses", label: "Expenses", make: async () => [["Date", "Type", "Paid to", "How", "Account", "Note", "Amount"], ...(await api.get<{ items: { date: string; category: string; paidTo: string; mode: string; accountName: string; note: string; amount: number }[] }>("/expenses-report")).items.map((r) => [r.date, r.category, r.paidTo, r.mode, r.accountName, r.note, r.amount])] },
  { id: "products", label: "Products", make: async () => [["Design no", "Name", "Category", "Retail (MRP)", "Sale price", "Stock", "Unit"], ...(await everything<{ designNo: string; name: string; categoryName: string | null; mrp: number; priceWholesale: number; stock: number; unitName: string | null }>("/products")).map((r) => [r.designNo, r.name, r.categoryName, r.mrp, r.priceWholesale, r.stock, r.unitName])] },
  { id: "parties", label: "Parties", make: async () => [["Name", "Type", "Phone", "City", "GSTIN"], ...(await everything<{ name: string; kinds: string[]; phone: string; city: string; gstin: string }>("/parties")).map((r) => [r.name, r.kinds.map((k) => (k === "vendor" ? "supplier" : k)).join(" / "), r.phone, r.city, r.gstin])] },
];

/** A copy of the records on this phone, and the way to bring old data in. */
export function BackupSection() {
  const a = useAccess(), [busy, setBusy] = useState(""), [msg, setMsg] = useState<Msg>(null);
  const run = async (id: string, fn: () => Promise<void>) => { if (busy) return; setBusy(id); setMsg(null); try { await fn(); } catch (x) { setMsg({ bad: true, text: friendlyError(x) }); } finally { setBusy(""); } };
  return (
    <>
      <Intro>Save a copy of your records, or bring in data from Excel.</Intro>
      <Card title="Save as Excel file" sub="Choose one. Save it on the phone or send it on.">
        {COPIES.map((c, i) => <Row key={c.id} first={i === 0} title={c.label} right={<Txt size={13} weight="700" tone={t.primary}>{busy === c.id ? "Making…" : "Save"}</Txt>} onPress={() => void run(c.id, async () => saveCsv(`${c.id}-${todayIso()}.csv`, await c.make()))} />)}
      </Card>
      {a.role === "owner" ? <Card title="Full backup" sub="Everything in one file. Keep it somewhere safe."><Button label="Save full backup" busy={busy === "all"} onPress={() => void run("all", async () => saveFile(`dhagabook-backup-${todayIso()}.json`, JSON.stringify(await api.get<unknown>("/backup")), "application/json"))} /></Card> : null}
      <Told msg={msg} />
      <Card title="Bring in from Excel" sub="Opens the web app in your browser.">
        <Row first title="Products and stock" next onPress={() => openWeb("products/import")} />
        <Row title="Customers, suppliers and opening balances" next onPress={() => openWeb("parties/import")} />
      </Card>
    </>
  );
}
