import { usePaper } from "../../lib/archive-list";
import { useState } from "react";
import { Share, View } from "react-native";
import { router, useLocalSearchParams, type Href } from "expo-router";
import type { SalesDoc } from "@dhagabook/shared";
import { useAccess } from "../../lib/access";
import { BillHistory } from "../../lib/bill-edit";
import { PoRows } from "../../lib/doc-links";
import { api } from "../../lib/client";
import { Files } from "../../lib/party-parts";
import { friendlyError } from "../../lib/errors";
import { useLoad } from "../../lib/hooks";
import { inr, rupees, shortDate, todayIso } from "../../lib/format";
import { downloadPdf } from "../../lib/sales-pdf";
import { billState } from "../../lib/purchase-calc";
import { DocHead, HeadFigures, IconActions } from "../../lib/doc-head";
import { payHref } from "../../lib/purchase-bits";
import { ActionSheet, ConfirmSheet, InfoSheet } from "../../lib/sheets";
import { Async, Button, Card, IconButton, Note, Row, Screen, Txt, go, t } from "../../lib/ui";


/** One vendor bill: lines, GST, due date, payments, pay, debit note, share, print, duplicate, cancel. */
export default function VendorBill() {
  const { id, changed } = useLocalSearchParams<{ id: string; changed?: string }>();
  const access = useAccess(), canEdit = access.can("sales", "edit");
  const load = useLoad(() => api.get<SalesDoc>(`/purchase/docs/${id}`), [id]);
  const [menu, setMenu] = useState(false);
  const [cancel, setCancel] = useState(false);
  const [blocked, setBlocked] = useState(""), [noEdit, setNoEdit] = useState("");
  const d0 = load.data;
  const mayEdit = d0?.status === "confirmed" && access.can("purchase", "edit");
  /** Opens the bill to correct it, or says why it can no longer be changed. */
  const editBill = () => { if (d0?.editBlock) setNoEdit(d0.editBlock); else go(`/purchase/new?edit=${id}`); };
  async function startCancel() {
    try {
      const { blockers } = await api.get<{ blockers: { text: string }[] }>(`/sales/docs/${id}/delete-check`);
      if (blockers.length > 0) return setBlocked(blockers.slice(0, 3).map((b) => b.text).join("\n\n"));
      setCancel(true);
    } catch (x) { setBlocked(friendlyError(x)); }
  }
  const paper = usePaper("bill", "purchase", d0, load.reload);
  const [pdfBusy, setPdfBusy] = useState(false), [pdfError, setPdfError] = useState("");
  async function pdf(number: string) {
    setPdfBusy(true); setPdfError("");
    try { await downloadPdf(id, true, number); } catch (x) { setPdfError(`Could not make the PDF. ${friendlyError(x)}`); } finally { setPdfBusy(false); }
  }
  return (
    <Screen title="Purchase bill" back="/purchase" refresh={load}
      right={d0 ? <IconButton glyph="more" label="More actions" onPress={() => setMenu(true)} /> : undefined}>
      <ActionSheet visible={menu} onClose={() => setMenu(false)} title={d0?.number} actions={[
        ...(mayEdit ? [{ label: "Edit bill", onPress: editBill }] : []),
        { label: "Duplicate bill", onPress: () => router.push(`/purchase/new?copy=${id}` as Href) },
        { label: "Download PDF", onPress: () => void pdf(load.data?.number ?? "") },
        ...paper.actions,
        ...(d0?.status !== "cancelled" ? [{ label: "Cancel bill", danger: true, onPress: () => void startCancel() }] : []),
      ]} />
      <ConfirmSheet visible={cancel} onClose={() => setCancel(false)} title={`Cancel bill ${d0?.number ?? ""}?`} message="Stock taken in by this bill goes back out and the amount leaves your books. This cannot be undone." confirmLabel="Cancel bill"
        reason={{ label: "Why are you cancelling?", required: true }} onConfirm={async (reason) => { await api.post(`/sales/docs/${id}/cancel`, { reason }); load.reload(); }} />
      <InfoSheet visible={!!blocked} title="Cannot cancel yet" message={blocked} onClose={() => setBlocked("")} />
      <InfoSheet visible={!!noEdit} title="This bill cannot be changed" message={noEdit} onClose={() => setNoEdit("")} />
      {paper.note}
      {pdfError ? <Note bad>{pdfError}</Note> : null}
      <Async load={load}>{(d) => {
        const st = billState(d, todayIso());
        const live = d.status !== "cancelled" && d.status !== "draft";
        const debits = d.related.filter((r) => r.kind === "debit_note" && r.status !== "cancelled");
        const msg = `Bill ${d.number}${d.vendorBillNo ? ` (purchase bill ${d.vendorBillNo})` : ""} from ${d.partyName}, ${shortDate(d.date, true)}, total ${rupees(d.total)}${d.outstanding > 0 ? `, ${rupees(d.outstanding)} to pay` : ", paid"}.`;
        const taxLines = d.igst > 0 ? [["IGST", d.igst]] as const : [["CGST", d.cgst], ["SGST", d.sgst]] as const;
        return (
          <>
            {changed ? <View style={{ backgroundColor: t.receive.bg, borderRadius: 14, padding: 12 }}><Txt size={14} weight="600" tone={t.receive.text}>Changes saved.</Txt></View> : null}
            <DocHead partyId={d.partyId} party={d.partyName} number={d.number} date={shortDate(d.date, true)} total={rupees(d.total)} chip={st}>
              {d.vendorBillNo ? <Txt size={13} tone={t.muted}>Supplier bill no. {d.vendorBillNo}</Txt> : null}
              {live && d.outstanding > 0 ? <HeadFigures items={[...(d.paid > 0 ? [{ label: "Paid", value: rupees(d.paid), tone: t.receive.text }] : []), { label: "To pay", value: rupees(d.outstanding), tone: t.pay.text }, ...(d.dueDate ? [{ label: "Due by", value: shortDate(d.dueDate, true), tone: st.label === "Overdue" ? t.alert : undefined }] : [])]} /> : null}
              {d.status === "cancelled" ? <Note bad>Cancelled{d.cancelReason ? `: ${d.cancelReason}` : ""}</Note> : null}
              {d.reverseCharge ? <Note>Reverse charge: you pay the GST.</Note> : null}
            </DocHead>
            {live && d.outstanding > 0 ? <Button label="Pay supplier" onPress={() => go(payHref(d))} /> : null}
            {live ? <IconActions items={[
              { icon: "download", label: "PDF", busy: pdfBusy, onPress: () => void pdf(d.number) },
              mayEdit && { icon: "edit", label: "Edit", onPress: editBill },
              { icon: "share", label: "Share", onPress: () => void Share.share({ message: msg }) },
              { icon: "swap", label: "Return", onPress: () => go(`/purchase/debit-notes/new?bill=${d.id}`) },
            ]} /> : null}
            {d.purchaseOrders?.length ? <Card title="Linked documents"><PoRows list={d.purchaseOrders} label first /></Card> : null}
            <Card title={`Items (${d.lines.length})`}>
              {d.lines.map((l, i) => (
                <Row key={l.id} first={i === 0} title={l.name || l.label} sub={`${inr(l.qty)}${l.unit ? ` ${l.unit}` : ""} x ${rupees(l.rate)}${l.discPct ? ` less ${l.discPct}%` : ""} · GST ${l.taxPct}%${l.hsn ? ` · HSN ${l.hsn}` : ""}`} right={rupees(l.taxable + l.tax)} rightSub={`GST ${rupees(l.tax)}`} />
              ))}
            </Card>
            <Card title="GST and total">
              <Line l="Taxable value" v={rupees(d.subtotal)} />
              {taxLines.map(([l, v]) => <Line key={l} l={l} v={rupees(v)} />)}
              {d.cess > 0 ? <Line l="Cess" v={rupees(d.cess)} /> : null}
              {d.tcs > 0 ? <Line l="TCS" v={rupees(d.tcs)} /> : null}
              {d.roundOff !== 0 ? <Line l="Round off" v={rupees(d.roundOff)} /> : null}
              <Line l="Total" v={rupees(d.total)} big />
            </Card>
            <Card title="Payments">
              {d.payments.length === 0 ? <Note>No payment made yet.</Note> : d.payments.map((p, i) => <Row key={p.id} first={i === 0} title={p.number} sub={`${shortDate(p.date, true)} · ${p.mode}`} next right={rupees(p.amount)} href={`/payment/${p.id}`} />)}
            </Card>
            {debits.length > 0 ? (
              <Card title="Purchase returns">
                {debits.map((r, i) => <Row key={r.id} first={i === 0} title={r.number} next right={rupees(r.total)} href={`/purchase/debit-notes/${r.id}`} />)}
              </Card>
            ) : null}
            <BillHistory id={d.id} tick={d} />
            <Files kind="sales_doc" id={d.id} canEdit={canEdit} />
            {d.note ? <Card title="Notes"><Txt>{d.note}</Txt></Card> : null}
            {d.status === "draft" ? <Button label="Edit draft" onPress={() => go(`/purchase/new?draft=${d.id}`)} /> : null}
          </>
        );
      }}</Async>
    </Screen>
  );
}

const Line = ({ l, v, big }: { l: string; v: string; big?: boolean }) => (
  <View style={{ flexDirection: "row", justifyContent: "space-between", minHeight: 22, alignItems: "center" }}>
    <Txt size={big ? 15 : 14} weight={big ? "700" : "400"} tone={big ? t.ink : t.muted}>{l}</Txt><Txt size={big ? 17 : 14} weight="700">{v}</Txt>
  </View>
);
