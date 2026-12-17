import { useState } from "react";
import { router } from "expo-router";
import { api } from "../lib/client";
import { friendlyError } from "../lib/errors";
import { useLoad } from "../lib/hooks";
import { Async, Badge, Note, Row, Screen } from "../lib/ui";

/** Pick which team the app works on (More shows it when the account belongs to more than one). */
export default function Teams() {
  const load = useLoad(async () => ({ me: await api.me(), teams: await api.teams() }));
  const [error, setError] = useState("");
  async function pick(id: string, current: boolean) {
    if (current) return router.replace("/home");
    setError("");
    try { await api.switchTeam(id); router.replace("/home"); } catch (x) { setError(friendlyError(x)); }
  }
  return (
    <Screen title="Switch team" back="/menu">
      <Async load={load}>{({ me, teams }) => (
        <>{teams.map((x, i) => <Row key={x.id} first={i === 0} title={x.name} sub={x.role} right={x.id === me.teamId ? <Badge tone="good" label="Current" /> : undefined} onPress={() => void pick(x.id, x.id === me.teamId)} />)}</>
      )}</Async>
      {error ? <Note bad>{error}</Note> : null}
    </Screen>
  );
}
