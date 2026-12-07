import type { Company } from "@dhagabook/shared";
import { api } from "../lib/client";
import { useLoad } from "../lib/hooks";
import { Async, Note, Row, Screen } from "../lib/ui";

const WEB = "Change on the web app";

export default function Settings() {
  const load = useLoad(async () => {
    const [company, users] = await Promise.all([api.get<Company>("/company"), api.get<unknown[]>("/users")]);
    return { company, users: users.length };
  });
  return (
    <Screen title="Settings" back="/menu">
      <Async load={load}>{({ company, users }) => (
        <>
          <Row first title="Company details" sub={[company.legalName, company.gstin, company.city].filter(Boolean).join(" · ") || WEB} />
          <Row title="Logo and print look" sub={WEB} />
          <Row title="Categories and options" sub={WEB} />
          <Row title="Taxes and GST rates" sub={WEB} />
          <Row title="Payment terms" sub={WEB} />
          <Row title="Users and roles" sub={`${users} users`} />
          <Row title="WhatsApp number" sub="Not connected" />
          <Row title="Printers" sub="Not available on mobile yet" />
          <Row title="Language" sub="English" />
          <Row title="Plan and billing" sub={WEB} />
          <Note>This screen shows your settings. Editing is done on the web app.</Note>
        </>
      )}</Async>
    </Screen>
  );
}
