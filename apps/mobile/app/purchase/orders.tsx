import { useState } from "react";
import type { PurchaseOrderItem, PurchaseOrderPage } from "@dhagabook/shared";
import { api } from "../../lib/client";
import { useDebounced, useLoad } from "../../lib/hooks";
import { inr, rupees, shortDate } from "../../lib/format";
import { PO_LABEL } from "../../lib/purchase-calc";
import { BuyTabs } from "../../lib/purchase-bits";
import { DateField, SheetFrame } from "../../lib/ui-forms";
import { Async, Badge, Button, Chips, Empty, Field, IconButton, Note, Row, Screen, Txt, go } from "../../lib/ui";

type Status = "all" | "draft" | "sent" | "part_received" | "received" | "cancelled";

/** Purchase orders: placed with vendors, received into stock, then billed. */
export default function PurchaseOrders() {
  const [f, setF] = useState<Status>("all");
  const [q, setQ] = useState("");
  const [from, setFrom] = useState("");
  const [to, setTo] = useState("");
  const [sheet, setSheet] = useState(false);
  const dq = useDebounced(q);
  const list = useLoad(() => api.get<PurchaseOrderPage>("/purchase/orders", { q: dq, from, to, status: f === "all" ? undefined : f, limit: 50 }), [f, dq, from, to]);
  const fab = { label: "Purchase order", href: "/purchase/order-new" };
  const filtered = !!(dq || from || to || f !== "all");
  // A fully received order shows Received even before the status catches up.
  const shown = (o: PurchaseOrderItem) => ((o.status === "sent" || o.status === "part_received") && o.qty > 0 ? (o.receivedQty >= o.qty ? "received" : o.receivedQty > 0 ? "part_received" : o.status) : o.status);
  return (
    <Screen title="Purchase orders" back="/menu" fab={fab} refresh={list} right={<IconButton glyph="filter" label="Date filter" onPress={() => setSheet(true)} />}>
      <BuyTabs current="po" />
      <Field value={q} onChangeText={setQ} placeholder="Search order or vendor" returnKeyType="search" />
      <Chips<Status> value={f} onChange={setF} items={[{ value: "all", label: "All" }, { value: "draft", label: "Draft" }, { value: "sent", label: "Placed" }, { value: "part_received", label: "Part received" }, { value: "received", label: "Received" }, { value: "cancelled", label: "Cancelled" }]} />
      {from || to ? <Note>Dates: {from || "start"} to {to || "today"}</Note> : null}
      <Async load={list}>{(p) => p.items.length === 0 ? <Empty title={filtered ? "No orders found" : "No purchase orders yet"} hint={filtered ? "Try another search or filter." : "Place an order with a vendor, then receive it into stock."} action={filtered ? undefined : fab} /> : (
        <>{p.items.map((o, i) => {
          const st = shown(o);
          return <Row key={o.id} first={i === 0} title={o.partyName} sub={`${o.number} · ${shortDate(o.date)}${o.expectedDate ? ` · by ${shortDate(o.expectedDate)}` : ""}`}
            right={<><Txt size={14} weight="700">{rupees(o.total)}</Txt><Badge label={PO_LABEL[st] ?? st} tone={st === "received" ? "good" : st === "cancelled" || st === "draft" ? "muted" : "warn"} /></>}
            rightSub={o.status === "draft" || o.status === "cancelled" ? undefined : `${inr(o.receivedQty)} of ${inr(o.qty)} received`} onPress={() => go(`/purchase/order/${o.id}`)} />;
        })}</>
      )}</Async>
      <SheetFrame visible={sheet} title="Dates" onClose={() => setSheet(false)}>
        <DateField label="From date" value={from} onChange={setFrom} quick={[0]} optional />
        <DateField label="To date" value={to} onChange={setTo} quick={[0]} optional />
        <Button label="Show orders" onPress={() => setSheet(false)} />
        <Button kind="ghost" label="Clear" onPress={() => { setFrom(""); setTo(""); setSheet(false); }} />
      </SheetFrame>
    </Screen>
  );
}
