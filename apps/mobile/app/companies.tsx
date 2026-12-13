import { useState } from "react";
import { router } from "expo-router";
import { api } from "../lib/client";
import { useLoad } from "../lib/hooks";
import { Async, Badge, Note, Row, Screen } from "../lib/ui";

/** Pick which company the app works on (shown in More only when there is more than one). */
export default function Companies() {
  const load = useLoad(async () => ({ me: await api.me(), teams: await api.teams() }));
  const [error, setError] = useState("");
  async function pick(id: string) {
    setError("");
    try { await api.switchTeam(id); router.replace("/home"); } catch (x) { setError((x as Error).message); }
  }
  return (
    <Screen title="Switch company" back="/menu">
      <Async load={load}>{({ me, teams }) => (
        <>{teams.map((x, i) => <Row key={x.id} first={i === 0} title={x.name} sub={x.role} right={x.id === me.teamId ? <Badge tone="good" label="Current" /> : undefined} onPress={() => void pick(x.id)} />)}</>
      )}</Async>
      {error ? <Note bad>{error}</Note> : null}
    </Screen>
  );
}
