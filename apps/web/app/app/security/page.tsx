"use client";
import { useRouter } from "next/navigation";
import { useEffect, useState } from "react";
import type { SessionInfo } from "@dhagabook/shared";
import { auth } from "../../lib/api";
import { Button, Skeleton } from "../../components/ui";
import { useSubmit } from "../../components/use-form";

export default function Security() {
  const r = useRouter();
  const [list, setList] = useState<SessionInfo[] | null>(null);
  useEffect(() => { void auth.sessions().then(setList); }, []);
  const all = useSubmit(async () => { await auth.logOutAll(); r.replace("/login"); });
  return (
    <>
      <div className="page-h"><h1>Security</h1><Button variant="danger" busy={all.busy} onClick={() => void all.submit()}>Sign out everywhere</Button></div>
      <section className="card" aria-labelledby="s">
        <h2 id="s" style={{ fontSize: 17, marginBottom: 8 }}>Signed-in devices</h2>
        {!list ? <Skeleton h={60} /> : (
          <ul className="list">
            {list.map((x) => (
              <li key={x.id} className="row">
                <div><b>{x.device ?? "Unknown device"}</b><div className="muted" style={{ fontSize: 13 }}>Signed in {new Date(x.createdAt).toLocaleString()}</div></div>
                {x.current && <span className="badge">This device</span>}
              </li>
            ))}
          </ul>
        )}
      </section>
    </>
  );
}
