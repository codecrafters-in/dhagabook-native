import { Platform } from "react-native";
import * as ImagePicker from "expo-image-picker";
import * as Manip from "expo-image-manipulator";
import { api } from "./client";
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

/** The bytes of a photo on the phone. Not fetch(uri).blob(): inside Expo Go the folder name has % signs, Android's fetch then finds no file and answers "File not found" as if it were the photo. */
async function readBytes(uri: string): Promise<Uint8Array> {
  if (Platform.OS === "web") return new Uint8Array(await (await fetch(uri)).arrayBuffer());
  const { File } = await import("expo-file-system");
  return new File(uri).bytes();
}

/** Shrink to 2000px JPEG (Vercel caps request bodies at 4.5 MB), then post the raw bytes to the same endpoint the web app uses. */
export async function uploadPhotoTo<T>(path: string, p: Picked): Promise<T> {
  const k = Math.min(1, 2000 / Math.max(p.width || 2000, p.height || 2000));
  for (const q of [0.85, 0.7, 0.5]) {
    const m = await Manip.manipulateAsync(p.uri, k < 1 ? [{ resize: { width: Math.round((p.width || 2000) * k) } }] : [], { compress: q, format: Manip.SaveFormat.JPEG });
    const bytes = await readBytes(m.uri);
    if (!bytes.length) throw new Error("That photo could not be read. Choose it again.");
    if (bytes.length < 4_000_000) return api.upload<T>(path, bytes, "image/jpeg");
  }
  throw new Error("That photo is too large even after shrinking.");
}

export const uploadProductPhoto = (productId: string, p: Picked, opt: { slot?: string; colourId?: string } = {}): Promise<ImageInfo> =>
  uploadPhotoTo<ImageInfo>(`/products/${productId}/images${opt.slot ? `?slot=${opt.slot}` : opt.colourId ? `?colourId=${opt.colourId}` : ""}`, p);
