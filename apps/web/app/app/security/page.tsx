"use client";
import { useRouter } from "next/navigation";
import { useEffect, useState } from "react";
import type { SessionInfo } from "@dhagabook/shared";
import { auth } from "../../lib/api";
import { Btn, Card, Chip, Ico, PageHead, Tbl } from "../../components/ds";
import { Skeleton } from "../../components/ui";
import { useSubmit } from "../../components/use-form";

export default function Security() {
  const r = useRouter();
  const [list, setList] = useState<SessionInfo[] | null>(null);
  useEffect(() => { void auth.sessions().then(setList); }, []);
  const all = useSubmit(async () => { await auth.logOutAll(); r.replace("/login"); });
  return (
    <>
      <PageHead title="Security" sub="Devices signed in to your account"><Btn kind="danger" busy={all.busy} onClick={() => void all.submit()}><Ico n="logout" size={18} />Sign out everywhere</Btn></PageHead>
      <Card title="Signed-in devices">
        {!list ? <Skeleton h={60} /> : (
          <Tbl head={[{ label: "Device" }, { label: "Signed in" }, { label: "" }]} min={420}>
            {list.map((x) => (
              <tr key={x.id}><td><strong>{x.device ?? "Unknown device"}</strong></td><td>{new Date(x.createdAt).toLocaleString()}</td><td>{x.current && <Chip>This device</Chip>}</td></tr>
            ))}
          </Tbl>
        )}
      </Card>
    </>
  );
}
