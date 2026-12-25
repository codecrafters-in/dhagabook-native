import { useLocalSearchParams } from "expo-router";
import { ProductFormScreen } from "../../lib/product-form";

export default function NewProduct() {
  const { copy } = useLocalSearchParams<{ copy?: string }>();
  return <ProductFormScreen copyFrom={copy} />;
}
