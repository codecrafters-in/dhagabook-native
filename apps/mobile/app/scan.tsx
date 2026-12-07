import { useState } from "react";
import { View } from "react-native";
import { router } from "expo-router";
import type { ProductPage } from "@dhagabook/shared";
import { api } from "../lib/client";
import { Button, Card, Field, Note, Row, Screen, Txt, t } from "../lib/ui";

let last: { id: string; title: string; sub: string } | null = null;

/** expo-camera is not installed, so the code is typed (or pasted from a scanner keyboard). */
export default function Scan() {
  const [code, setCode] = useState("");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const [, bump] = useState(0);

  async function find() {
    setBusy(true); setError("");
    try {
      const p = await api.get<ProductPage>("/products", { q: code.trim(), limit: 1 });
      const hit = p.items[0];
      if (!hit) { setError("No product matches this code."); return; }
      last = { id: hit.id, title: `${hit.designNo} ${hit.name}`.trim(), sub: `${hit.stock} m in stock` };
      bump((n) => n + 1);
      router.push(`/product/${hit.id}`);
    } catch (x) { setError((x as Error).message); } finally { setBusy(false); }
  }

  return (
    <Screen title="Scan" back="/home">
      <View style={{ height: 180, borderRadius: 16, backgroundColor: t.ink, alignItems: "center", justifyContent: "center", padding: 16 }}>
        <Txt tone={t.primaryOnColor} weight="600">Point at a barcode or QR label</Txt>
        <Txt size={12} tone={t.chartBar}>Camera scanning is not enabled in this build</Txt>
      </View>
      <Field label="Type code" value={code} onChangeText={setCode} placeholder="Barcode, SKU or design number" returnKeyType="search" onSubmitEditing={find} />
      {error ? <Note bad>{error}</Note> : null}
      <Button label="Find product" onPress={find} busy={busy} disabled={!code.trim()} />
      {last ? <Card title="Last scanned"><Row first title={last.title} sub={last.sub} href={`/product/${last.id}`} /></Card> : null}
    </Screen>
  );
}
