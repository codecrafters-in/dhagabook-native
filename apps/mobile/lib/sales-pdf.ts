import { Platform } from "react-native";
import { api } from "./client";
import { pdfFileName, pdfPath } from "./sales-pdf-util";

export { pdfFileName, pdfPath, toBase64 } from "./sales-pdf-util";

export async function fetchPdf(id: string, bill: boolean): Promise<{ data: ArrayBuffer; name: string }> {
  const r = await api.bytes(pdfPath(id, bill));
  return { data: r.data, name: r.name };
}

/**
 * Save the PDF on the device. On a phone it is written to the app's cache and the system share sheet opens
 * (Save to Files, WhatsApp, Mail, Print...). On the web it downloads like any file.
 */
export async function downloadPdf(id: string, bill: boolean, number: string): Promise<void> {
  const { data } = await fetchPdf(id, bill);
  const name = pdfFileName(number);
  if (Platform.OS === "web") {
    const a = document.createElement("a");
    a.href = URL.createObjectURL(new Blob([data], { type: "application/pdf" }));
    a.download = name;
    a.click();
    setTimeout(() => URL.revokeObjectURL(a.href), 10_000);
    return;
  }
  const [{ File, Paths }, Sharing] = await Promise.all([import("expo-file-system"), import("expo-sharing")]);
  const file = new File(Paths.cache, name);
  if (file.exists) file.delete();
  file.create();
  file.write(new Uint8Array(data));
  if (await Sharing.isAvailableAsync()) await Sharing.shareAsync(file.uri, { mimeType: "application/pdf", dialogTitle: name, UTI: "com.adobe.pdf" });
}
