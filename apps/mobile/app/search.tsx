import { partyWord } from "@dhagabook/shared";
import { useState } from "react";
import type { PartyListItem, ProductPage, SalesDocPage } from "@dhagabook/shared";
import { api } from "../lib/client";
import { useDebounced, useLoad } from "../lib/hooks";
import { docChip } from "../lib/forms";
import { meters, rupees, shortDate, todayIso } from "../lib/format";
import { Async, Badge, Card, Empty, Field, Row, Screen, Txt } from "../lib/ui";

/** One search box for customers, vendors, invoices, purchase bills and products. */
export default function Search() {
  const [q, setQ] = useState("");
  const dq = useDebounced(q).trim();
  const res = useLoad(async () => {
    if (dq.length < 2) return null;
    const none = { items: [], nextCursor: null } as SalesDocPage;
    const [parties, invoices, bills, products] = await Promise.all([
      api.get<PartyListItem[]>("/parties/search", { q: dq }).catch(() => [] as PartyListItem[]),
      api.get<SalesDocPage>("/sales/docs", { kind: "invoice", q: dq, limit: 5 }).catch(() => none),
      api.get<SalesDocPage>("/purchase/docs", { q: dq, limit: 4 }).catch(() => none),
      api.get<ProductPage>("/products", { q: dq, limit: 5 }).catch(() => null),
    ]);
    return { parties: parties.slice(0, 6), invoices: invoices.items, bills: bills.items, products: products?.items ?? [] };
  }, [dq]);
  const hint = dq.length < 2;
  return (
    <Screen title="Search" back="/home" scroll>
      <Field value={q} onChangeText={setQ} placeholder="Customer, supplier, bill or item" autoFocus returnKeyType="search" />
      {hint ? <Empty title="Search everything" hint="Type at least 2 letters of a name, phone, bill number or item code." /> : (
        <Async load={res}>{(r) => {
          if (!r) return null;
          const total = r.parties.length + r.invoices.length + r.bills.length + r.products.length;
          if (total === 0) return <Empty title="Nothing found" hint="Try another spelling, or part of the phone number." />;
          return (
            <>
              {r.parties.length > 0 ? <Card title="Customers and suppliers">{r.parties.map((p, i) => <Row key={p.id} first={i === 0} href={`/party/${p.id}`} title={p.name} sub={[p.kinds.map(partyWord).join(", "), p.city || p.phone].filter(Boolean).join(" · ")} />)}</Card> : null}
              {r.invoices.length > 0 ? <Card title="Bills">{r.invoices.map((d, i) => { const c = docChip(d, todayIso()); return <Row key={d.id} first={i === 0} href={`/invoice/${d.id}`} title={d.partyName} sub={`${d.number || "Draft"} · ${shortDate(d.date)}`} right={<><Txt size={14} weight="700">{rupees(d.total)}</Txt><Badge label={c.label} tone={c.tone} /></>} />; })}</Card> : null}
              {r.bills.length > 0 ? <Card title="Purchase bills">{r.bills.map((d, i) => <Row key={d.id} first={i === 0} href={`/invoice/${d.id}?kind=bill`} title={d.partyName} sub={`${d.vendorBillNo || d.number || "Draft"} · ${shortDate(d.date)}`} right={rupees(d.total)} />)}</Card> : null}
              {r.products.length > 0 ? <Card title="Items">{r.products.map((p, i) => <Row key={p.id} first={i === 0} href={`/product/${p.id}`} title={`${p.designNo} ${p.name}`.trim()} sub={rupees(p.priceWholesale || p.mrp)} right={p.trackStock ? meters(p.stock) : undefined} />)}</Card> : null}
            </>
          );
        }}</Async>
      )}
    </Screen>
  );
}
