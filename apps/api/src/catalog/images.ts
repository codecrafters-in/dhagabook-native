import { createHmac, timingSafeEqual } from "node:crypto";
import { BadRequestException } from "@nestjs/common";
import sharp from "sharp";

export interface Processed { large: Buffer; thumb: Buffer; lqip: string; width: number; height: number }

/** Turn an uploaded JPEG/PNG/WebP into the three things the app serves: a large WebP, a thumbnail and a tiny blurred placeholder. */
export async function processImage(input: Buffer): Promise<Processed> {
  try {
    const base = sharp(input, { limitInputPixels: 60_000_000 }).rotate();
    const large = await base.clone().resize({ width: 1200, height: 1200, fit: "inside", withoutEnlargement: true }).webp({ quality: 80 }).toBuffer({ resolveWithObject: true });
    const thumb = await base.clone().resize({ width: 320, height: 320, fit: "inside", withoutEnlargement: true }).webp({ quality: 70 }).toBuffer();
    const tiny = await base.clone().resize({ width: 16, height: 16, fit: "inside" }).webp({ quality: 40 }).toBuffer();
    return { large: large.data, thumb, lqip: `data:image/webp;base64,${tiny.toString("base64")}`, width: large.info.width, height: large.info.height };
  } catch {
    throw new BadRequestException("That file is not a readable JPEG, PNG or WebP image");
  }
}

/** Image URLs are capability links: the id is unguessable and the signature stops anyone minting links for other ids. */
export const signImage = (secret: string, id: string) => createHmac("sha256", secret).update(`img:${id}`).digest("hex").slice(0, 32);
export function verifyImage(secret: string, id: string, sig: string | undefined): boolean {
  if (!sig) return false;
  const a = Buffer.from(signImage(secret, id)), b = Buffer.from(sig);
  return a.length === b.length && timingSafeEqual(a, b);
}
