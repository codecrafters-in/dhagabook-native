import { View, Pressable } from "react-native";
import { newPlace, nextLabel, type PlaceRow } from "./party-place-logic";
import { Button, Card, Field, Txt, t } from "./ui";

type Props = { rows: PlaceRow[]; set: (rows: PlaceRow[]) => void; remove: (r: PlaceRow) => void };
const change = ({ rows, set }: Props, key: string, p: Partial<PlaceRow>) => set(rows.map((x) => (x.key === key ? { ...x, ...p, dirty: true } : x)));

/** Two fields side by side. */
export const Pair = ({ a, b }: { a: React.ReactNode; b: React.ReactNode }) => <View style={{ flexDirection: "row", gap: 10 }}><View style={{ flex: 1 }}>{a}</View><View style={{ flex: 1 }}>{b}</View></View>;

const Box = ({ title, onRemove, children }: { title: string; onRemove: () => void; children: React.ReactNode }) => (
  <View style={{ borderWidth: 1, borderColor: t.line, borderRadius: 16, padding: 12, gap: 12, backgroundColor: t.bg }}>
    <View style={{ flexDirection: "row", alignItems: "center", justifyContent: "space-between" }}>
      <Txt size={15} weight="700" lines={1} style={{ flex: 1 }}>{title}</Txt>
      <Pressable accessibilityRole="button" accessibilityLabel={`Remove ${title}`} hitSlop={10} onPress={onRemove}><Txt size={13} weight="700" tone={t.alert}>Remove</Txt></Pressable>
    </View>
    {children}
  </View>
);

const PLACES = [["Shop", "Shop"], ["Godown", "Godown"], ["Office", "Office"], ["", "Other"]] as const;
/** Shop, godown, office: as many addresses as the party has. */
export function AddressFields(p: Props) {
  const on = (k: string) => (field: keyof PlaceRow) => (v: string) => change(p, k, { [field]: v });
  return (
    <>
      {p.rows.filter((r) => r.kind === "address").map((r) => {
        const set = on(r.key);
        return (
          <Box key={r.key} title={r.label || "Another address"} onRemove={() => p.remove(r)}>
            <Field label="Address line" value={r.address} onChangeText={set("address")} maxLength={300} autoCapitalize="words" />
            <Pair a={<Field label="City" value={r.city} onChangeText={set("city")} maxLength={80} autoCapitalize="words" />} b={<Field label="Pincode" value={r.pincode} onChangeText={set("pincode")} maxLength={10} keyboardType="number-pad" />} />
            <Pair a={<Field label="Person there" value={r.contactName} onChangeText={set("contactName")} maxLength={80} autoCapitalize="words" />} b={<Field label="Phone there" value={r.phone} onChangeText={set("phone")} maxLength={30} keyboardType="phone-pad" />} />
            <Field label="Name of this address" value={r.label} onChangeText={set("label")} maxLength={60} placeholder="Shop, godown 2" autoCapitalize="words" />
          </Box>
        );
      })}
      <View style={{ gap: 8 }}>
        <Txt size={13} weight="600" tone={t.muted}>Add another address</Txt>
        <View style={{ flexDirection: "row", gap: 8 }}>
          {PLACES.map(([l, text]) => (
            <Pressable key={text} accessibilityRole="button" accessibilityLabel={`Add ${text.toLowerCase()} address`} onPress={() => p.set([...p.rows, newPlace("address", nextLabel(p.rows, l))])}
              style={{ flexGrow: 1, paddingHorizontal: 6, minHeight: 44, borderRadius: 12, alignItems: "center", justifyContent: "center", backgroundColor: t.primaryTint }}><Txt size={13} weight="700" tone={t.primary}>+ {text}</Txt></Pressable>
          ))}
        </View>
      </View>
    </>
  );
}

/** The people to call: owner, accounts, godown keeper. */
export function ContactFields(p: Props) {
  return (
    <Card title="More contacts" sub="Other people you talk to there: accounts, purchase, godown">
      {p.rows.filter((r) => r.kind === "contact").map((r) => (
        <Box key={r.key} title={r.contactName || "New contact"} onRemove={() => p.remove(r)}>
          <Field label="Name" value={r.contactName} onChangeText={(contactName) => change(p, r.key, { contactName })} maxLength={80} autoCapitalize="words" />
          <Pair a={<Field label="Phone" value={r.phone} onChangeText={(phone) => change(p, r.key, { phone })} maxLength={30} keyboardType="phone-pad" />} b={<Field label="Work" value={r.label} onChangeText={(label) => change(p, r.key, { label })} maxLength={60} placeholder="Accounts" autoCapitalize="words" />} />
        </Box>
      ))}
      <Button kind="ghost" icon="plus" label="Add a contact" onPress={() => p.set([...p.rows, newPlace("contact")])} />
    </Card>
  );
}
