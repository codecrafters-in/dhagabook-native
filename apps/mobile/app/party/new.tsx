import { useLocalSearchParams } from "expo-router";
import type { PartyKind } from "@dhagabook/shared";
import { PartyFormScreen } from "../../lib/party-form";

const KINDS = ["customer", "vendor", "agent", "transporter"];
export default function NewParty() {
  const { kind } = useLocalSearchParams<{ kind?: string }>();
  const k = KINDS.includes(kind ?? "") ? (kind as PartyKind) : "customer";
  return <PartyFormScreen firstKind={k} />;
}
