import { useEffect, useState } from "react";
import { router, useLocalSearchParams } from "expo-router";
import { Share, View } from "react-native";
import type { SalesDoc, SalesDocPage } from "@dhagabook/shared";
import { toArchive } from "../lib/archive-words";
import { api } from "../lib/client";
import { clearCart, useCart } from "../lib/cart";
import { useDraftTick } from "../lib/keep-draft";
import { useDebounced, useLoad, usePages } from "../lib/hooks";
import { docChip } from "../lib/forms";
import { rupees, shortDate, todayIso } from "../lib/format";
import { sendReminders } from "../lib/remind";
import { PERIOD_OPTIONS, SORTS, STATUS_FILTERS, periodLabel, periodRange, type Period, type SortKey } from "../lib/sales-filter";
import { PAGE } from "../lib/pages";
import { FilterSheet, ListScreen, Segments } from "../lib/list";
import { DocRow, Pick } from "../lib/ui-sales";
import { PartyDropdown, type PickedParty } from "../lib/sales-party-picker";
import { DateBox } from "../lib/ui-forms";
import { useLookups } from "../lib/sales-data";
import { useSelection } from "../lib/selection";
import { friendlyError } from "../lib/errors";
import { ConfirmSheet, InfoSheet } from "../lib/sheets";
import { Button, Card, Txt, go, t } from "../lib/ui";

type Type = "invoice" | "quotation" | "order";
const FILTERS: Record<Type, { value: string; label: string }[]> = {
  invoice: [{ value: "all", label: "All" }, { value: "unpaid", label: "Unpaid" }, { value: "paid", label: "Paid" }, { value: "draft", label: "Draft" }, { value: "einv", label: "e-Invoice pending" }],
  quotation: [{ value: "all", label: "All" }, { value: "open", label: "Open" }, { value: "won", label: "Won" }, { value: "expired", label: "Expired" }],
  order: [{ value: "all", label: "All" }, { value: "to_pack", label: "To pack" }, { value: "ready", label: "Ready" }, { value: "delivered", label: "Delivered" }],
};
const NEW = { invoice: { label: "New bill", href: "/quick-sale" }, quotation: { label: "New estimate", href: "/quick-sale?kind=quotation" }, order: { label: "New order", href: "/quick-sale?kind=order" } } as const;
const NOUN = { invoice: ["bill", "bills"], quotation: ["estimate", "estimates"], order: ["order", "orders"] } as const;

