import { usePaper } from "../../lib/archive-list";
import { useCallback, useRef, useState } from "react";
import { Pressable, Share, View } from "react-native";
import { router, useFocusEffect, useLocalSearchParams } from "expo-router";
import { GST_STATES, type EWayBillList, type SalesDoc, type StockSummaryRow } from "@dhagabook/shared";
import { api, idemKey } from "../../lib/client";
import { useLoad } from "../../lib/hooks";
import { docChip } from "../../lib/forms";
import { friendlyError } from "../../lib/errors";
import { inr, rupees, shortDate, todayIso } from "../../lib/format";
import { ActionSheet, ConfirmSheet, InfoSheet } from "../../lib/sheets";
import { ShareSheet } from "../../lib/sales-share";
import { downloadPdf } from "../../lib/sales-pdf";
import { shareText } from "../../lib/sales-send";
import { taxByRate } from "../../lib/sales-calc";
import { OrderParts, OrderStockCard } from "../../lib/order-cards";
import { BillHistory } from "../../lib/bill-edit";
import { DispatchEdit, LinkedDocs, OrderDelivery, PayLinked, QuoteNext } from "../../lib/doc-links";
import { useAccess } from "../../lib/access";
import { Files } from "../../lib/party-parts";
import { CopyNumber, TotalLine } from "../../lib/ui-sales";
import { Actions, Async, Badge, Button, Card, Ico, Note, Row, Screen, Txt, go, t } from "../../lib/ui";
const TITLE: Record<string, string> = { invoice: "Bill", bill: "Purchase bill", quotation: "Estimate", order: "Order" };

