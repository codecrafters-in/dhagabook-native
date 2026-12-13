import { useLocalSearchParams } from "expo-router";
import type { PartyKind } from "@dhagabook/shared";
import { PartyFormScreen } from "../../lib/party-form";
import { Screen } from "../../lib/ui";

const KINDS = ["customer", "vendor", "agent", "transporter"];
export default function NewParty() {
  const { kind } = useLocalSearchParams<{ kind?: string }>();
  const k = KINDS.includes(kind ?? "") ? (kind as PartyKind) : "customer";
  return <Screen title={`Add ${k}`} back="/parties"><PartyFormScreen firstKind={k} /></Screen>;
}
