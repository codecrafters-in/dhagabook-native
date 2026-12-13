import { useLocalSearchParams } from "expo-router";
import { PartyFormScreen } from "../../lib/party-form";
import { Screen } from "../../lib/ui";

/** Edit a party: the same form as adding, with every field. */
export default function EditParty() {
  const { id } = useLocalSearchParams<{ id: string }>();
  return <Screen title="Edit party" back={`/party/${id}`}><PartyFormScreen id={id} /></Screen>;
}
