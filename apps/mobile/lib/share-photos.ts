import { Platform, TurboModuleRegistry } from "react-native";
import * as Manip from "expo-image-manipulator";
import type { ProductListItem } from "@dhagabook/shared";
import { api } from "./client";
import { batches, photoName, SEND_BATCH, withPhoto } from "./product-logic";
import { imgUrl } from "./ui-items";

type Item = Pick<ProductListItem, "id" | "designNo" | "name" | "imageUrl">;

/** The photos as JPEG files. They are stored as WebP, which WhatsApp would show as a sticker. */
async function jpegFiles(items: Item[]): Promise<string[]> {
  // require, not import(): see save-file.ts.
  // eslint-disable-next-line @typescript-eslint/no-require-imports
  const { Directory, File, Paths } = require("expo-file-system") as typeof import("expo-file-system");
  const dir = new Directory(Paths.cache, "share");
  if (dir.exists) dir.delete(); // the photos of the last share
  dir.create();
  const out: string[] = [];
  for (const [i, p] of items.entries()) {
    const raw = await File.downloadFileAsync(imgUrl(p.imageUrl)!, new File(dir, `${i + 1}.webp`), { idempotent: true });
    const m = await Manip.manipulateAsync(raw.uri, [], { compress: 0.9, format: Manip.SaveFormat.JPEG });
    const to = new File(dir, photoName(p.designNo, i));
    await new File(m.uri).move(to);
    out.push(to.uri);
  }
  return out;
}

async function shareOnWeb(items: Item[]): Promise<void> {
  const files = await Promise.all(items.map(async (p, i) => {
    const m = await Manip.manipulateAsync(imgUrl(p.imageUrl)!, [], { compress: 0.9, format: Manip.SaveFormat.JPEG });
    return new File([await (await fetch(m.uri)).blob()], photoName(p.designNo, i), { type: "image/jpeg" });
  }));
  if (!navigator.canShare?.({ files })) throw new Error("This browser cannot share photos. Use the app on your phone.");
  try { await navigator.share({ files }); } catch (e) { if ((e as Error).name !== "AbortError") throw e; }
}

/** Open the phone's share screen with the photos of these products, to pick WhatsApp and any chat. Nothing is sent by us. */
export async function sharePhotos(all: Item[]): Promise<void> {
  const items = withPhoto(all);
  if (Platform.OS === "web") return shareOnWeb(items);
  // Expo Go does not have this native part, and loading the library without it crashes.
  const many = TurboModuleRegistry.get("RNShare") !== null;
  if (!many && items.length > 1) throw new Error("Expo Go can share only one photo at a time. Install the Dhagabook app build to share many together.");
  const urls = await jpegFiles(items);
  if (many) {
    // eslint-disable-next-line @typescript-eslint/no-require-imports
    const { default: RNShare } = require("react-native-share") as typeof import("react-native-share");
    await RNShare.open({ urls, type: "image/jpeg", failOnCancel: false });
    return;
  }
  // eslint-disable-next-line @typescript-eslint/no-require-imports
  const Sharing = require("expo-sharing") as typeof import("expo-sharing");
  await Sharing.shareAsync(urls[0]!, { mimeType: "image/jpeg", UTI: "public.jpeg" });
}

/** Send the photos from the company's connected WhatsApp number, without a template. `onSent` gets the ids that went out, so a retry does not send them twice. Returns an error message, or "". */
export async function sendPhotos(peer: string, all: Item[], onSent: (ids: string[]) => void): Promise<string> {
  for (const part of batches(withPhoto(all), SEND_BATCH)) {
    const r = await api.post<{ sent: number; error?: string }>(`/whatsapp/conversations/${peer}/share`, { items: part.map((p) => ({ productId: p.id, caption: `${p.designNo} ${p.name}`.trim() })) });
    onSent(part.slice(0, r.sent).map((p) => p.id));
    if (r.error) return r.error;
  }
  return "";
}
