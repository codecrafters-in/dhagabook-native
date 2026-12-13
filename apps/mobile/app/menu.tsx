import { router } from "expo-router";
import { api } from "../lib/client";
import { useLoad } from "../lib/hooks";
import { Async, Row, Screen } from "../lib/ui";

const ITEMS = [
  ["Purchases", "Vendor bills", "/purchase"], ["Money", "Payments, expenses", "/payments"], ["Staff", "Attendance", "/attendance"],
  ["Stock summary", "Value and low stock", "/stock"], ["Labels", "Barcode and QR printing", "/labels"], ["Settings", "Company and users", "/settings"],
] as const;

export default function Menu() {
  const me = useLoad(async () => ({ me: await api.me(), teams: await api.teams() }));
  return (
    <Screen tab="More" title="More">
      {ITEMS.map(([title, sub, href], i) => <Row key={title} first={i === 0} title={title} sub={sub} href={href} />)}
      <Async load={me}>{({ me: m, teams }) => (
        <>
          <Row title="My profile" sub={m.email} href="/profile" />
          {teams.length > 1 ? <Row title="Switch company" sub={teams.find((x) => x.id === m.teamId)?.name} href="/companies" /> : null}
          <Row title="Sign out" onPress={() => void api.logout().then(() => router.replace("/login"))} />
        </>
      )}</Async>
    </Screen>
  );
}
