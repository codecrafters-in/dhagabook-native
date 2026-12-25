import { View } from "react-native";
import type { ShipTo } from "@dhagabook/shared";
import { deliverOptions, TYPED, type Where } from "./deliver-logic";
import { Field, Txt, t } from "./ui";
import { Select } from "./ui-forms";

/** Where the goods go: the usual address, the billing address, a saved shop or godown, or an address typed for this sale only. */
export function DeliverTo({ ctx, value, onChange, label = "Deliver to" }: { ctx: Where | null; value: ShipTo | null; onChange: (v: ShipTo | null) => void; label?: string }) {
  const d = deliverOptions(ctx, value), set = (p: Partial<ShipTo>) => onChange({ ...(value ?? TYPED), ...p });
  return (
    <View style={{ gap: 10 }}>
      <Select label={label} value={d.key} options={d.options} onChange={(k) => k && onChange(d.pick(k))} />
      {d.shown ? <Txt size={13} tone={t.muted}>{d.shown}</Txt> : null}
      {d.key === "typed" && value ? <>
        <Field label="Delivery address" value={value.address} onChangeText={(address) => set({ address })} maxLength={300} autoCapitalize="words" />
        <View style={{ flexDirection: "row", gap: 10 }}>
          <View style={{ flex: 1.4 }}><Field label="City" value={value.city} onChangeText={(city) => set({ city })} maxLength={80} autoCapitalize="words" /></View>
          <View style={{ flex: 1 }}><Field label="Pincode" value={value.pincode} onChangeText={(pincode) => set({ pincode })} maxLength={10} keyboardType="number-pad" /></View>
        </View>
        <Field label="Name of the place (optional)" value={value.label} onChangeText={(v) => set({ label: v })} maxLength={60} placeholder="Shop, godown 2" autoCapitalize="words" />
      </> : null}
    </View>
  );
}
