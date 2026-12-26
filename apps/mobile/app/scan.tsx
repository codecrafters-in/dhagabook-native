import { useRef, useState } from "react";
import { View } from "react-native";
import { CameraView, useCameraPermissions } from "expo-camera";
import { router } from "expo-router";
import type { ProductPage, StockVariantHit } from "@dhagabook/shared";
import { api } from "../lib/client";
import { friendlyError } from "../lib/errors";
import { Button, Card, Field, Note, Row, Screen, Txt, t } from "../lib/ui";

let last: { id: string; title: string; sub: string } | null = null;

/** Scan a barcode or QR label with the camera, or type the code. Opens the product. */
export default function Scan() {
  const [perm, ask] = useCameraPermissions();
  const [code, setCode] = useState("");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const [, bump] = useState(0);
  const lock = useRef(false);

  async function find(c: string) {
    const v = c.trim();
    if (!v || lock.current) return;
    lock.current = true; setBusy(true); setError("");
    try {
      // SKU or EAN of a colour and width first, then name or design number.
      const hit = (await api.get<StockVariantHit[]>("/stock/variants", { q: v }).catch(() => [] as StockVariantHit[])).find((h) => h.sku.toLowerCase() === v.toLowerCase());
      let productId: string | undefined;
      if (hit) productId = (await api.get<ProductPage>("/products", { q: v, limit: 1 })).items[0]?.id;
      const p = productId ? null : (await api.get<ProductPage>("/products", { q: v, limit: 1 })).items[0];
      const id = productId ?? p?.id;
      if (!id) { setError(`No product matches ${v}.`); lock.current = false; return; }
      last = { id, title: hit?.label ?? `${p?.designNo ?? ""} ${p?.name ?? ""}`.trim(), sub: hit ? `${hit.qty} ${hit.unit} in stock` : p?.trackStock === false ? "Stock is not counted" : `${p?.stock ?? 0} in stock` };
      bump((n) => n + 1);
      router.push(`/product/${id}`);
      setTimeout(() => { lock.current = false; }, 1500);
    } catch (x) { setError(friendlyError(x)); lock.current = false; } finally { setBusy(false); }
  }

  return (
    <Screen title="Scan" back="/catalog">
      <View style={{ height: 220, borderRadius: 16, backgroundColor: t.ink, overflow: "hidden", alignItems: "center", justifyContent: "center", padding: 16 }}>
        {perm?.granted ? <CameraView style={{ position: "absolute", top: 0, left: 0, right: 0, bottom: 0 }} facing="back" barcodeScannerSettings={{ barcodeTypes: ["ean13", "ean8", "code128", "qr", "code39", "upc_a"] }} onBarcodeScanned={(r) => void find(r.data)} />
          : <><Txt tone={t.primaryOnColor} weight="600">Point the camera at a barcode or QR label</Txt><View style={{ height: 10 }} /><Button kind="ghost" label="Allow camera" onPress={() => void ask()} /></>}
      </View>
      <Field label="Or type the code" value={code} onChangeText={setCode} placeholder="Barcode, SKU or design number" returnKeyType="search" onSubmitEditing={() => void find(code)} />
      {error ? <Note bad>{error}</Note> : null}
      <Button label="Find product" onPress={() => void find(code)} busy={busy} disabled={!code.trim()} />
      {last ? <Card title="Last scanned"><Row first title={last.title} sub={last.sub} href={`/product/${last.id}`} /></Card> : null}
    </Screen>
  );
}
