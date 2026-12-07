import { useState } from "react";
import { Linking } from "react-native";
import { router } from "expo-router";
import type { AccountInfo, OpenBill, PartyListItem } from "@dhagabook/shared";
import { api, idemKey } from "../lib/client";
import { useDebounced, useLoad } from "../lib/hooks";
import { rupees, shortDate } from "../lib/format";
import { Button, Card, Chips, Field, Note, Row, Screen } from "../lib/ui";

type Mode = "cash" | "upi" | "bank" | "cheque";

export default function Payment() {
  const [party, setParty] = useState<PartyListItem | null>(null);
  const [q, setQ] = useState("");
  const dq = useDebounced(q);
  const [amount, setAmount] = useState("");
  const [mode, setMode] = useState<Mode>("cash");
  const [thanks, setThanks] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const hits = useLoad(() => (dq.length > 1 && !party ? api.get<PartyListItem[]>("/parties/search", { q: dq }) : Promise.resolve([])), [dq, party?.id]);
  const bills = useLoad(() => (party ? api.get<OpenBill[]>(`/parties/${party.id}/open-bills`) : Promise.resolve([])), [party?.id]);

  async function save() {
    if (!party) return;
    setBusy(true); setError("");
    try {
      const accounts = await api.get<AccountInfo[]>("/accounts");
      const acc = accounts.find((a) => a.book === "gst" && a.kind === (mode === "cash" ? "cash" : "bank")) ?? accounts[0];
      if (!acc) throw new Error("Add a cash or bank account on the web app first.");
      await api.post("/payments", { kind: "receipt", mode, partyId: party.id, accountId: acc.id, amount: Number(amount), book: "gst" }, idemKey());
      if (thanks && party.phone) {
        const p = party.phone.replace(/\D/g, "");
        void Linking.openURL(`https://wa.me/${p.length === 10 ? `91${p}` : p}?text=${encodeURIComponent(`Thank you for your payment of ${rupees(Number(amount))}.`)}`);
      }
      router.replace("/home");
    } catch (x) { setError((x as Error).message); } finally { setBusy(false); }
  }

  return (
    <Screen title="Receive payment" back="/home">
      <Card title="Customer">
        {party ? <Row first title={party.name} right="Change" onPress={() => setParty(null)} /> : (
          <>
            <Field value={q} onChangeText={setQ} placeholder="Search customer" />
            {(hits.data ?? []).map((p, i) => <Row key={p.id} first={i === 0} title={p.name} sub={p.city} onPress={() => setParty(p)} />)}
          </>
        )}
      </Card>
      <Field label="Amount" value={amount} onChangeText={setAmount} keyboardType="decimal-pad" placeholder="₹0" />
      <Chips value={mode} onChange={setMode} items={[{ value: "cash", label: "Cash" }, { value: "upi", label: "UPI" }, { value: "bank", label: "Bank" }, { value: "cheque", label: "Cheque" }]} />
      <Card title="Settle against">
        {(bills.data ?? []).length === 0 ? <Note>{party ? "No open bills. The amount is kept as an advance." : "Pick a customer to see their open bills."}</Note>
          : (bills.data ?? []).map((b, i) => <Row key={b.id} first={i === 0} title={b.ref} sub={`${shortDate(b.date)} · due ${shortDate(b.due)}`} right={rupees(b.outstanding)} rightSub="pending" />)}
        {(bills.data ?? []).length > 0 ? <Note>The oldest bills are settled first.</Note> : null}
      </Card>
      <Chips value={thanks ? "on" : "off"} onChange={(v) => setThanks(v === "on")} items={[{ value: "off", label: "No thank-you" }, { value: "on", label: "Send thank-you on WhatsApp" }]} />
      {error ? <Note bad>{error}</Note> : null}
      <Button label="Save payment" onPress={save} busy={busy} disabled={!party || !(Number(amount) > 0)} />
    </Screen>
  );
}
