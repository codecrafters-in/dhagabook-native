import { useState } from "react";
import { useLocalSearchParams } from "expo-router";
import { View } from "react-native";
import type { DocSummary, SalesDocItem, SalesDocPage } from "@dhagabook/shared";
import { api } from "../../lib/client";
import { useDebounced, useLoad } from "../../lib/hooks";
import { rupees } from "../../lib/format";
import { BillRow, BuyTabs } from "../../lib/purchase-bits";
import { SheetFrame, DateField } from "../../lib/ui-forms";
import { Async, Button, Chips, Empty, Field, IconButton, Note, Screen, Txt, t } from "../../lib/ui";

type Status = "all" | "draft" | "unpaid" | "overdue" | "part" | "paid" | "cancelled";
type Sort = "new" | "old" | "amount" | "due";
const FILTER: Record<Status, Record<string, string>> = { all: {}, draft: { status: "draft" }, unpaid: { pay: "unpaid" }, overdue: { pay: "overdue" }, part: { pay: "part" }, paid: { pay: "paid" }, cancelled: { status: "cancelled" } };

/** Vendor bills: what you bought and still owe. Search, status chips, sort, date filter, pay in one tap. */
export default function Purchases() {
  const { f: start } = useLocalSearchParams<{ f?: string }>();
  const [f, setF] = useState<Status>(start && start in FILTER ? (start as Status) : "all");
  const [sort, setSort] = useState<Sort>("new");
  const [q, setQ] = useState("");
  const [from, setFrom] = useState("");
  const [to, setTo] = useState("");
  const [sheet, setSheet] = useState(false);
  const dq = useDebounced(q);
  const [more, setMore] = useState<SalesDocItem[]>([]);
  const [tail, setTail] = useState<{ cursor: string | null } | null>(null);
  const list = useLoad(async () => { setMore([]); setTail(null); return api.get<SalesDocPage>("/purchase/docs", { kind: "bill", q: dq, from, to, limit: 40, ...FILTER[f] }); }, [f, dq, from, to]);
  const sum = useLoad(() => api.get<DocSummary>("/purchase/summary").catch(() => null), []);
  const [busy, setBusy] = useState(false);
  const fab = { label: "New vendor bill", href: "/purchase/new" };
  const filtered = !!(dq || from || to || f !== "all");
  const sorted = (xs: SalesDocItem[]) => [...xs].sort((a, b) => sort === "old" ? a.date.localeCompare(b.date) : sort === "amount" ? b.total - a.total : sort === "due" ? (a.dueDate ?? "9999").localeCompare(b.dueDate ?? "9999") : b.date.localeCompare(a.date));
  async function loadMore(cursor: string) {
    setBusy(true);
    try { const p = await api.get<SalesDocPage>("/purchase/docs", { kind: "bill", q: dq, from, to, limit: 40, cursor, ...FILTER[f] }); setMore((m) => [...m, ...p.items]); setTail({ cursor: p.nextCursor }); } finally { setBusy(false); }
  }
  return (
    <Screen title="Vendor bills" fab={fab} refresh={list}
      right={<IconButton glyph="filter" label="Filters and sort" onPress={() => setSheet(true)} />}>
      <BuyTabs current="bill" />
      {sum.data ? (
        <View style={{ flexDirection: "row", gap: 8 }}>
          <View style={{ flex: 1, backgroundColor: t.pay.bg, borderRadius: 14, padding: 12 }}><Txt size={12} weight="600" tone={t.pay.text}>You owe</Txt><Txt size={18} weight="700">{rupees(sum.data.owed)}</Txt><Txt size={11} tone={t.muted}>{sum.data.owedParties} vendor{sum.data.owedParties === 1 ? "" : "s"}</Txt></View>
          <View style={{ flex: 1, backgroundColor: t.primaryTint, borderRadius: 14, padding: 12 }}><Txt size={12} weight="600" tone={t.muted}>Due this week</Txt><Txt size={18} weight="700">{rupees(sum.data.dueWeek)}</Txt><Txt size={11} tone={t.muted}>{sum.data.dueWeekCount} bill{sum.data.dueWeekCount === 1 ? "" : "s"}</Txt></View>
        </View>
      ) : null}
      <Field value={q} onChangeText={setQ} placeholder="Search bill or vendor" returnKeyType="search" />
      <Chips<Status> value={f} onChange={setF} items={[{ value: "all", label: "All" }, { value: "unpaid", label: "Due" }, { value: "overdue", label: "Overdue" }, { value: "part", label: "Part paid" }, { value: "paid", label: "Paid" }, { value: "draft", label: "Draft" }, { value: "cancelled", label: "Cancelled" }]} />
      {from || to ? <Note>Dates: {from || "start"} to {to || "today"}</Note> : null}
      <Async load={list}>{(p) => {
        const items = sorted([...p.items, ...more]);
        return items.length === 0 ? <Empty title={filtered ? "No bills found" : "No vendor bills yet"} hint={filtered ? "Try another search or filter." : "Record what you bought from a vendor when goods arrive."} action={filtered ? undefined : fab} /> : (
          <>
            {items.map((d, i) => <BillRow key={d.id} d={d} first={i === 0} />)}
            {(tail ? tail.cursor : p.nextCursor) ? <Button kind="ghost" label="Load more" busy={busy} onPress={() => void loadMore((tail ? tail.cursor : p.nextCursor)!)} /> : null}
          </>
        );
      }}</Async>
      <SheetFrame visible={sheet} title="Filters and sort" onClose={() => setSheet(false)}>
        <Txt size={12} weight="600" tone={t.muted}>Sort by</Txt>
        <Chips<Sort> value={sort} onChange={setSort} items={[{ value: "new", label: "Newest" }, { value: "old", label: "Oldest" }, { value: "amount", label: "Amount" }, { value: "due", label: "Due date" }]} />
        <DateField label="From date" value={from} onChange={setFrom} quick={[0]} optional />
        <DateField label="To date" value={to} onChange={setTo} quick={[0]} optional />
        <Button label="Show bills" onPress={() => setSheet(false)} />
        <Button kind="ghost" label="Clear filters" onPress={() => { setFrom(""); setTo(""); setSort("new"); setF("all"); setQ(""); setSheet(false); }} />
      </SheetFrame>
    </Screen>
  );
}