export default function Invoices() {
  const params = useLocalSearchParams<{ type?: string; /** Which filter to open with. */ f?: string }>();
  useEffect(() => { if (params.type === "return") router.replace("/credit-notes"); }, [params.type]);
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
  const [sheet, setSheet] = useState(false);
  const lk = useLookups();
  const drafts = type === "invoice" && f === "draft";
  const range = periodRange(period, new Date(), 4, custom);
  const st = STATUS_FILTERS.find((x) => x.value === status)?.q ?? {};
  const common = { archived: "0", q: dq, limit: PAGE, sort: sort === "new" ? undefined : sort, partyId: cust?.id, agentId: agent || undefined, ...(drafts ? {} : { from: range.from, to: range.to }) };
  const sig = JSON.stringify([type, f, dq, period, custom, status, agent, cust?.id, sort]), tick = useDraftTick();
  const list = usePages((page) => {
    if (type === "invoice") return f === "draft" ? api.get<SalesDocPage>("/sales/drafts", { q: dq, page, limit: PAGE }) : api.get<SalesDocPage>("/sales/docs", { kind: "invoice", book: "gst", ...common, page, ...(f === "unpaid" ? { pay: "unpaid" } : f === "paid" ? { pay: "paid" } : f === "einv" ? { einv: "pending" } : {}), ...st });
    return api.get<SalesDocPage>("/sales/docs", { kind: type, book: "gst", ...common, page, state: f === "all" ? undefined : f });
  }, [sig, tick]);
  // Drafts have no number yet, so "All" does not hold them; a line above the list points to them.
  const waiting = useLoad(() => (type === "invoice" ? api.get<SalesDocPage>("/sales/drafts", { page: 1, limit: 1 }).then((p) => p.found ?? 0, () => 0) : Promise.resolve(0)), [type, f, tick]).data ?? 0;
  // Only what cannot be a draft on the server stays here: a quote or order, or a bill with no customer yet.
  const cart = useCart(), open = cart.kind === type && !cart.editId ? cart.lines.filter((l) => l.qty > 0).length : 0;
  const rows = list.data?.items ?? [];
  const pick = useSelection();
  const [cancelling, setCancelling] = useState(false);
  const [info, setInfo] = useState("");
  const fab = NEW[type];
  const nFilters = [period !== "all" && !drafts, status !== "all", !!agent, !!cust].filter(Boolean).length;
  const clear = () => { setPeriod("all"); setStatus("all"); setAgent(""); setCust(null); setCustom({ from: "", to: "" }); };
  const tags = [
    ...(period !== "all" && !drafts ? [{ label: period === "custom" ? `${custom.from ? shortDate(custom.from) : "Start"} to ${custom.to ? shortDate(custom.to) : "today"}` : periodLabel(period), clear: () => setPeriod("all") }] : []),
    ...(status !== "all" ? [{ label: STATUS_FILTERS.find((x) => x.value === status)?.label ?? "Status", clear: () => setStatus("all") }] : []),
    ...(agent ? [{ label: agent === "none" ? "Direct (no agent)" : lk.data?.agents.find((a) => a.id === agent)?.name ?? "Agent", clear: () => setAgent("") }] : []),
    ...(cust ? [{ label: cust.name, clear: () => setCust(null) }] : []),
  ];
  const switchType = (v: Type) => { setType(v); setF("all"); setStatus("all"); pick.clear(); };

  return (
    <ListScreen archive={type === "invoice" ? "invoice,sales_draft" : type} tab="Sell" title="Sales" add={fab} load={list} pages={list.pages} noun={NOUN[type]}
      tabs={<Segments value={type} onChange={switchType} items={[{ value: "invoice", label: "Bills" }, { value: "quotation", label: "Estimates" }, { value: "order", label: "Orders" }]} />}
      search={{ value: q, onChange: setQ, placeholder: "Search customer or number", onFilters: () => setSheet(true), active: nFilters }}
      chips={{ value: f, onChange: (v) => { setF(v); pick.clear(); }, items: FILTERS[type] }}
      sort={drafts ? undefined : { value: sort, onChange: setSort, items: SORTS }} tags={tags}
      select={{ count: pick.count, total: rows.length, onClose: pick.clear, onAll: () => pick.all(rows.map((d) => d.id)) }}
      actions={[
        type === "invoice" && !drafts ? <Button key="0" kind="ghost" label="Remind" onPress={() => void remind()} /> : null,
        type === "invoice" && !drafts ? <Button key="1" kind="ghost" label="Share" onPress={() => void shareList()} /> : null,
        drafts ? null : <Button key="3" kind="ghost" label="Archive" onPress={() => void putAway()} />,
        <Button key="2" kind="danger" label={drafts ? "Delete" : "Cancel"} onPress={() => setCancelling(true)} />,
      ]}
      summary={<>
        {open ? (
          <Card title={`Unfinished ${NOUN[type][0]}`} sub={`${cart.party?.name ?? "No customer yet"} · ${open} item${open === 1 ? "" : "s"}. Kept on this phone.`}>
            <View style={{ flexDirection: "row", gap: 10 }}><View style={{ flex: 1 }}><Button kind="ghost" label="Discard" onPress={clearCart} /></View><View style={{ flex: 1 }}><Button label="Continue" onPress={() => go(NEW[type].href)} /></View></View>
          </Card>
        ) : null}
        {waiting && f === "all" && !dq && !nFilters ? <Button kind="ghost" icon="edit" label={waiting === 1 ? "1 draft to finish" : `${waiting} drafts to finish`} onPress={() => setF("draft")} /> : null}
      </>}
      empty={{ narrowed: !!(dq || f !== "all" || nFilters), title: `No ${NOUN[type][1]} yet`, hint: "Make your first one." }}
      sheets={<>
      <FilterSheet visible={sheet} onClose={() => setSheet(false)} active={nFilters} onClear={clear} pages={list.pages} busy={list.loading || !list.data} noun={NOUN[type]}>
        {drafts ? <Txt size={12} tone={t.muted}>Drafts are not filtered by date.</Txt> : null}
        <Pick label="Period" value={period} onChange={(v) => setPeriod(v as Period)} options={PERIOD_OPTIONS} />
        {period === "custom" ? <><DateBox label="From" value={custom.from} max={custom.to || undefined} onChange={(v) => setCustom({ ...custom, from: v })} /><DateBox label="To" value={custom.to} min={custom.from || undefined} onChange={(v) => setCustom({ ...custom, to: v })} /></> : null}
        {type === "invoice" ? <Pick label="Status" value={status} onChange={setStatus} options={STATUS_FILTERS.map((x) => ({ value: x.value, label: x.label }))} /> : null}
        <Pick label="Agent" value={agent} onChange={setAgent} options={[{ value: "none", label: "Direct (no agent)" }, ...(lk.data?.agents ?? []).map((a) => ({ value: a.id, label: a.name }))]} placeholder="All agents" allowEmpty emptyLabel="All agents" />
        <PartyDropdown kind="customer" value={cust} onChange={setCust} label="Customer" />
        {cust ? <Button kind="ghost" label="Show all customers" onPress={() => setCust(null)} /> : null}
      </FilterSheet>
      <ConfirmSheet visible={cancelling} onClose={() => setCancelling(false)}
        title={drafts ? `Delete ${pick.count} draft${pick.count > 1 ? "s" : ""}?` : `Cancel ${pick.count} ${NOUN[type][pick.count > 1 ? 1 : 0]}?`}
        message={drafts ? toArchive("", pick.count > 1) : type === "invoice" ? "Stock goes back and the amounts leave your books. A bill with a payment against it must have the payment cancelled first." : "They stay in the list as Cancelled."}
        confirmLabel={drafts ? "Delete" : "Cancel them"} reason={drafts || type !== "invoice" ? undefined : { label: "Why are you cancelling?", required: true }}
        onConfirm={cancelAll} />
      <InfoSheet visible={!!info} title="Please note" message={info} onClose={() => setInfo("")} />
      </>}>
      {rows.map((d) => {
        const chip = docChip(d, todayIso());
        return <DocRow key={d.id} number={d.number || "Draft"} party={d.partyName} tone={chip.tone} badge={chip.label} amount={rupees(d.total)}
          sub={`${shortDate(d.date)}${d.outstanding > 0 && d.status !== "cancelled" && d.dueDate ? ` · due ${shortDate(d.dueDate)}` : ""}${d.agentName ? ` · ${d.agentName}` : ""}`}
          onPress={pick.active ? () => pick.toggle(d.id) : () => go(d.status === "draft" ? `/quick-sale?draft=${d.id}` : `/invoice/${d.id}`)} onLongPress={() => pick.toggle(d.id)} selecting={pick.active} selected={pick.has(d.id)} />;
      })}
    </ListScreen>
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
  async function putAway() {
    const fails: string[] = [];
    for (const id of pick.sel) { try { await api.post(`/archive/${type}/${id}`, {}); } catch (x) { fails.push(`${rows.find((d) => d.id === id)?.number ?? "Bill"}: ${friendlyError(x)}`); } }
    pick.clear(); list.reload();
    if (fails.length) setInfo(fails.join("\n"));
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
