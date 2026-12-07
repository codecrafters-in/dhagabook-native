import { useState } from "react";
import { View } from "react-native";
import { GSP_NOTE, type EInvoiceList, type EWayBillList, type Gstr1, type Gstr3b } from "@dhagabook/shared";
import { api } from "../lib/client";
import { useLoad } from "../lib/hooks";
import { monthOf, shortDate, todayIso } from "../lib/format";
import { Async, Button, Card, Note, Row, Screen, Txt, t } from "../lib/ui";

const month = monthOf(todayIso());

export default function Gst() {
  const load = useLoad(async () => {
    const [ei, ew, g1, g3] = await Promise.all([
      api.get<EInvoiceList>("/e-invoices", { month }), api.get<EWayBillList>("/e-way-bills"),
      api.get<Gstr1>("/reports/gstr1", { month }), api.get<Gstr3b>("/reports/gstr3b", { month }),
    ]);
    return { ei, ew, g1, g3 };
  });
  const [msg, setMsg] = useState("");
  const [busy, setBusy] = useState(false);

  async function create(ids: string[]) {
    setBusy(true); setMsg("");
    try { await api.post("/e-invoices", { docIds: ids }); setMsg(`Requested. ${GSP_NOTE}`); load.reload(); } catch (x) { setMsg((x as Error).message); } finally { setBusy(false); }
  }
  return (
    <Screen title="GST and e-way" back="/menu">
      <Async load={load}>{({ ei, ew, g1, g3 }) => {
        const pending = ei.rows.filter((r) => r.status === "pending");
        return (
          <>
            <View style={{ flexDirection: "row", gap: 10 }}>
              <Stat label="e-Invoice pending" n={ei.pending} />
              <Stat label="E-way ends today" n={ew.endingToday} />
            </View>
            <Button label={`Create ${pending.length} e-invoices`} busy={busy} disabled={pending.length === 0} onPress={() => void create(pending.map((r) => r.docId))} />
            {msg ? <Note>{msg}</Note> : null}
            <Card title="e-Way bills">
              {ew.rows.length === 0 ? <Note>No e-way bills yet.</Note> : ew.rows.slice(0, 10).map((r, i) => (
                <Row key={r.id} first={i === 0} title={r.billNo || "Draft"} sub={`${r.party} · ${r.vehicleNo}`} right={r.status} rightSub={r.validTill ? `till ${shortDate(r.validTill)}` : undefined} />
              ))}
            </Card>
            <Card title="Returns">
              <Row first title="GSTR-1" sub={`Due ${shortDate(g1.due)}`} right={g1.issues.length ? `${g1.issues.length} to fix` : "Ready"} href="/reports" />
              <Row title="GSTR-3B" sub={`Due ${shortDate(g3.due)}`} right="Ready" href="/reports" />
            </Card>
          </>
        );
      }}</Async>
    </Screen>
  );
}

const Stat = ({ label, n }: { label: string; n: number }) => (
  <View style={{ flex: 1, backgroundColor: t.surface, borderWidth: 1, borderColor: t.line, borderRadius: 16, padding: 14 }}>
    <Txt size={12} weight="600" tone={t.muted}>{label}</Txt><Txt size={26} weight="700">{n}</Txt>
  </View>
);
