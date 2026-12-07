"use client";
import { useState } from "react";
import { imgSrc } from "../lib/api";

/** Lazy photo with a blurred placeholder behind it; fixed box so the page never jumps (no layout shift). */
export function Photo({ src, lqip, alt, ratio = "1 / 1" }: { src: string | null; lqip: string | null; alt: string; ratio?: string }) {
  const [done, setDone] = useState(false);
  return (
    <div className="photo" style={{ aspectRatio: ratio, backgroundImage: lqip ? `url(${lqip})` : undefined }}>
      {src ? <img src={imgSrc(src)} alt={alt} loading="lazy" decoding="async" onLoad={() => setDone(true)} style={{ opacity: done ? 1 : 0 }} /> : <span className="muted" aria-hidden="true">No photo</span>}
    </div>
  );
}