/** One invoice, purchase bill, quote or order: what it holds, what is due, and ways to share, settle or cancel it. */
export default function InvoiceDetail() {
  const { id, kind, notice, fresh, changed } = useLocalSearchParams<{ id: string; kind?: string; notice?: string; fresh?: string; changed?: string }>();
  const bill = kind === "bill";
  const load = useLoad(() => api.get<SalesDoc>(bill ? `/purchase/docs/${id}` : `/sales/docs/${id}`), [id, bill]);
  const [menu, setMenu] = useState(false);
  const [wa, setWa] = useState(false);
  const [pdfBusy, setPdfBusy] = useState(false);
  const [pdfError, setPdfError] = useState("");
  useFocusEffect(useCallback(() => { load.reload(); }, [id]));
  const [cancel, setCancel] = useState(false);
  const [blocked, setBlocked] = useState(""), [noEdit, setNoEdit] = useState("");
  const convertKey = useRef(idemKey());
  const [convertError, setConvertError] = useState("");
  const access = useAccess();
  const d0 = load.data;
  const title = TITLE[d0?.kind ?? (bill ? "bill" : "invoice")] ?? "Bill";

  /** Opens the bill to correct it, or says why it can no longer be changed. */
  const editBill = (d: SalesDoc) => { if (d.editBlock) setNoEdit(d.editBlock); else go(d.kind === "bill" ? `/purchase/new?edit=${d.id}` : `/quick-sale?edit=${d.id}`); };
  const mayEdit = (d: SalesDoc | null) => !!d && d.status === "confirmed" && (d.kind === "invoice" || d.kind === "bill") && access.can(d.kind === "bill" ? "purchase" : "sales", "edit");

  /** The API says what must be cancelled first (payments, credit notes); read it before offering the cancel. */
  async function startCancel() {
    try {
      const { blockers } = await api.get<{ blockers: { text: string }[] }>(`/sales/docs/${id}/delete-check`);
      if (blockers.length > 0) return setBlocked(blockers.slice(0, 3).map((b) => b.text).join("\n\n"));
      setCancel(true);
    } catch (x) { setBlocked(friendlyError(x)); }
  }
  async function convert(d: SalesDoc) {
    setConvertError("");
    try {
      let body: Record<string, string> = {};
      if (d.kind === "order") {
        const [g] = await api.get<StockSummaryRow[]>("/stock/summary");
        if (!g) throw new Error("Add a godown first, under Settings, Godowns.");
        body = { godownId: d.godownId ?? g.godownId };
      }
      const made = await api.post<SalesDoc>(`/sales/docs/${d.id}/convert`, body, convertKey.current);
      router.push(`/invoice/${made.id}`); convertKey.current = idemKey();
    } catch (x) { setConvertError(friendlyError(x)); }
  }

  const eways = useLoad(() => (d0?.kind === "invoice" && d0.status === "confirmed" ? api.get<EWayBillList>("/e-way-bills").catch(() => null) : Promise.resolve(null)), [d0?.id, d0?.status]);
  const eway = eways.data?.rows.filter((r) => r.docId === id).sort((a, b) => Number(a.status === "cancelled") - Number(b.status === "cancelled"))[0];
  async function makeEway(d: SalesDoc) {
    try { const r = await api.post<{ id: string }>("/e-way-bills", { docId: d.id }); go(`/sales/eway/${r.id}`); } catch (x) { setPdfError(friendlyError(x)); }
  }

  async function pdf(d: SalesDoc) {
    setPdfBusy(true); setPdfError("");
    try { await downloadPdf(d.id, bill || d.kind === "bill", d.number); } catch (x) { setPdfError(`Could not make the PDF. ${friendlyError(x)}`); } finally { setPdfBusy(false); }
  }

  const paper = usePaper(d0?.kind ?? "invoice", bill ? "purchase" : "sales", d0 && d0.status !== "draft" ? d0 : null, load.reload);
  return (
    <Screen title={title} back={bill ? "/purchase" : "/invoices"} refresh={load}
      right={d0 ? <Pressable accessibilityLabel="More" accessibilityRole="button" onPress={() => setMenu(true)} style={{ width: 44, height: 44, alignItems: "center", justifyContent: "center" }}><Ico n="more" color={t.ink} /></Pressable> : undefined}>
      <ActionSheet visible={menu} onClose={() => setMenu(false)} title={d0?.number || title} actions={[
        ...(d0 && mayEdit(d0) ? [{ label: `Edit ${title.toLowerCase()}`, onPress: () => editBill(d0) }] : []),
        ...(d0 && d0.kind === "invoice" && d0.status === "confirmed" ? [{ label: "Sale return", onPress: () => go(`/credit-notes/new?invoice=${d0.id}`) }] : []),
        ...(d0 && (d0.kind === "quotation" || d0.kind === "order") && d0.status !== "cancelled" && d0.status !== "converted" ? [{ label: `Edit ${title.toLowerCase()}`, onPress: () => go(`/quick-sale?edit=${d0.id}`) }] : []),
        ...(d0 && d0.status !== "draft" ? [{ label: "Duplicate", onPress: () => go(`/quick-sale?from=${d0.id}${d0.kind === "bill" ? "&kind=bill" : ""}`) }] : []),
        ...(d0 && d0.status !== "draft" ? [{ label: "Share as text", onPress: () => void Share.share({ message: shareText(d0, title) }) }] : []), ...paper.actions, ...(d0 && d0.status !== "cancelled" ? [{ label: `Cancel ${title.toLowerCase()}`, danger: true, onPress: () => void startCancel() }] : [])]} />
      <ConfirmSheet visible={cancel} onClose={() => setCancel(false)} title={`Cancel ${title.toLowerCase()} ${d0?.number ?? ""}?`}
        message={d0?.kind === "invoice" || d0?.kind === "bill" ? "Stock goes back and the amounts leave your books. This cannot be undone." : "It stays in the list as Cancelled."}
        confirmLabel={`Cancel ${title.toLowerCase()}`} reason={{ label: "Why are you cancelling?", required: d0?.kind === "invoice" || d0?.kind === "bill" }}
        onConfirm={async (reason) => { await api.post(`/sales/docs/${id}/cancel`, { reason: reason || "Cancelled" }); load.reload(); }} />
      <InfoSheet visible={!!blocked} title="Cannot cancel yet" message={blocked} onClose={() => setBlocked("")} />
      <InfoSheet visible={!!noEdit} title="This bill cannot be changed" message={noEdit} onClose={() => setNoEdit("")} />
      {d0 ? <ShareSheet d={d0} bill={bill || d0.kind === "bill"} label={title} visible={wa} onClose={() => setWa(false)} /> : null}
      {paper.note}
      <Async load={load}>{(d) => {
        const chip = docChip(d, todayIso());
        const isBill = bill || d.kind === "bill";
        const unpaid = chip.label === "Unpaid" && d.status !== "cancelled";
        const sendable = d.status !== "draft" && d.status !== "cancelled";
        const rows = taxByRate(d.lines);
        const details: [string, string][] = ([
          ["Date", shortDate(d.date, true)],
          d.dueDate && d.kind !== "quotation" ? ["Due", `${shortDate(d.dueDate, true)}${d.termsDays ? ` (${d.termsDays} days)` : ""}`] : null,
          d.kind === "quotation" && d.validTill ? ["Valid till", shortDate(d.validTill, true)] : null,
          d.placeOfSupply ? ["Place of supply", `${GST_STATES[d.placeOfSupply] ?? ""} (${d.placeOfSupply})`] : null,
          d.agentName ? ["Agent", `${d.agentName}${d.agentCommissionPct ? ` (${d.agentCommissionPct}%)` : ""}`] : null,
          d.transporterName ? ["Transporter", d.transporterName] : null,
          d.lrNo ? ["LR no.", d.lrNo] : null,
          d.vehicleNo ? ["Vehicle", d.vehicleNo] : null,
          d.dispatchedOn ? ["Sent on", shortDate(d.dispatchedOn, true)] : null,
          d.kind === "invoice" && d.einv !== "not_needed" ? ["e-Invoice", d.einv === "done" ? "IRN done" : "IRN pending"] : null,
          d.bales ? ["Bales", String(d.bales)] : null,
          d.freightTerms ? ["Freight", { paid: "Paid", to_pay: "To pay", included: "Included" }[d.freightTerms] ?? d.freightTerms] : null,
          isBill && d.vendorBillNo ? ["Supplier bill no.", d.vendorBillNo] : null,
          d.partyGstin ? ["GSTIN", d.partyGstin] : null,
          d.partyDelivery ? ["Deliver to", d.partyDelivery] : null,
          d.note ? ["Note", d.note] : null,
        ] as ([string, string] | null)[]).filter((x): x is [string, string] => x !== null);
        return (
          <>
            {notice ? <Note bad>{notice}</Note> : fresh ? <View style={{ backgroundColor: t.receive.bg, borderRadius: 14, padding: 12 }}><Txt size={14} weight="600" tone={t.receive.text}>{`${title} saved. Send it or record the payment below.`}</Txt></View> : changed ? <View style={{ backgroundColor: t.receive.bg, borderRadius: 14, padding: 12 }}><Txt size={14} weight="600" tone={t.receive.text}>Changes saved.</Txt></View> : null}
            <Card>
              <View style={{ flexDirection: "row", alignItems: "center", justifyContent: "space-between", gap: 8 }}>
                <CopyNumber text={d.number || "Draft"} size={24} />
                <Badge label={unpaid && isBill ? "To pay" : chip.label} tone={chip.tone} />
              </View>
              <Pressable accessibilityRole="link" onPress={() => go(`/party/${d.partyId}`)} style={{ minHeight: 36, justifyContent: "center" }}><Txt size={15} weight="600" tone={t.primary}>{d.partyName}</Txt></Pressable>
              <Txt size={32} weight="700">{rupees(d.total)}</Txt>
              {unpaid ? <Txt size={14} weight="600" tone={t.pay.text}>{`${rupees(d.outstanding)} ${isBill ? "to pay" : "due"}${d.dueDate ? ` by ${shortDate(d.dueDate)}` : ""}`}{d.paid > 0 ? `  ·  ${rupees(d.paid)} ${isBill ? "paid" : "received"}` : ""}</Txt> : null}
              {chip.label === "Paid" && d.kind !== "quotation" && d.kind !== "order" ? <Txt size={14} weight="600" tone={t.receive.text}>{isBill ? "Fully paid" : "Fully received"}</Txt> : null}
              {d.status === "cancelled" && d.cancelReason && d.cancelReason !== "Cancelled" ? <Txt size={13} tone={t.alert}>Cancelled: {d.cancelReason}</Txt> : null}
            </Card>
            {unpaid ? <Button label={isBill ? "Pay supplier" : "Record payment"} onPress={() => go(`/payment?${isBill ? "kind=payment&" : ""}partyId=${d.partyId}&againstId=${d.id}&amount=${d.outstanding}`)} /> : null}
            {d.kind === "order" && d.status === "confirmed" && access.can("sales", "create") ? <Button label="Bill all that is left" onPress={() => void convert(d)} /> : null}
            <PayLinked d={d} />
            {convertError ? <Txt size={13} tone={t.alert}>{convertError}</Txt> : null}
            {sendable ? (
              <Actions>
                {isBill ? null : <Button kind="ghost" label="WhatsApp" onPress={() => setWa(true)} />}
                {mayEdit(d) ? <Button kind="ghost" label="Edit" onPress={() => editBill(d)} /> : null}
                <Button kind="ghost" label={mayEdit(d) && !isBill ? "PDF" : "Download PDF"} onPress={() => void pdf(d)} busy={pdfBusy} />
              </Actions>
            ) : null}
            {pdfError ? <Note bad>{pdfError}</Note> : null}
            <LinkedDocs d={d} />
            {d.kind === "quotation" && d.status === "draft" ? <QuoteNext d={d} /> : null}
            <OrderDelivery d={d} onDone={load.reload} />
            {d.kind === "order" && d.status === "confirmed" && access.mods.production && access.can("production", "view") ? <OrderStockCard orderId={d.id} onChange={load.reload} /> : null}
            {d.kind === "order" ? <OrderParts d={d} onDone={load.reload} /> : null}
            <Card title={`Items (${d.lines.length})`}>
              {d.lines.map((l, i) => <Row key={`${l.variantId}-${i}`} first={i === 0} title={l.name || l.label} sub={`${[l.colour, l.size].filter(Boolean).join(" · ")}${l.colour || l.size ? "\n" : ""}${inr(l.qty)}${l.unit ? ` ${l.unit}` : ""} × ${rupees(l.rate)}${l.discPct ? ` · ${l.discPct}% off` : ""} · GST ${l.taxPct}%`} right={rupees(l.taxable)} rightSub={l.tax ? `+ ${rupees(l.tax)} GST` : undefined} />)}
            </Card>
            {d.kind === "invoice" && Object.values(d.credited).some((n) => n > 0) ? <Card title="Goods returned">{d.lines.filter((l) => (d.credited[l.variantId] ?? 0) > 0).map((l, i) => <Row key={l.id} first={i === 0} title={l.name || l.label} sub={[l.colour, l.size].filter(Boolean).join(" · ")} right={`${d.credited[l.variantId]} of ${l.qty}`} />)}</Card> : null}
            <Card title="Amount">
              <TotalLine label="Taxable value" value={rupees(d.subtotal)} />
              {rows.filter((r) => r.rate > 0).map((r) => <TotalLine key={r.rate} sub label={`GST ${r.rate}% on ${rupees(r.taxable)}`} value={rupees(r.tax)} />)}
              {d.cgst ? <TotalLine label="CGST" value={rupees(d.cgst)} /> : null}
              {d.sgst ? <TotalLine label="SGST" value={rupees(d.sgst)} /> : null}
              {d.igst ? <TotalLine label="IGST" value={rupees(d.igst)} /> : null}
              {d.cess ? <TotalLine label="Cess" value={rupees(d.cess)} /> : null}
              {d.tcs ? <TotalLine label="TCS" value={rupees(d.tcs)} /> : null}
              {d.roundOff ? <TotalLine label="Round off" value={rupees(d.roundOff)} /> : null}
              <TotalLine label="Total" value={rupees(d.total)} big />
              {d.kind === "invoice" || d.kind === "bill" ? <TotalLine label={isBill ? "Paid" : "Received"} value={rupees(d.paid)} tone={t.receive.text} /> : null}
              {unpaid ? <TotalLine label="Balance" value={rupees(d.outstanding)} tone={t.pay.text} /> : null}
            </Card>
            {d.kind === "invoice" && d.status === "confirmed" ? (
              <Card title="e-Way bill">
                {eway ? <Row first title={eway.billNo || "Pending"} sub={`${eway.status === "draft" ? "Pending" : eway.status === "cancelled" ? "Cancelled" : "Generated"}${eway.vehicleNo ? ` · ${eway.vehicleNo}` : ""}`} href={`/sales/eway/${eway.id}`} />
                  : <Button kind="ghost" label="Create e-way bill" onPress={() => void makeEway(d)} />}
              </Card>
            ) : null}
            {details.length ? <Card title="Details">{details.map(([k, v]) => { const agent = k === "Agent" && d.agentId ? d.agentId : ""; return <Pressable key={k} disabled={!agent} accessibilityRole={agent ? "link" : undefined} onPress={() => go(`/agents/${agent}`)} style={{ flexDirection: "row", justifyContent: "space-between", alignItems: "center", gap: 16, minHeight: agent ? 32 : undefined }}><Txt size={13} tone={t.muted}>{k}</Txt><Txt size={14} weight="600" tone={agent ? t.primary : undefined} style={{ flexShrink: 1, textAlign: "right" }}>{v}</Txt></Pressable>; })}<DispatchEdit d={d} onSaved={load.reload} /></Card> : null}
            <Files kind="sales_doc" id={d.id} canEdit={access.can("sales", "edit")} />
            {d.payments.length > 0 ? <Card title={isBill ? "Payments made" : "Payments received"}>{d.payments.map((p, i) => <Row key={p.id} first={i === 0} href={`/payment/${p.id}`} title={p.number || "Payment"} sub={`${shortDate(p.date)} · ${p.mode}`} next right={rupees(p.amount)} />)}</Card> : null}
            {d.kind === "invoice" || d.kind === "bill" ? <BillHistory id={d.id} tick={d} /> : null}
          </>
        );
      }}</Async>
    </Screen>
  );
}
