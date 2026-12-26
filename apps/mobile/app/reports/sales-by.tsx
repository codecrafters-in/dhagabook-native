import { View } from "react-native";
import { useLocalSearchParams } from "expo-router";
import type { SalesByRow } from "@dhagabook/shared";
import { api } from "../../lib/client";
import { rupees } from "../../lib/format";
import { useLoad } from "../../lib/hooks";
import { CsvButton, pct, qtyText, Share, Stats, sumByUnit, unitShort, useReportFilter } from "../../lib/report-ui";
import { Async, Card, Empty, Screen, Txt, t } from "../../lib/ui";

const KINDS = {
  party: { title: "Sales by party", col: "Customer", dim: "customer" }, agent: { title: "Sales by agent", col: "Agent", dim: "agent" }, vendor: { title: "Purchase by supplier", col: "Supplier", dim: "" },
} as const;

/** Who bought most, what each agent brought in, or who you bought from. `?kind=party|agent|vendor`. */
export default function SalesBy() {
  const p = useLocalSearchParams<{ kind?: string }>(), kind = p.kind === "agent" || p.kind === "vendor" ? p.kind : "party", k = KINDS[kind], f = useReportFilter();
  const load = useLoad(() => (!f.ready ? Promise.resolve(null) : kind === "vendor" ? api.get<SalesByRow[]>("/reports/purchase-by-vendor", { from: f.from, to: f.to, book: f.book }) : api.get<SalesByRow[]>("/reports/sales-by", { dim: k.dim, from: f.from, to: f.to, book: f.book })), [kind, f.key]);
  return (
    <Screen title={k.title} back="/reports" refresh={load}>
      {f.bar}
      <Async load={load}>{(rows) => {
        const total = rows.reduce((a, r) => a + r.amount, 0), real = kind === "agent" ? rows.filter((r) => !r.label.startsWith("Direct")) : rows;
        return rows.length === 0 ? <Empty title="Nothing in this period" hint="Choose another period above." /> : (
          <>
            <Stats items={[{ label: "Total", value: rupees(total), note: `before GST · ${sumByUnit(rows)}`, tone: "good", wide: true }, { label: `Top ${k.col.toLowerCase()}`, value: real[0]?.label ?? "None", note: real[0] ? `${pct(real[0].amount, total)}% of the total` : undefined }, { label: `${k.col}s`, value: real.length }]} />
            <Card title={`All ${k.col.toLowerCase()}s`}>
              {rows.map((r) => (
                <View key={r.label} style={{ gap: 6, paddingVertical: 6 }}>
                  <View style={{ flexDirection: "row", gap: 10 }}><Txt size={15} weight="600" style={{ flex: 1 }}>{r.label}</Txt><Txt size={15} weight="700">{rupees(r.amount)}</Txt></View>
                  <Share part={pct(r.amount, total)} />
                  <Txt size={12} tone={t.muted}>{qtyText(r.qty, unitShort(r.unit, r.unitCode))} · {pct(r.amount, total)}%</Txt>
                </View>
              ))}
            </Card>
            <CsvButton name={`${kind}-report.csv`} rows={() => [[k.col, "Qty", "Unit", "Amount", "Share"], ...rows.map((r) => [r.label, r.qty, unitShort(r.unit, r.unitCode), r.amount, `${pct(r.amount, total)}%`])]} />
          </>
        );
      }}</Async>
    </Screen>
  );
}
