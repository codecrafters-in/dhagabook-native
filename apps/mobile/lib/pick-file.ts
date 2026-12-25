import * as Manip from "expo-image-manipulator";
import { pickPhotos, type PhotoSource } from "./product-photos";

export interface PickedFile { name: string; mime: string; base64: string }
/** One photo, made smaller, ready to send as text. Null when nothing was chosen. */
export async function pickPhoto(from: PhotoSource = "gallery", max = 1600): Promise<PickedFile | null> {
  const a = (await pickPhotos(from))?.[0];
  if (!a) return null;
  const small = await Manip.manipulateAsync(a.uri, Math.max(a.width, a.height) > max ? [{ resize: a.width >= a.height ? { width: max } : { height: max } }] : [], { compress: 0.75, format: Manip.SaveFormat.JPEG, base64: true });
  if (!small.base64) throw new Error("Could not read the photo.");
  return { name: `photo-${Date.now().toString(36)}.jpg`, mime: "image/jpeg", base64: small.base64 };
}
