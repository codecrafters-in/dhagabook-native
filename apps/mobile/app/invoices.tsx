import { useEffect, useState } from "react";
import { router, useLocalSearchParams } from "expo-router";
import { Pressable, Share, View } from "react-native";
import type { SalesDoc, SalesDocItem, SalesDocPage } from "@dhagabook/shared";
import { api } from "../lib/client";
import { useDebounced, useLoad } from "../lib/hooks";
import { docChip } from "../lib/forms";
import { rupees, shortDate, todayIso } from "../lib/format";
import { sendReminders } from "../lib/remind";
import { PERIODS, SORTS, STATUS_FILTERS, periodRange, sortDocs, type Period, type SortKey } from "../lib/sales-filter";
import { DocRow, Pick, Sheet } from "../lib/ui-sales";
import { PartyDropdown, type PickedParty } from "../lib/sales-party-picker";
import { DateBox } from "../lib/ui-forms";
import { useLookups } from "../lib/sales-data";
import { useSelection } from "../lib/selection";
import { friendlyError } from "../lib/errors";
import { ConfirmSheet, InfoSheet } from "../lib/sheets";
import { ActionBar, Async, Button, Chips, Empty, Field, Ico, Screen, Txt, go, t } from "../lib/ui";

type Type = "invoice" | "quotation" | "order";
const FILTERS: Record<Type, { value: string; label: string }[]> = {
  invoice: [{ value: "all", label: "All" }, { value: "unpaid", label: "Unpaid" }, { value: "paid", label: "Paid" }, { value: "draft", label: "Draft" }, { value: "einv", label: "e-Invoice pending" }],
  quotation: [{ value: "all", label: "All" }, { value: "open", label: "Open" }, { value: "won", label: "Won" }, { value: "expired", label: "Expired" }],
  order: [{ value: "all", label: "All" }, { value: "to_pack", label: "To pack" }, { value: "ready", label: "Ready" }, { value: "delivered", label: "Delivered" }],
};
const NEW = { invoice: { label: "New bill", href: "/quick-sale" }, quotation: { label: "New quote", href: "/quick-sale?kind=quotation" }, order: { label: "New order", href: "/quick-sale?kind=order" } } as const;
interface SalesDocItemPage { items: SalesDocItem[]; cursor: string | null; base: string }
const chipBtn = (on: boolean) => ({ minHeight: 44, paddingHorizontal: 14, borderRadius: 22, borderWidth: 1, borderColor: on ? t.primary : t.line, backgroundColor: on ? t.primary : t.surface, flexDirection: "row", alignItems: "center", gap: 8 }) as const;
const NOUN = { invoice: "invoices", quotation: "quotes", order: "orders" } as const;

