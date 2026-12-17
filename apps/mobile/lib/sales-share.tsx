import { useEffect, useState } from "react";
import { Linking, View } from "react-native";
import { fillTemplate, whatsappLink, whatsappNumber, type SalesDoc } from "@dhagabook/shared";
import { friendlyError } from "./errors";
import { downloadPdf } from "./sales-pdf";
import { loadWaSetup, pickTemplate, sendTemplateDoc, shareText, templateValues, type WaSetup } from "./sales-send";
import { Sheet } from "./ui-sales";
import { Button, Field, Note, Txt, t } from "./ui";

/** Send a document on WhatsApp through the API (approved template + PDF), to a number you can change first. Falls back to opening WhatsApp with the message when no template is set up. */
export function ShareSheet({ d, bill, label, visible, onClose }: { d: SalesDoc; bill: boolean; label: string; visible: boolean; onClose: () => void }) {
  const [to, setTo] = useState(d.partyPhone);
  const [setup, setSetup] = useState<WaSetup | null>(null);
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<{ text: string; bad?: boolean } | null>(null);
  useEffect(() => { if (visible) { setTo(d.partyPhone); setMsg(null); setSetup(null); void loadWaSetup().then(setSetup, () => setSetup({ connected: false, templates: [], company: "" })); } }, [visible, d.partyPhone]);
  const tpl = setup ? pickTemplate(setup.templates, d.kind) : null;
  const [edited, setEdited] = useState<string[] | null>(null);
  useEffect(() => { setEdited(null); }, [tpl?.id, visible]);
  const vars = edited ?? (tpl && setup ? templateValues(tpl, d, setup.company) : []);
  const digits = to.replace(/\D/g, "");
  const ok = digits.length >= 10;
  const dest = ok ? `+${whatsappNumber(to)}` : "";
  const text = shareText(d, label);

  async function send() {
    if (!tpl) return;
    setBusy(true); setMsg(null);
    try {
      const err = await sendTemplateDoc(d, bill, tpl, to, vars);
      setMsg(err ? { text: err, bad: true } : { text: `Sent to ${dest} with the "${tpl.name}" template.` });
    } catch (x) { setMsg({ text: friendlyError(x), bad: true }); } finally { setBusy(false); }
  }
  async function pdf() {
    setBusy(true); setMsg(null);
    try { await downloadPdf(d.id, bill, d.number); } catch (x) { setMsg({ text: `Could not make the PDF. ${friendlyError(x)}`, bad: true }); } finally { setBusy(false); }
  }

  return (
    <Sheet visible={visible} title={`Send ${d.number} on WhatsApp`} onClose={onClose}>
      <Field label="Send to (phone number)" value={to} onChangeText={setTo} keyboardType="phone-pad" placeholder="10-digit mobile number" />
      <Txt size={13} tone={ok ? t.muted : t.alert}>{ok ? `This goes to ${dest}. Change the number above if it is wrong.` : "Enter the customer's WhatsApp number."}</Txt>
      {!setup ? <Note>Checking WhatsApp...</Note> : tpl ? (
        <>
          <View style={{ backgroundColor: t.bg, borderRadius: 14, padding: 12, gap: 6 }}>
            <Txt size={12} weight="600" tone={t.muted}>{`Template "${tpl.name}"${tpl.headerFormat === "DOCUMENT" ? " with the PDF attached" : ""}`}</Txt>
            <Txt size={14}>{fillTemplate(tpl.body, vars)}</Txt>
          </View>
          {vars.map((v, i) => <Field key={i} label={`Value ${i + 1} in the message`} value={v} onChangeText={(x) => setEdited(vars.map((y, j) => (j === i ? x : y)))} autoCapitalize="none" />)}
          <Button label="Send now" onPress={() => void send()} busy={busy} disabled={!ok} />
        </>
      ) : (
        <>
          <Note>{setup.connected ? `No approved template named "${(label.toLowerCase() === "invoice" ? "invoice_ready" : "your document")}" yet. Create it in WhatsApp, Templates on the web app. For now WhatsApp opens with the message.` : "WhatsApp is not connected for this company, so it cannot be sent from here. WhatsApp opens with the message instead."}</Note>
          <View style={{ backgroundColor: t.bg, borderRadius: 14, padding: 12 }}><Txt size={14}>{text}</Txt></View>
          <Button label="Open WhatsApp" onPress={() => void Linking.openURL(whatsappLink(to, text))} disabled={!ok} />
        </>
      )}
      {msg ? <Note bad={msg.bad}>{msg.text}</Note> : null}
      <Button kind="ghost" label="Download or share PDF" onPress={() => void pdf()} busy={busy} />
    </Sheet>
  );
}
