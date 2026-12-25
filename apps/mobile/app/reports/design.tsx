import { useState } from "react";
import { View } from "react-native";
import type { SalesByDesignColour } from "@dhagabook/shared";
import { api } from "../../lib/client";
import { rupees } from "../../lib/format";
import { useLoad } from "../../lib/hooks";
import { CsvButton, qtyText, Share, Stats, sumByUnit, unitShort, useReportFilter } from "../../lib/report-ui";
import { Async, Card, Empty, Screen, Txt, t } from "../../lib/ui";
import { Select } from "../../lib/ui-forms";

export default function DesignReport() {
  const f = useReportFilter(), [cat, setCat] = useState("");
  const cats = useLoad(() => api.get<{ id: string; name: string }[]>("/masters/categories").catch(() => []));
  const load = useLoad(() => (f.ready ? api.get<SalesByDesignColour[]>("/reports/sales-by-design-colour", { from: f.from, to: f.to, book: f.book, categoryId: cat || undefined }) : Promise.resolve(null)), [f.key, cat]);
  return (
    <Screen title="Sales by design and color" back="/reports" refresh={load}>
      {f.bar}
      {(cats.data?.length ?? 0) > 0 ? <Select value={cat} onChange={setCat} placeholder="All categories" allowEmpty emptyLabel="All categories" options={(cats.data ?? []).map((c) => ({ value: c.id, label: c.name }))} /> : null}
      <Async load={load}>{(rows) => rows.length === 0 ? <Empty title="No sales in this period" hint="Choose another period above." /> : (
        <>
          <Stats items={[{ label: "Total", value: rupees(rows.reduce((a, r) => a + r.amount, 0)), note: `before GST · ${sumByUnit(rows)}`, tone: "good", wide: true }]} />
          <Card title="Best sellers first">
            {rows.map((r) => (
              <View key={r.designId + r.colour} style={{ gap: 6, paddingVertical: 6 }}>
                <View style={{ flexDirection: "row", gap: 10, alignItems: "center" }}>
                  {r.hex ? <View style={{ width: 20, height: 20, borderRadius: 10, backgroundColor: r.hex, borderWidth: 1, borderColor: t.line }} /> : null}
                  <Txt size={15} weight="600" style={{ flex: 1 }}>{r.colour ? `${r.label}, ${r.colour}` : r.label}</Txt><Txt size={15} weight="700">{rupees(r.amount)}</Txt>
                </View>
                <Share part={r.share} />
                <Txt size={12} tone={t.muted}>{qtyText(r.qty, unitShort(r.unit, r.unitCode))} · {r.share}%</Txt>
              </View>
            ))}
          </Card>
          <CsvButton name="sales-by-design-colour.csv" rows={() => [["Design", "Color", "Qty", "Unit", "Amount", "Share"], ...rows.map((r) => [r.label, r.colour, r.qty, unitShort(r.unit, r.unitCode), r.amount, `${r.share}%`])]} />
        </>
      )}</Async>
    </Screen>
  );
}
