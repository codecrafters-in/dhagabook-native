import * as ImagePicker from "expo-image-picker";
import * as Manip from "expo-image-manipulator";
import { api } from "./client";
import { fromBase64 } from "./sales-pdf-util";
import type { ImageInfo } from "@dhagabook/shared";

export type PhotoSource = "camera" | "gallery";
export interface Picked { uri: string; width: number; height: number }

/** Take a photo or choose one; null when cancelled. */
export async function pickPhotos(source: PhotoSource, multiple = false): Promise<Picked[] | null> {
  if (source === "camera") {
    const perm = await ImagePicker.requestCameraPermissionsAsync();
    if (!perm.granted) throw new Error("Allow camera access in Settings to take photos.");
    const r = await ImagePicker.launchCameraAsync({ mediaTypes: ["images"], quality: 0.9 });
    return r.canceled ? null : r.assets.map((a) => ({ uri: a.uri, width: a.width, height: a.height }));
  }
  const r = await ImagePicker.launchImageLibraryAsync({ mediaTypes: ["images"], quality: 0.9, allowsMultipleSelection: multiple });
  return r.canceled ? null : r.assets.map((a) => ({ uri: a.uri, width: a.width, height: a.height }));
}

/** Shrink to 2000px JPEG (Vercel caps request bodies at 4.5 MB), then post the raw bytes to the same endpoint the web app uses.
 *  The picture comes back from the resizer itself: reading its file again fails on Android inside Expo Go. */
export async function uploadPhotoTo<T>(path: string, p: Picked): Promise<T> {
  const k = Math.min(1, 2000 / Math.max(p.width || 2000, p.height || 2000));
  for (const q of [0.85, 0.7, 0.5]) {
    const m = await Manip.manipulateAsync(p.uri, k < 1 ? [{ resize: { width: Math.round((p.width || 2000) * k) } }] : [], { compress: q, format: Manip.SaveFormat.JPEG, base64: true });
    const bytes = fromBase64(m.base64 ?? "");
    if (!bytes.length) throw new Error("That photo could not be read. Choose it again.");
    if (bytes.length < 4_000_000) return api.upload<T>(path, bytes, "image/jpeg");
  }
  throw new Error("That photo is too large even after shrinking.");
}

export const uploadProductPhoto = (productId: string, p: Picked, opt: { slot?: string; colourId?: string } = {}): Promise<ImageInfo> =>
  uploadPhotoTo<ImageInfo>(`/products/${productId}/images${opt.slot ? `?slot=${opt.slot}` : opt.colourId ? `?colourId=${opt.colourId}` : ""}`, p);
