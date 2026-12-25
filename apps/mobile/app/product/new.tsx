import { useLocalSearchParams } from "expo-router";
import { ProductFormScreen } from "../../lib/product-form";

export default function NewProduct() {
  const { copy, after } = useLocalSearchParams<{ copy?: string; after?: string }>();
  return <ProductFormScreen key={after ?? "new"} copyFrom={after ? undefined : copy} saved={!!after} />;
}
