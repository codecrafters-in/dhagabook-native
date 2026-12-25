import { useLocalSearchParams } from "expo-router";
import { ProductFormScreen } from "../../lib/product-form";

/** Edit a product: the same form as adding. `?section=prices` opens only that part. */
export default function EditProduct() {
  const { id, section } = useLocalSearchParams<{ id: string; section?: string }>();
  return <ProductFormScreen id={id} section={section} />;
}
