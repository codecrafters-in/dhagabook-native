import type { WhatsappTemplate } from "@dhagabook/shared";
import { api } from "../../lib/client";
import { useLoad } from "../../lib/hooks";
import { openWeb } from "../../lib/web-page";
import { Async, Badge, Button, Card, Empty, Screen, Txt, t } from "../../lib/ui";

const LABEL = { draft: "Draft", pending: "With WhatsApp", approved: "Approved", rejected: "Rejected", paused: "Paused", disabled: "Disabled" } as const;

/** The approved messages, to read. They are written on the web app. */
export default function Templates() {
  const load = useLoad(() => api.get<WhatsappTemplate[]>("/whatsapp/templates"));
  return (
    <Screen title="Templates" back="/menu" refresh={load}>
      <Async load={load}>{(rows) => (
        <>
          {rows.length === 0 ? <Empty title="No template yet" hint="A template is needed to write first to a customer." /> : rows.map((x) => (
            <Card key={x.id} title={x.name}>
              <Badge label={LABEL[x.status]} tone={x.status === "approved" ? "good" : x.status === "rejected" || x.status === "disabled" ? "bad" : "warn"} />
              <Txt size={14}>{[x.headerText, x.body, x.footer].filter(Boolean).join("\n")}</Txt>
              {x.rejectReason ? <Txt size={13} tone={t.alert}>{x.rejectReason}</Txt> : null}
            </Card>
          ))}
          <Button kind="ghost" label="Write or change on the web app" onPress={() => openWeb("whatsapp/templates")} />
        </>
      )}</Async>
    </Screen>
  );
}
