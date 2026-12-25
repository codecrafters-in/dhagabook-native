import { Platform } from "react-native";
import { toCsv, type Cell } from "./csv";

/**
 * Save a file on the device. On a phone it is written to the app's cache and the system share sheet opens
 * (Save to Files, WhatsApp, Mail, Print...). On the web it downloads like any file.
 */
export async function saveFile(name: string, data: Uint8Array | string, mime: string): Promise<void> {
  if (Platform.OS === "web") {
    const a = document.createElement("a");
    a.href = URL.createObjectURL(new Blob([data as BlobPart], { type: mime }));
    a.download = name;
    a.click();
    setTimeout(() => URL.revokeObjectURL(a.href), 10_000);
    return;
  }
  // require, not import(): import() is fetched as a separate piece on the phone, and there File came back empty.
  // eslint-disable-next-line @typescript-eslint/no-require-imports
  const { File, Paths } = require("expo-file-system") as typeof import("expo-file-system");
  // eslint-disable-next-line @typescript-eslint/no-require-imports
  const Sharing = require("expo-sharing") as typeof import("expo-sharing");
  const file = new File(Paths.cache, name);
  if (file.exists) file.delete();
  file.create();
  file.write(data);
  if (await Sharing.isAvailableAsync()) await Sharing.shareAsync(file.uri, { mimeType: mime, dialogTitle: name, ...(mime === "application/pdf" ? { UTI: "com.adobe.pdf" } : {}) });
}

/** Rows as CSV. Text that a spreadsheet would run as a formula gets a quote in front, so a party name can never do that. */
export const saveCsv = (name: string, rows: Cell[][]): Promise<void> => saveFile(name, `\uFEFF${toCsv(rows)}`, "text/csv");
