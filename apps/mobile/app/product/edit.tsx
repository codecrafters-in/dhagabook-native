import { useLocalSearchParams } from "expo-router";
import { ProductFormScreen } from "../../lib/product-form";
import { Screen } from "../../lib/ui";

/** Edit a product: the same form as adding. `?section=prices` opens only that part. */
export default function EditProduct() {
  const { id, section } = useLocalSearchParams<{ id: string; section?: string }>();
  return <Screen title="Edit product" back={`/product/${id}`}><ProductFormScreen id={id} section={section} /></Screen>;
}
