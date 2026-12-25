import { Platform } from "react-native";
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

interface AnyFile { name: string; mime: string; size: number; text: () => Promise<string>; base64: () => Promise<string> }
/** Any file of these types from the phone (or the computer, on the web). Null when nothing was chosen. */
export async function pickAnyFile(mimeTypes: string[], ext: string): Promise<AnyFile | null> {
  if (Platform.OS === "web") {
    const f = await new Promise<File | null>((ok) => { const i = document.createElement("input"); i.type = "file"; i.accept = [...mimeTypes, ext].join(","); i.onchange = () => ok(i.files?.[0] ?? null); i.oncancel = () => ok(null); i.click(); });
    return f && { name: f.name, mime: f.type, size: f.size, text: () => f.text(), base64: () => new Promise((ok, no) => { const r = new FileReader(); r.onload = () => ok(String(r.result).split(",")[1] ?? ""); r.onerror = () => no(new Error("Could not read the file.")); r.readAsDataURL(f); }) };
  }
  // require, not import(): see save-file.ts.
  // eslint-disable-next-line @typescript-eslint/no-require-imports
  const { File: PhoneFile } = require("expo-file-system") as typeof import("expo-file-system");
  const got = await PhoneFile.pickFileAsync({ mimeTypes });
  if (got.canceled) return null;
  const f = got.result;
  return { name: f.name, mime: f.type || (mimeTypes[0] ?? ""), size: f.size, text: () => f.text(), base64: () => f.base64() };
}