export default function Invoices() {
  const params = useLocalSearchParams<{ type?: string; /** Which filter to open with. */ f?: string }>();
  useEffect(() => { if (params.type === "return") router.replace("/credit-notes"); else if (params.type === "pos") router.replace("/quick-sale"); }, [params.type]);
  const [type, setType] = useState<Type>(params.type === "quotation" || params.type === "order" ? params.type : "invoice");
  const [f, setF] = useState(FILTERS[type].some((x) => x.value === params.f) ? params.f! : "all");
  const [q, setQ] = useState("");
  const dq = useDebounced(q);
  const [period, setPeriod] = useState<Period>("all");
  const [custom, setCustom] = useState({ from: "", to: "" });
  const [status, setStatus] = useState("all");
  const [agent, setAgent] = useState("");
  const [cust, setCust] = useState<PickedParty | null>(null);
  const [sort, setSort] = useState<SortKey>("new");
  const [sheet, setSheet] = useState<"filter" | "sort" | null>(null);
  const [more, setMore] = useState<SalesDocItemPage>({ items: [], cursor: null, base: "" });
  const lk = useLookups();
  const drafts = type === "invoice" && f === "draft";
  const range = periodRange(period, new Date(), 4, custom);
  const st = STATUS_FILTERS.find((x) => x.value === status)?.q ?? {};
  const common = { q: dq, limit: 50, partyId: cust?.id, agentId: agent || undefined, ...(drafts ? {} : { from: range.from, to: range.to }) };
  const sig = JSON.stringify([type, f, dq, period, custom, status, agent, cust?.id]);
  const list = useLoad(() => {
    if (type === "invoice") return f === "draft" ? api.get<SalesDocPage>("/sales/drafts", { q: dq, limit: 50 }) : api.get<SalesDocPage>("/sales/docs", { kind: "invoice", book: "gst", ...common, ...(f === "unpaid" ? { pay: "unpaid" } : f === "paid" ? { pay: "paid" } : f === "einv" ? { einv: "pending" } : {}), ...st });
    return api.get<SalesDocPage>("/sales/docs", { kind: type, book: "gst", ...common, state: f === "all" ? undefined : f });
  }, [sig]);
  const rows = sortDocs([...(list.data?.items ?? []), ...(more.base === sig ? more.items : [])], sort);
  const next = more.base === sig && more.items.length ? more.cursor : list.data?.nextCursor ?? null;
  const pick = useSelection();
  const [cancelling, setCancelling] = useState(false);
  const [info, setInfo] = useState("");
  const fab = NEW[type];
  const nFilters = [period !== "all" && !drafts, status !== "all", !!agent, !!cust].filter(Boolean).length;
  const switchType = (v: Type) => { setType(v); setF("all"); setStatus("all"); pick.clear(); };
  async function loadMore() {
    if (!next) return;
    const p = await api.get<SalesDocPage>("/sales/docs", { kind: type, book: "gst", ...common, cursor: next, ...(type === "invoice" ? { ...(f === "unpaid" ? { pay: "unpaid" } : f === "paid" ? { pay: "paid" } : {}), ...st } : { state: f === "all" ? undefined : f }) });
    setMore({ items: [...(more.base === sig ? more.items : []), ...p.items], cursor: p.nextCursor, base: sig });
  }

  return (
    <Screen tab="Sell" title="Sales" fab={fab} refresh={list}
      select={{ count: pick.count, total: rows.length, onClose: pick.clear, onAll: () => pick.all(rows.map((d) => d.id)) }}
      bottom={pick.active ? (
        <ActionBar>
          {type === "invoice" && !drafts ? <Button kind="ghost" label="Remind" onPress={() => void remind()} /> : null}
          {type === "invoice" && !drafts ? <Button kind="ghost" label="Share list" onPress={() => void shareList()} /> : null}
          <Button kind="danger" label={drafts ? "Delete" : "Cancel"} onPress={() => setCancelling(true)} />
        </ActionBar>
      ) : undefined}>
      <Field value={q} onChangeText={setQ} placeholder="Search customer or number" returnKeyType="search" />
      <Chips value={type} onChange={switchType} items={[{ value: "invoice", label: "Invoices" }, { value: "quotation", label: "Quotes" }, { value: "order", label: "Orders" }]} />
      <Chips value={f} onChange={(v) => { setF(v); pick.clear(); }} items={FILTERS[type]} />
      <View style={{ flexDirection: "row", gap: 10 }}>
        <Pressable accessibilityRole="button" onPress={() => setSheet("filter")} style={chipBtn(nFilters > 0)}><Ico n="filter" size={16} color={nFilters ? t.primaryOnColor : t.ink} /><Txt size={13} weight="600" tone={nFilters ? t.primaryOnColor : t.ink}>{nFilters ? `Filters (${nFilters})` : "Filters"}</Txt></Pressable>
        <Pressable accessibilityRole="button" onPress={() => setSheet("sort")} style={chipBtn(sort !== "new")}><Ico n="swap" size={16} color={sort !== "new" ? t.primaryOnColor : t.ink} /><Txt size={13} weight="600" tone={sort !== "new" ? t.primaryOnColor : t.ink}>{sort === "new" ? "Sort" : SORTS.find((x) => x[0] === sort)?.[1]}</Txt></Pressable>
      </View>
      <Async load={list}>{() => rows.length === 0 ? <Empty title={dq || f !== "all" || nFilters ? `No ${NOUN[type]} found` : `No ${NOUN[type]} yet`} hint={dq || f !== "all" || nFilters ? "Try another search or filter." : "Make your first one."} action={dq || f !== "all" || nFilters ? undefined : fab} /> : (
        <>
          {!pick.active ? <Txt size={12} tone={t.muted}>Tip: press and hold a row to select several.</Txt> : null}
          {rows.map((d, i) => {
            const chip = docChip(d, todayIso());
            return <DocRow key={d.id} first={i === 0} number={d.number || "Draft"} party={d.partyName} tone={chip.tone} badge={chip.label} amount={rupees(d.total)}
              sub={`${shortDate(d.date)}${d.outstanding > 0 && d.status !== "cancelled" && d.dueDate ? ` · due ${shortDate(d.dueDate)}` : ""}${d.agentName ? ` · ${d.agentName}` : ""}`}
              onPress={pick.active ? () => pick.toggle(d.id) : () => go(d.status === "draft" ? `/quick-sale?draft=${d.id}` : `/invoice/${d.id}`)} onLongPress={() => pick.toggle(d.id)} selecting={pick.active} selected={pick.has(d.id)} />;
          })}
          {next ? <Button kind="ghost" label="Load more" onPress={() => void loadMore()} /> : null}
        </>
      )}</Async>
      <Sheet visible={sheet === "sort"} title="Sort by" onClose={() => setSheet(null)}>
        {SORTS.map(([k, label]) => <Button key={k} kind={k === sort ? "primary" : "ghost"} label={label} onPress={() => { setSort(k); setSheet(null); }} />)}
      </Sheet>
      <Sheet visible={sheet === "filter"} title="Filters" onClose={() => setSheet(null)} footer={<View style={{ flexDirection: "row", gap: 10 }}><View style={{ flex: 1 }}><Button kind="ghost" label="Clear all" onPress={() => { setPeriod("all"); setStatus("all"); setAgent(""); setCust(null); setCustom({ from: "", to: "" }); }} /></View><View style={{ flex: 1 }}><Button label="Show results" onPress={() => setSheet(null)} /></View></View>}>
        {drafts ? <Txt size={12} tone={t.muted}>Drafts are not filtered by date.</Txt> : null}
        <Pick label="Period" value={period} onChange={(v) => setPeriod(v as Period)} options={PERIODS.map(([v, l]) => ({ value: v, label: l }))} />
        {period === "custom" ? <><DateBox label="From" value={custom.from} max={custom.to || undefined} onChange={(v) => setCustom({ ...custom, from: v })} /><DateBox label="To" value={custom.to} min={custom.from || undefined} onChange={(v) => setCustom({ ...custom, to: v })} /></> : null}
        {type === "invoice" ? <Pick label="Status" value={status} onChange={setStatus} options={STATUS_FILTERS.map((x) => ({ value: x.value, label: x.label }))} /> : null}
        <Pick label="Agent" value={agent} onChange={setAgent} options={[{ value: "none", label: "Direct (no agent)" }, ...(lk.data?.agents ?? []).map((a) => ({ value: a.id, label: a.name }))]} allowEmpty emptyLabel="All agents" />
        <PartyDropdown kind="customer" value={cust} onChange={setCust} label="Customer" />
        {cust ? <Button kind="ghost" label="Show all customers" onPress={() => setCust(null)} /> : null}
      </Sheet>
      <ConfirmSheet visible={cancelling} onClose={() => setCancelling(false)}
        title={drafts ? `Delete ${pick.count} draft${pick.count > 1 ? "s" : ""}?` : `Cancel ${pick.count} ${pick.count > 1 ? NOUN[type] : NOUN[type].replace(/s$/, "")}?`}
        message={drafts ? "Drafts are removed for good." : type === "invoice" ? "Stock goes back and the amounts leave your books. A bill with a payment against it must have the payment cancelled first." : "They stay in the list as Cancelled."}
        confirmLabel={drafts ? "Delete" : "Cancel them"} reason={drafts || type !== "invoice" ? undefined : { label: "Why are you cancelling?", required: true }}
        onConfirm={cancelAll} />
      <InfoSheet visible={!!info} title="Reminder" message={info} onClose={() => setInfo("")} />
    </Screen>
  );

  async function cancelAll(reason: string) {
    const ids = [...pick.sel];
    const fails: string[] = [];
    for (const id of ids) {
      try {
        if (drafts) await api.del(`/sales/drafts/${id}`); else await api.post(`/sales/docs/${id}/cancel`, { reason: reason || "Cancelled" });
      } catch (x) { fails.push(`${list.data?.items.find((d) => d.id === id)?.number || "Draft"}: ${friendlyError(x)}`); }
    }
    pick.clear(); list.reload();
    if (fails.length) throw new Error(`${ids.length - fails.length} of ${ids.length} done. ${fails.join(" ")}`);
  }
  async function pending() {
    const docs = (list.data?.items ?? []).filter((d) => pick.has(d.id) && d.status !== "cancelled" && d.outstanding > 0);
    return Promise.all(docs.map(async (d) => ({ name: d.partyName, amount: d.outstanding, ref: d.number, phone: docs.length === 1 ? (await api.get<SalesDoc>(`/sales/docs/${d.id}`).catch(() => null))?.partyPhone : undefined })));
  }
  async function remind() { const m = await sendReminders(await pending()); if (m) setInfo(m); else pick.clear(); }
  async function shareList() {
    const docs = (list.data?.items ?? []).filter((d) => pick.has(d.id));
    await Share.share({ message: docs.map((d) => `${d.number || "Draft"} ${d.partyName} ${rupees(d.total)}`).join("\n") });
  }
}
