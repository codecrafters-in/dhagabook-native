import { useLocalSearchParams } from "expo-router";
import { ProductFormScreen } from "../../lib/product-form";
import { Screen } from "../../lib/ui";

export default function NewProduct() {
  const { copy } = useLocalSearchParams<{ copy?: string }>();
  return <Screen title="Add product" back="/catalog"><ProductFormScreen copyFrom={copy} /></Screen>;
}
