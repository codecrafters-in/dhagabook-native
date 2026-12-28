import { useState } from "react";
import { useLocalSearchParams } from "expo-router";
import type { PurchaseOrderItem, PurchaseOrderPage } from "@dhagabook/shared";
import { api } from "../../lib/client";
import { allRows, pageOf } from "../../lib/all-rows";
import { stillToCome } from "../../lib/home-logic";
import { useDebounced, usePages } from "../../lib/hooks";
import { PAGE } from "../../lib/pages";
import { inr, rupees, shortDate } from "../../lib/format";
import { FilterSheet, ListScreen } from "../../lib/list";
import { PO_LABEL } from "../../lib/purchase-calc";
import { BuyTabs, DateFilter, dateTags } from "../../lib/purchase-bits";
import { DocRow } from "../../lib/ui-sales";
import { go } from "../../lib/ui";

type Status = "all" | "come" | "draft" | "sent" | "part_received" | "received" | "cancelled";
type Sort = "new" | "old" | "high" | "due";
const SORTS: [Sort, string][] = [["new", "Newest"], ["old", "Oldest"], ["high", "Highest amount"], ["due", "Expected date"]];
const NOUN = ["order", "orders"] as const;

/** Placed orders whose goods have not all come, the soonest expected first. */
async function toCome(q: Record<string, string>) {
  const got = await Promise.all(["sent", "part_received"].map((status) => allRows<PurchaseOrderItem>("/purchase/orders", { ...q, status })));
  return got.flatMap((x) => x.all).filter(stillToCome).sort((a, b) => (a.expectedDate ?? "9").localeCompare(b.expectedDate ?? "9") || b.date.localeCompare(a.date));
}

/** Purchase orders: placed with vendors, received into stock, then billed. */
export default function PurchaseOrders() {
  const [f, setF] = useState<Status>(useLocalSearchParams<{ f?: string }>().f === "come" ? "come" : "all");
  const [sort, setSort] = useState<Sort>("new");
  const [q, setQ] = useState("");
  const [from, setFrom] = useState("");
  const [to, setTo] = useState("");
  const [sheet, setSheet] = useState(false);
  const dq = useDebounced(q);
  const list = usePages(async (page) => f === "come" ? pageOf(await toCome({ archived: "0", q: dq, from, to }), page, PAGE) : api.get<PurchaseOrderPage>("/purchase/orders", { archived: "0", q: dq, from, to, status: f === "all" ? undefined : f, page, limit: PAGE, sort }), [f, dq, from, to, sort]);
  const dates = { from, to, setFrom, setTo }, active = from || to ? 1 : 0;
  // A fully received order shows Received even before the status catches up.
  const shown = (o: PurchaseOrderItem) => ((o.status === "sent" || o.status === "part_received") && o.qty > 0 ? (o.receivedQty >= o.qty ? "received" : o.receivedQty > 0 ? "part_received" : o.status) : o.status);
  return (
    <ListScreen archive="po,purchase_order" title="Purchase" add={{ label: "New purchase order", href: "/purchase/order-new" }} load={list} pages={list.pages} noun={NOUN} tabs={<BuyTabs current="po" />}
      search={{ value: q, onChange: setQ, placeholder: "Search order or supplier", onFilters: () => setSheet(true), active }}
      chips={{ value: f, onChange: setF, items: [{ value: "all", label: "All" }, { value: "come", label: "To receive" }, { value: "draft", label: "Draft" }, { value: "sent", label: "Placed" }, { value: "part_received", label: "Part received" }, { value: "received", label: "Received" }, { value: "cancelled", label: "Cancelled" }] }}
      sort={f === "come" ? undefined : { value: sort, onChange: setSort, items: SORTS }} tags={dateTags(dates)}
      empty={{ narrowed: !!(dq || active || f !== "all"), title: "No purchase orders yet", hint: "Place an order with a supplier, then receive it into stock." }}
      sheets={<FilterSheet visible={sheet} onClose={() => setSheet(false)} active={active} onClear={() => { setFrom(""); setTo(""); }} pages={list.pages} busy={list.loading || !list.data} noun={NOUN}><DateFilter {...dates} /></FilterSheet>}>
      {list.data?.items.map((o) => {
        const st = shown(o);
        return <DocRow key={o.id} number={o.number} party={o.partyName} amount={rupees(o.total)} badge={PO_LABEL[st] ?? st} tone={st === "received" ? "good" : st === "cancelled" || st === "draft" ? "muted" : "warn"}
          sub={[shortDate(o.date), o.expectedDate ? `by ${shortDate(o.expectedDate)}` : "", o.status === "draft" || o.status === "cancelled" ? "" : `${inr(o.receivedQty)} of ${inr(o.qty)} received`].filter(Boolean).join(" · ")} onPress={() => go(`/purchase/order/${o.id}`)} />;
      })}
    </ListScreen>
  );
}
