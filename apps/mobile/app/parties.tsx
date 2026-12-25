import { useEffect, useState } from "react";
import { View } from "react-native";
import { useLocalSearchParams } from "expo-router";
import type { CommissionAgentList, PartyKind, PartyPage, PartyRow, PartySummary } from "@dhagabook/shared";
import { api } from "../lib/client";
import { useDebounced, useLoad, usePages } from "../lib/hooks";
import { initials, rupees, shortDate } from "../lib/format";
import { sendReminders } from "../lib/remind";
import { useSelection } from "../lib/selection";
import { friendlyError } from "../lib/errors";
import { KIND_LABEL, KIND_PLURAL } from "../lib/party-logic";
import { ConfirmSheet, InfoSheet } from "../lib/sheets";
import { PAGE } from "../lib/pages";
import { FilterSheet, ListScreen, Segments, Stats } from "../lib/list";
import { Select } from "../lib/ui-items";
import { Button, Row, Txt, t } from "../lib/ui";

const TABS: PartyKind[] = ["customer", "vendor", "transporter", "agent"];
type Sort = "new" | "name" | "balance";
const SORTS: [Sort, string][] = [["new", "Newest"], ["name", "Name A to Z"], ["balance", "Highest balance"]];
const hint: Record<PartyKind, string> = { customer: "People you sell to", vendor: "Mills and suppliers you buy from", transporter: "Transport companies for e-way bills and LR", agent: "Brokers who bring customers and earn commission" };

