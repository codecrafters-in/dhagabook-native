import { useState } from "react";
import { Share, View } from "react-native";
import type { LedgerGroup, LedgerRow, LedgerTotals } from "@dhagabook/shared";
import { ledgerHref } from "../lib/party-logic";
import { api } from "../lib/client";
import { useLoad } from "../lib/hooks";
import { Paged } from "../lib/list";
import { statementText, statementWindow } from "../lib/ledger-logic";
import { PartyDropdown, type PickedParty } from "../lib/sales-party-picker";
import { rupees, shortDate } from "../lib/format";
import { Actions, Async, Button, Card, Chips, Empty, Field, Row, Screen, Txt, t } from "../lib/ui";
import { DateField } from "../lib/ui-forms";

const ACC = [
  { id: "debtors", key: "debtors", label: "Customers (debtors)" }, { id: "creditors", key: "creditors", label: "Suppliers (creditors)" }, { id: "cash", key: "cash", label: "Cash in hand" }, { id: "bank", key: "bank", label: "Bank accounts" },
  { id: "sales", key: "sales", label: "Sales (before GST)" }, { id: "purchases", key: "purchases", label: "Purchases (before GST)" }, { id: "expenses", key: "expenses", label: "Expenses" },
] as const;

/** Ledger: every account at a glance, or one party's statement with running balance. */
export default function Ledger() {
  const [mode, setMode] = useState<"accounts" | "party">("accounts");
  const [find, setFind] = useState("");
  return (
    <Screen title="Ledger" top={<>
      <Chips value={mode} onChange={setMode} items={[{ value: "accounts", label: "Accounts" }, { value: "party", label: "Party statement" }]} />
      {mode === "accounts" ? <Field value={find} onChangeText={setFind} placeholder="Search by name" /> : null}
    </>}>
      {mode === "accounts" ? <Accounts find={find} setFind={setFind} /> : <Statement />}
    </Screen>
  );
}

/** While searching, only the names found are shown; the totals come back when the search is empty. */
function Accounts({ find, setFind }: { find: string; setFind: (v: string) => void }) {
  const [sel, setSel] = useState<string>("debtors");
  const tot = useLoad(() => api.get<LedgerTotals>("/reports/ledger-totals", { book: "gst" }));
  const grp = useLoad(() => api.get<LedgerGroup>("/reports/ledger-group", { group: sel, book: "gst" }), [sel]);
  return (
    <>
      {find.trim() ? null : <Async load={tot}>{(x) => (
        <Card>{ACC.map((a, i) => <Row key={a.id} first={i === 0} title={a.label} onPress={() => { setSel(a.id); setFind(""); }} right={<Txt size={14} weight={sel === a.id ? "700" : "500"} tone={sel === a.id ? t.primary : t.ink}>{rupees(x[a.key])}</Txt>} />)}</Card>
      )}</Async>}
      <Async load={grp}>{(g) => {
        const rows = g.rows.filter((r) => !find.trim() || r.label.toLowerCase().includes(find.trim().toLowerCase()));
        const last = g.head.length - 1;
        return rows.length === 0 ? <Empty title="No entries yet" /> : (
          <Paged all={rows} by={[sel, find.trim()]}>{(page) => <Card title={ACC.find((a) => a.id === sel)?.label}>{page.map((r, i) => (
            <Row key={r.label} first={i === 0} title={r.label} sub={g.head.length > 2 ? r.vals.slice(0, -1).map((v, j) => `${g.head[j + 1]} ${rupees(v)}`).join(" · ") : undefined} right={rupees(r.vals[last - 1] ?? 0)} />
          ))}</Card>}</Paged>
        );
      }}</Async>
    </>
  );
}

function Statement() {
  const [party, setParty] = useState<PickedParty | null>(null);
  const [kind, setKind] = useState<"customer" | "vendor">("customer");
  const [from, setFrom] = useState("");
  const [to, setTo] = useState("");
  const load = useLoad(() => (party ? api.get<{ rows: LedgerRow[]; closing: number }>(`/parties/${party.id}/ledger`, { book: "gst" }) : Promise.resolve(null)), [party?.id]);
  return (
    <>
      <Chips value={kind} onChange={(k) => { setKind(k); setParty(null); }} items={[{ value: "customer", label: "Customer" }, { value: "vendor", label: "Supplier" }]} />
      <PartyDropdown kind={kind} value={party} onChange={setParty} />
      {party ? (
        <>
          <View style={{ flexDirection: "row", gap: 10 }}>
            <View style={{ flex: 1 }}><DateField label="From (optional)" value={from} onChange={setFrom} quick={[]} optional /></View>
            <View style={{ flex: 1 }}><DateField label="To (optional)" value={to} onChange={setTo} quick={[0]} optional /></View>
          </View>
          <Async load={load}>{(d) => {
            if (!d) return null;
            const st = statementWindow(d.rows, from, to);
            return (
              <>
                <Card>
                  <Row first title="Opening balance" right={rupees(st.opening)} />
                  <Row title="Debit (billed)" right={rupees(st.debit)} />
                  <Row title="Credit (received)" right={rupees(st.credit)} />
                  <Row title="Closing balance" right={<Txt size={15} weight="700">{rupees(st.closing)}</Txt>} />
                </Card>
                {st.rows.length === 0 ? <Empty title="No entries in this period" /> : (
                  <Paged all={st.rows} by={[party.id, from, to]}>{(page) => <Card>{page.map((r, i) => (
                    <Row key={`${r.ref}-${i}`} first={i === 0} title={r.ref || r.kind} sub={`${shortDate(r.date, true)} · ${r.kind}`} href={ledgerHref(r)}
                      right={<Txt size={14} weight="700" tone={r.debit ? t.pay.text : t.receive.text}>{r.debit ? `Dr ${rupees(r.debit)}` : `Cr ${rupees(r.credit)}`}</Txt>} rightSub={`Bal ${rupees(r.balance)}`} />
                  ))}</Card>}</Paged>
                )}
                <Actions><Button kind="ghost" label="Share statement" onPress={() => void Share.share({ message: statementText(party.name, from, to, st, rupees) })} /></Actions>
              </>
            );
          }}</Async>
        </>
      ) : null}
    </>
  );
}
