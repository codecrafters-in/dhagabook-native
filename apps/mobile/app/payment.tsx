import { useState } from "react";
import { Linking } from "react-native";
import { useLocalSearchParams } from "expo-router";
import { whatsappLink, type AccountInfo, type OpenBill, type PartyDetail } from "@dhagabook/shared";
import { api, idemKey } from "../lib/client";
import { useLoad } from "../lib/hooks";
import { parseAmount } from "../lib/forms";
import { rupees, shortDate } from "../lib/format";
import { PartyPicker, type PickedParty } from "../lib/party-picker";
import { Button, Card, Chips, Field, Note, Row, Screen, goBack } from "../lib/ui";

type Mode = "cash" | "upi" | "bank" | "cheque";

/** Receive money from a customer (default) or pay a vendor (`?kind=payment`). `partyId`, `againstId` and `amount` prefill it from a bill or party. */
export default function Payment() {
  const p = useLocalSearchParams<{ kind?: string; partyId?: string; againstId?: string; amount?: string }>();
  const paying = p.kind === "payment";
  const [party, setParty] = useState<PickedParty | null>(null);
  const [amount, setAmount] = useState(p.amount ?? "");
  const [mode, setMode] = useState<Mode>("cash");
  const [thanks, setThanks] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const pre = useLoad(async () => {
    if (!p.partyId) return null;
    const d = await api.get<PartyDetail>(`/parties/${p.partyId}`);
    setParty((cur) => cur ?? { id: d.id, name: d.name, phone: d.phone });
    return d;
  }, [p.partyId]);
  const bills = useLoad(() => (party ? api.get<OpenBill[]>(`/parties/${party.id}/open-bills`, { kind: paying ? "payment" : "receipt" }) : Promise.resolve([])), [party?.id, paying]);
  const amt = parseAmount(amount);
  const open = bills.data ?? [];

  async function save() {
    if (!party || !amt) return;
    setBusy(true); setError("");
    try {
      const accounts = await api.get<AccountInfo[]>("/accounts");
      const acc = accounts.find((a) => a.book === "gst" && !a.archived && a.kind === (mode === "cash" ? "cash" : "bank")) ?? accounts.find((a) => !a.archived) ?? accounts[0];
      if (!acc) throw new Error("Add a cash or bank account on the web app first.");
      await api.post("/payments", { kind: paying ? "payment" : "receipt", mode, partyId: party.id, accountId: acc.id, amount: amt, book: "gst", ...(p.againstId ? { againstId: p.againstId } : {}) }, idemKey());
      if (thanks && !paying && party.phone) void Linking.openURL(whatsappLink(party.phone, `Thank you for your payment of ${rupees(amt)}.`));
      goBack("/home");
    } catch (x) { setError((x as Error).message); } finally { setBusy(false); }
  }

  return (
    <Screen title={paying ? "Pay vendor" : "Receive payment"} back="/home">
      <PartyPicker kind={paying ? "vendor" : "customer"} value={party} onChange={setParty} />
      {pre.error ? <Note bad>{pre.error.message}</Note> : null}
      <Field label="Amount" value={amount} onChangeText={setAmount} keyboardType="decimal-pad" placeholder="₹0" />
      <Chips value={mode} onChange={setMode} items={[{ value: "cash", label: "Cash" }, { value: "upi", label: "UPI" }, { value: "bank", label: "Bank" }, { value: "cheque", label: "Cheque" }]} />
      <Card title="Settle against">
        {open.length === 0 ? <Note>{party ? "No open bills. The amount is kept as an advance." : `Pick a ${paying ? "vendor" : "customer"} to see open bills.`}</Note>
          : open.map((b, i) => <Row key={b.id} first={i === 0} title={b.ref} sub={`${shortDate(b.date)} · due ${shortDate(b.due)}`} right={rupees(b.outstanding)} rightSub="pending" onPress={() => setAmount(String(b.outstanding))} />)}
        {open.length > 0 ? <Note>{p.againstId ? "This bill is settled first." : "The oldest bills are settled first. Tap a bill to fill its amount."}</Note> : null}
      </Card>
      {!paying ? <Chips value={thanks ? "on" : "off"} onChange={(v) => setThanks(v === "on")} items={[{ value: "off", label: "No thank-you" }, { value: "on", label: "Thank-you on WhatsApp" }]} /> : null}
      {error ? <Note bad>{error}</Note> : null}
      <Button label={paying ? "Save payment" : "Save receipt"} onPress={() => void save()} busy={busy} disabled={!party || !amt} />
    </Screen>
  );
}
