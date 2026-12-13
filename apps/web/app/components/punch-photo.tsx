"use client";
import { useEffect, useState } from "react";
import { imageUrl } from "../lib/api";

/** A punch selfie, fetched with the login token and shown from a local object URL. Nothing is inlined in the JSON. */
export function PunchImg({ tid, id, alt }: { tid: string; id: string; alt: string }) {
  const [src, setSrc] = useState<string>();
  useEffect(() => {
    let url: string | undefined, live = true;
    imageUrl(`/teams/${tid}/attendance/punch/${id}/photo`).then((u) => { url = u; if (live) setSrc(u); else URL.revokeObjectURL(u); }).catch(() => undefined);
    return () => { live = false; if (url) URL.revokeObjectURL(url); };
  }, [tid, id]);
  return src ? <img src={src} alt={alt} /> : <div className="nophoto">Loading photo</div>;
}
