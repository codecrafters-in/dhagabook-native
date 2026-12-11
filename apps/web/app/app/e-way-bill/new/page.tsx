"use client";
import { useRouter } from "next/navigation";
import { useEffect, useState } from "react";
import { SkelBlock } from "../../../components/ds";
import { gst } from "../../../lib/ext-api";
import { Err, errMsg } from "../../_ext/ui";
import { useSession } from "../../session";

/** Entry from an invoice's menu: /app/e-way-bill/new?doc=<invoice id> makes (or finds) the invoice's e-way bill and opens its form. */
export default function NewEway() {
  const s = useSession(), router = useRouter(), [err, setErr] = useState<string>();
  useEffect(() => {
    const doc = new URLSearchParams(window.location.search).get("doc");
    if (!doc) { router.replace("/app/e-way-bill"); return; }
    gst.createEway(s.team.id, doc).then((r) => router.replace(`/app/e-way-bill/${r.id}`), (e) => setErr(errMsg(e)));
  }, [s.team.id, router]);
  return err ? <Err>{err}</Err> : <SkelBlock />;
}
