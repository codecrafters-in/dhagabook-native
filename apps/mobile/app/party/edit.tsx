import { useLocalSearchParams } from "expo-router";
import { PartyFormScreen } from "../../lib/party-form";

/** Edit a party: the same form as adding, with every field. */
export default function EditParty() {
  const { id } = useLocalSearchParams<{ id: string }>();
  return <PartyFormScreen id={id} />;
}
