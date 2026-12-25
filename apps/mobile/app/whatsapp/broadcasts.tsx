import type { WhatsappBroadcast } from "@dhagabook/shared";
import { api } from "../../lib/client";
import { shortDate } from "../../lib/format";
import { useLoad } from "../../lib/hooks";
import { Share } from "../../lib/report-ui";
import { openWeb } from "../../lib/web-page";
import { Async, Badge, Button, Card, Empty, Note, Screen, Txt, t } from "../../lib/ui";

const LABEL = { draft: "Draft", scheduled: "Scheduled", sending: "Sending", done: "Sent", cancelled: "Cancelled" } as const;
const TONE = { draft: "muted", scheduled: "warn", sending: "warn", done: "good", cancelled: "muted" } as const;

/** Every broadcast and how far it got. A new one is made on the web app, where the list of customers fits. */
export default function Broadcasts() {
  const load = useLoad(() => api.get<WhatsappBroadcast[]>("/whatsapp/broadcasts"));
  return (
    <Screen title="Broadcasts" back="/menu" refresh={load}>
      <Async load={load}>{(rows) => (
        <>
          {rows.length === 0 ? <Empty title="No broadcast yet" hint="Make one to tell your customers about new designs or an offer." /> : rows.map((b) => {
            const c = b.counts, got = c.delivered + c.read;
            return (
              <Card key={b.id} title={b.name} sub={`${b.templateName} · ${b.total} customers · ${shortDate(b.createdAt)}`}>
                <Badge label={LABEL[b.status]} tone={TONE[b.status]} />
                <Share part={b.total ? Math.round(((c.sent + got) / b.total) * 100) : 0} />
                <Txt size={13} tone={t.muted}>{[`${c.sent + got} sent`, `${got} delivered`, `${c.read} read`, c.failed ? `${c.failed} failed` : "", c.queued ? `${c.queued} waiting` : ""].filter(Boolean).join(" · ")}</Txt>
              </Card>
            );
          })}
          <Button label="New broadcast on the web app" onPress={() => openWeb("whatsapp/broadcast/new")} />
          <Note>Opens in your browser: choosing customers and the message needs the bigger page.</Note>
        </>
      )}</Async>
    </Screen>
  );
}