/** One list for every kind of party, with tabs, search and filters. */
export default function Parties() {
  const params = useLocalSearchParams<{ kind?: string }>();
  const [kind, setKind] = useState<PartyKind>(TABS.includes(params.kind as PartyKind) ? (params.kind as PartyKind) : "customer");
  const [q, setQ] = useState("");
  const dq = useDebounced(q);
  const [city, setCity] = useState(""); const [bal, setBal] = useState(""); const [agent, setAgent] = useState(""); const [arch, setArch] = useState("");
  const [sheet, setSheet] = useState(false);
  const [sort, setSort] = useState<Sort>("new");
  const list = usePages((page) => api.get<PartyPage>("/parties", { page, sort: sort === "new" ? undefined : sort, kind, q: dq || undefined, city: city || undefined, hasBalance: bal || undefined, agentId: agent || undefined, archived: arch || undefined, limit: PAGE }), [kind, dq, city, bal, agent, arch, sort]);
  const comm = useLoad(() => (kind === "agent" ? api.get<CommissionAgentList>("/commission/agents") : Promise.resolve(null)), [kind]);
  const sum = useLoad(() => api.get<PartySummary>("/parties/summary", { kind }).catch(() => null), [kind]);
  const agents = useLoad(() => api.get<PartyPage>("/parties", { kind: "agent", limit: 100 }).then((p) => p.items));
  const [counts, setCounts] = useState<Partial<Record<PartyKind, number>>>({});
  useEffect(() => { void Promise.all(TABS.map((k) => api.get<PartySummary>("/parties/summary", { kind: k }).then((s) => [k, s.count] as const).catch(() => [k, undefined] as const))).then((r) => setCounts(Object.fromEntries(r.filter(([, n]) => n !== undefined)))); }, []);
  const pick = useSelection();
  const [archiving, setArchiving] = useState(false);
  const [info, setInfo] = useState("");
  const pay = kind === "vendor";
  const items = list.data?.items ?? [];
  const filters = [city, bal, agent, arch].filter(Boolean).length;
  const fab = { label: `Add ${KIND_LABEL[kind].toLowerCase()}`, href: `/party/new?kind=${kind}` };
  const noun = [KIND_LABEL[kind].toLowerCase(), KIND_PLURAL[kind].toLowerCase()] as const;
  const clear = () => { setCity(""); setBal(""); setAgent(""); setArch(""); };
  const tags = [
    ...(city ? [{ label: city, clear: () => setCity("") }] : []), ...(bal ? [{ label: "Has balance", clear: () => setBal("") }] : []),
    ...(agent ? [{ label: agents.data?.find((a) => a.id === agent)?.name ?? "Agent", clear: () => setAgent("") }] : []), ...(arch ? [{ label: "Archived", clear: () => setArch("") }] : []),
  ];
  const commOf = (id: string) => comm.data?.rows.find((r) => r.id === id);

  async function remind() {
    const dues = items.filter((x) => pick.has(x.id)).map((x) => ({ name: x.name, amount: x.owes, phone: x.phone }));
    const m = await sendReminders(dues);
    if (m) setInfo(m); else pick.clear();
  }
  async function archive() {
    const ids = [...pick.sel];
    const fails: string[] = [];
    for (const id of ids) { try { await api.patch(`/parties/${id}`, { archived: arch !== "only" }); } catch (x) { fails.push(`${items.find((p) => p.id === id)?.name ?? "Party"}: ${friendlyError(x)}`); } }
    pick.clear(); list.reload();
    if (fails.length) throw new Error(`${ids.length - fails.length} of ${ids.length} done. ${fails.join(" ")}`);
  }
  const rowRight = (x: PartyRow): { right: string; sub?: string } => {
    if (kind === "agent") { const c = commOf(x.id); return { right: rupees(c?.due ?? x.commissionDue), sub: "commission due" }; }
    if (kind === "transporter") return { right: x.lastUsed ? shortDate(x.lastUsed) : "Not used", sub: x.ewayMonth ? `${x.ewayMonth} e-way this month` : "last used" };
    const amt = pay ? x.owe : x.owes;
    return { right: amt > 0 ? rupees(amt) : "Settled", sub: amt > 0 ? (pay ? "to pay" : "to receive") : undefined };
  };
  const rowSub = (x: PartyRow) => {
    if (kind === "agent") return [x.city || x.phone, `${x.commissionRate}% commission`, `${x.customers} customer${x.customers === 1 ? "" : "s"}`].filter(Boolean).join(" · ");
    if (kind === "transporter") return [x.city, x.phone, x.destinations].filter(Boolean).join(" · ");
    return [x.city || x.phone, kind === "customer" && x.agentName ? `Agent ${x.agentName}` : "", x.kinds.length > 1 ? x.kinds.filter((k) => k !== kind).map((k) => KIND_LABEL[k]).join(", ") : ""].filter(Boolean).join(" · ");
  };

  return (
    <ListScreen tab="Parties" title="Parties" add={fab} load={list} pages={list.pages} noun={noun}
      tabs={<Segments value={kind} onChange={(k) => { setKind(k); pick.clear(); clear(); if (sort === "balance") setSort("new"); }} items={TABS.map((k) => ({ value: k, label: KIND_PLURAL[k], count: counts[k] }))} />}
      search={{ value: q, onChange: setQ, placeholder: "Search name, phone or GSTIN", onFilters: () => setSheet(true), active: filters }}
      sort={{ value: sort, onChange: setSort, items: kind === "customer" || kind === "vendor" ? SORTS : SORTS.filter(([k]) => k !== "balance") }} tags={tags}
      summary={kind === "agent" && comm.data ? <Stats items={[{ label: "Sales this month", value: rupees(comm.data.salesMonth) }, { label: "Commission due", value: rupees(comm.data.due), tone: t.pay.text }]} />
        : sum.data && (kind === "customer" || kind === "vendor") ? <Stats items={[{ label: pay ? "You owe" : "Owed to you", value: rupees(sum.data.owed), tone: pay ? t.pay.text : t.receive.text }, { label: "Overdue", value: rupees(sum.data.overdue) }]} /> : null}
      select={{ count: pick.count, total: items.length, onClose: pick.clear, onAll: () => pick.all(items.map((x) => x.id)) }}
      actions={[
        kind === "customer" ? <Button key="0" kind="ghost" label="Send reminder" onPress={() => void remind()} /> : null,
        <Button key="1" kind={arch === "only" ? "ghost" : "danger"} label={arch === "only" ? "Restore" : "Archive"} onPress={() => (arch === "only" ? void archive().catch((x: unknown) => setInfo(friendlyError(x))) : setArchiving(true))} />,
      ]}
      empty={{ narrowed: !!(dq || filters), title: `No ${noun[1]} yet`, hint: hint[kind] }}
      sheets={<>
      <FilterSheet visible={sheet} onClose={() => setSheet(false)} active={filters} onClear={clear} pages={list.pages} busy={list.loading || !list.data} noun={noun}>
        {sum.data?.cities?.length ? <Select label="City" value={city} onChange={setCity} options={[{ value: "", label: "All cities" }, ...sum.data.cities.map((c) => ({ value: c, label: c }))]} /> : null}
        {kind === "customer" || kind === "vendor" ? <Select label="Balance" value={bal} onChange={setBal} options={[{ value: "", label: "Everyone" }, { value: "1", label: "Has balance only" }]} /> : null}
        {kind === "customer" ? <Select label="Agent" value={agent} onChange={setAgent} options={[{ value: "", label: "All agents" }, ...(agents.data ?? []).map((a) => ({ value: a.id, label: a.name }))]} /> : null}
        <Select label="Show" value={arch} onChange={setArch} options={[{ value: "", label: "Active" }, { value: "only", label: "Archived only" }]} />
      </FilterSheet>
      <ConfirmSheet visible={archiving} onClose={() => setArchiving(false)} title={`Archive ${pick.count} ${pick.count > 1 ? "parties" : "party"}?`}
        message="They are hidden from lists and pickers. Their bills and balances stay in your books." confirmLabel="Archive" onConfirm={archive} />
      <InfoSheet visible={!!info} title="Parties" message={info} onClose={() => setInfo("")} />
      </>}>
      {items.map((x) => {
        const r = rowRight(x);
        return <Row key={x.id} href={pick.active ? undefined : kind === "agent" ? `/agents/${x.id}` : `/party/${x.id}`} onPress={pick.active ? () => pick.toggle(x.id) : undefined} onLongPress={() => pick.toggle(x.id)} selecting={pick.active} selected={pick.has(x.id)} title={x.name} sub={rowSub(x)}
          lead={pick.active ? undefined : <View style={{ width: 40, height: 40, borderRadius: 20, backgroundColor: t.primaryTint, alignItems: "center", justifyContent: "center" }}><Txt weight="700" tone={t.primary}>{initials(x.name)}</Txt></View>}
          right={r.right} rightSub={r.sub} />;
      })}
    </ListScreen>
  );
}
