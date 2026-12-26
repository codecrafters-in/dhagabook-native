import { useState } from "react";
import { View } from "react-native";
import { whatsappNumber, type ProductListItem } from "@dhagabook/shared";
import { useAccess } from "./access";
import { friendlyError } from "./errors";
import { withPhoto } from "./product-logic";
import { PartyDropdown, type PickedParty } from "./sales-party-picker";
import { sendPhotos, sharePhotos } from "./share-photos";
import { Button, Note, Txt, t } from "./ui";
import { Sheet } from "./ui-sales";

const photos = (n: number) => `${n} photo${n === 1 ? "" : "s"}`;

/** Share the photos of the chosen products: with the phone's own WhatsApp, or from the company's connected number. Mount it when it opens. */
export function SharePhotosSheet({ items, onClose, onDone }: { items: ProductListItem[]; onClose: () => void; onDone: () => void }) {
  const access = useAccess();
  const [to, setTo] = useState<PickedParty | null>(null);
  const [sent, setSent] = useState<string[]>([]);
  const [busy, setBusy] = useState<"" | "phone" | "business">("");
  const [err, setErr] = useState("");
  const ready = withPhoto(items), left = ready.filter((p) => !sent.includes(p.id));
  const none = items.length - ready.length;
  const peer = whatsappNumber(to?.phone), finished = sent.length > 0 && !left.length;

  async function run(how: "phone" | "business") {
    setBusy(how); setErr("");
    try {
      // The sheet stays open under the share screen: iOS cannot open one while the other is closing.
      if (how === "phone") { await sharePhotos(ready); onDone(); return; }
      setErr(await sendPhotos(peer, left, (ids) => setSent((s) => [...s, ...ids])));
    } catch (x) { setErr(friendlyError(x)); } finally { setBusy(""); }
  }

  return (
    <Sheet visible title={`Share ${photos(ready.length)}`} onClose={() => { if (!busy) (finished ? onDone : onClose)(); }}>
      {none ? <Note>{`${none} of the chosen products ${none === 1 ? "has" : "have"} no photo and will be left out.`}</Note> : null}
      <Button icon="share" label="Share on WhatsApp" busy={busy === "phone"} disabled={!ready.length || !!busy} onPress={() => void run("phone")} />
      <Txt size={13} tone={t.muted}>Opens your phone's share screen. Choose WhatsApp, then any person or group.</Txt>
      {access.can("crm", "create") ? (
        <View style={{ gap: 10, borderTopWidth: 1, borderTopColor: t.line, paddingTop: 14, marginTop: 6 }}>
          <Txt size={15} weight="700">Send from your business number</Txt>
          <PartyDropdown kind="customer" value={to} onChange={(p) => { setTo(p); setSent([]); setErr(""); }} extra={peer ? `+${peer}` : "No phone number"} />
          {to && !peer ? <Note bad>{`${to.name} has no phone number. Add one on the customer first.`}</Note> : null}
          {finished ? <Note>{`${photos(sent.length)} sent to ${to?.name ?? "the customer"}.`}</Note>
            : <Button kind="ghost" icon="chat" label={sent.length ? `Send the other ${left.length}` : `Send ${photos(ready.length)}`} busy={busy === "business"} disabled={!peer || !ready.length || !!busy} onPress={() => void run("business")} />}
          <Txt size={13} tone={t.muted}>No template needed, but the customer must have messaged this number in the last 24 hours.</Txt>
        </View>
      ) : null}
      {err ? <Note bad>{sent.length ? `${photos(sent.length)} sent. ${err}` : err}</Note> : null}
    </Sheet>
  );
}
