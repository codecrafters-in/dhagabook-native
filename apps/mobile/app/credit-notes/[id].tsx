import { usePaper } from "../../lib/archive-list";
import { useState } from "react";
import { Share } from "react-native";
import { useFocusEffect, useLocalSearchParams } from "expo-router";
import { useCallback } from "react";
import type { SalesDoc } from "@dhagabook/shared";
import { PartyLink } from "../../lib/doc-links";
import { api } from "../../lib/client";
import { friendlyError } from "../../lib/errors";
import { useLoad } from "../../lib/hooks";
import { inr, rupees, shortDate } from "../../lib/format";
import { downloadPdf } from "../../lib/sales-pdf";
import { taxByRate } from "../../lib/sales-calc";
import { ActionSheet, ConfirmSheet, InfoSheet } from "../../lib/sheets";
import { CopyNumber, TotalLine } from "../../lib/ui-sales";
import { Actions, Async, Badge, Button, Card, IconButton, Note, Row, Screen, Txt, go, t } from "../../lib/ui";

/** One credit note: what came back, the GST, what it was against, and how to refund or adjust it. */
export default function CreditNoteDetail() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const load = useLoad(() => api.get<SalesDoc>(`/sales/docs/${id}`), [id]);
  useFocusEffect(useCallback(() => { load.reload(); }, [id]));
  const [menu, setMenu] = useState(false);
  const [cancel, setCancel] = useState(false);
  const [blocked, setBlocked] = useState("");
  const [pdfBusy, setPdfBusy] = useState(false);
  const [msg, setMsg] = useState("");

  async function startCancel() {
    try {
      const { blockers } = await api.get<{ blockers: { text: string }[] }>(`/sales/docs/${id}/delete-check`);
      if (blockers.length > 0) return setBlocked(blockers.slice(0, 3).map((b) => b.text).join("\n\n"));
      setCancel(true);
    } catch (x) { setBlocked(friendlyError(x)); }
  }
  async function pdf(d: SalesDoc) {
    setPdfBusy(true); setMsg("");
    try { await downloadPdf(d.id, false, d.number); } catch (x) { setMsg(`Could not make the PDF. ${friendlyError(x)}`); } finally { setPdfBusy(false); }
  }
  const d0 = load.data;
  const paper = usePaper("credit_note", "sales", d0, load.reload);
  return (
    <Screen title="Sale return" back="/credit-notes" refresh={load} right={d0 ? <IconButton glyph="more" label="More" onPress={() => setMenu(true)} /> : undefined}>
      {paper.note}
      <Async load={load}>{(d) => {
        const gst = taxByRate(d.lines);
        const cancelled = d.status === "cancelled";
        return (
          <>
            <Card>
              <CopyNumber text={d.number} />
              <PartyLink id={d.partyId} name={d.partyName} />
              <Txt size={13} tone={t.muted}>{shortDate(d.date, true)}{d.against ? ` · against ${d.against}` : ""}</Txt>
              {d.note ? <Txt size={13} tone={t.muted}>Reason: {d.note}</Txt> : null}
              <Badge label={cancelled ? "Cancelled" : d.outstanding > 0 ? `${rupees(d.outstanding)} still to settle` : "Settled"} tone={cancelled ? "muted" : d.outstanding > 0 ? "warn" : "good"} />
              {cancelled && d.cancelReason ? <Note>Cancelled: {d.cancelReason}</Note> : null}
            </Card>
            <Card title="Items">
              {d.lines.map((l, i) => <Row key={l.id} first={i === 0} title={l.label || l.name} sub={`${inr(l.qty)} ${l.unit} x ${rupees(l.rate)}${l.taxPct ? ` · GST ${l.taxPct}%` : ""}`} right={rupees(l.taxable + l.tax)} />)}
              {d.lines.length === 0 ? <Note>This note is a value adjustment with no items.</Note> : null}
            </Card>
            <Card title="Amount">
              <TotalLine label="Taxable value" value={rupees(d.subtotal)} />
              {gst.filter((g) => g.rate > 0).map((g) => <TotalLine key={g.rate} sub label={`GST ${g.rate}% on ${rupees(g.taxable)}`} value={rupees(g.tax)} />)}
              {d.igst > 0 ? <TotalLine label="IGST" value={rupees(d.igst)} /> : d.cgst + d.sgst > 0 ? <><TotalLine label="CGST" value={rupees(d.cgst)} /><TotalLine label="SGST" value={rupees(d.sgst)} /></> : null}
              {d.roundOff ? <TotalLine label="Round off" value={rupees(d.roundOff)} /> : null}
              <TotalLine big label="Credit total" value={rupees(d.total)} />
            </Card>
            {d.againstId ? <Card title="Against"><Row first title={d.against ?? "Bill"} sub="Open the bill" href={`/invoice/${d.againstId}`} /></Card> : null}
            {msg ? <Note bad>{msg}</Note> : null}
            <Actions>
              <Button kind="ghost" label="Download PDF" busy={pdfBusy} onPress={() => void pdf(d)} />
              <Button kind="ghost" label="Share" onPress={() => void Share.share({ message: `Sale return ${d.number} for ${rupees(d.total)}${d.against ? ` against ${d.against}` : ""}. ${d.partyName}` })} />
            </Actions>
            {!cancelled && d.outstanding > 0 ? <Button label="Refund or adjust" onPress={() => go(`/payment?kind=payment&partyId=${d.partyId}`)} /> : null}
            <ActionSheet visible={menu} title={d.number} onClose={() => setMenu(false)} actions={[...paper.actions, ...(cancelled ? [] : [{ label: "Cancel sale return", danger: true, onPress: () => void startCancel() }])]} />
            <InfoSheet visible={!!blocked} title="Cannot cancel yet" message={blocked} onClose={() => setBlocked("")} />
            <ConfirmSheet visible={cancel} title="Cancel this sale return?" message="The goods go out of stock again and the customer's balance goes back." confirmLabel="Cancel sale return" reason={{ label: "Reason", required: true }}
              onConfirm={async (reason) => { await api.post(`/sales/docs/${id}/cancel`, { reason }); load.reload(); }} onClose={() => setCancel(false)} />
          </>
        );
      }}</Async>
    </Screen>
  );
}
