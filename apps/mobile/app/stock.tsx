import type { StockOverview } from "@dhagabook/shared";
import { api } from "../lib/client";
import { useLoad } from "../lib/hooks";
import { meters, rupees } from "../lib/format";
import { Async, Card, IconButton, Note, Row, Screen, Txt, go, t } from "../lib/ui";

export default function Stock() {
  const load = useLoad(async () => {
    const [all, low] = await Promise.all([api.get<StockOverview>("/stock/overview", { limit: 1 }), api.get<StockOverview>("/stock/overview", { below: "1", limit: 30 })]);
    return { kpis: all.kpis, low: low.items };
  });
  return (
    <Screen tab="Stock" title="Stock" right={<IconButton glyph="▣" label="Scan" onPress={() => go("/scan")} />}>
      <Async load={load}>{({ kpis, low }) => (
        <>
          <Card>
            <Txt size={12} weight="600" tone={t.muted}>Stock value</Txt>
            <Txt size={26} weight="700">{rupees(kpis.stockValue)}</Txt>
            <Txt size={13} tone={t.muted}>{kpis.belowAlert} low stock items · {kpis.designs} designs · {meters(kpis.totalOnHand)} on hand</Txt>
          </Card>
          <Card title="Low stock">
            {low.length === 0 ? <Note>Nothing is below its alert level.</Note> : low.map((i, n) => (
              <Row key={i.variantId} first={n === 0} href={`/product/${i.productId}`} title={`${i.designNo} ${i.name}`.trim()} sub={`${i.colour ?? "-"} · ${i.size}`} right={meters(i.onHand)} />
            ))}
          </Card>
          <Note>Moving stock and counting are done on the web app for now.</Note>
        </>
      )}</Async>
    </Screen>
  );
}
