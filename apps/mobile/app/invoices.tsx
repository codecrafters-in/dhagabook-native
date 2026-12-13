import { useState } from "react";
import { Share } from "react-native";
import type { SalesDoc, SalesDocPage } from "@dhagabook/shared";
import { api } from "../lib/client";
import { useDebounced, useLoad } from "../lib/hooks";
import { docChip } from "../lib/forms";
import { rupees, shortDate, todayIso } from "../lib/format";
import { sendReminders } from "../lib/remind";
import { useSelection } from "../lib/selection";
import { friendlyError } from "../lib/errors";
import { ConfirmSheet, InfoSheet } from "../lib/sheets";
import { ActionBar, Async, Badge, Button, Chips, Empty, Field, Row, Screen, Txt, t } from "../lib/ui";

type Type = "invoice" | "quotation" | "order";
const FILTERS: Record<Type, { value: string; label: string }[]> = {
  invoice: [{ value: "all", label: "All" }, { value: "unpaid", label: "Unpaid" }, { value: "paid", label: "Paid" }, { value: "draft", label: "Draft" }],
  quotation: [{ value: "all", label: "All" }, { value: "open", label: "Open" }, { value: "won", label: "Won" }, { value: "expired", label: "Expired" }],
  order: [{ value: "all", label: "All" }, { value: "to_pack", label: "To pack" }, { value: "ready", label: "Ready" }, { value: "delivered", label: "Delivered" }],
};
const NEW = { invoice: { label: "New bill", href: "/quick-sale" }, quotation: { label: "New quote", href: "/quick-sale?kind=quotation" }, order: { label: "New order", href: "/quick-sale?kind=order" } } as const;
const NOUN = { invoice: "invoices", quotation: "quotes", order: "orders" } as const;

export default function Invoices() {
  const [type, setType] = useState<Type>("invoice");
  const [f, setF] = useState("all");
  const [q, setQ] = useState("");
  const dq = useDebounced(q);
  const list = useLoad(() => {
    if (type === "invoice") return f === "draft" ? api.get<SalesDocPage>("/sales/drafts", { q: dq, limit: 50 }) : api.get<SalesDocPage>("/sales/docs", { kind: "invoice", q: dq, pay: f === "all" ? undefined : f, limit: 50 });
    return api.get<SalesDocPage>("/sales/docs", { kind: type, q: dq, state: f === "all" ? undefined : f, limit: 50 });
  }, [type, f, dq]);
  const pick = useSelection();
  const [cancelling, setCancelling] = useState(false);
  const [info, setInfo] = useState("");
  const fab = NEW[type];
  const drafts = type === "invoice" && f === "draft";
  const switchType = (v: Type) => { setType(v); setF("all"); pick.clear(); };

  return (
    <Screen tab="Sell" title="Sales" fab={fab} refresh={list}
      select={{ count: pick.count, total: list.data?.items.length ?? 0, onClose: pick.clear, onAll: () => pick.all(list.data?.items.map((d) => d.id) ?? []) }}
      bottom={pick.active ? (
        <ActionBar>
          {type === "invoice" && !drafts ? <Button kind="ghost" label="Remind" onPress={() => void remind()} /> : null}
          {type === "invoice" && !drafts ? <Button kind="ghost" label="Share list" onPress={() => void shareList()} /> : null}
          <Button kind="danger" label={drafts ? "Delete" : "Cancel"} onPress={() => setCancelling(true)} />
        </ActionBar>
      ) : undefined}>
      <Field value={q} onChangeText={setQ} placeholder="Search customer or number" returnKeyType="search" />
      <Chips value={type} onChange={switchType} items={[{ value: "invoice", label: "Invoices" }, { value: "quotation", label: "Quotes" }, { value: "order", label: "Orders" }]} />
      <Chips value={f} onChange={(v) => { setF(v); pick.clear(); }} items={FILTERS[type]} />
      <Async load={list}>{(p) => p.items.length === 0 ? <Empty title={dq || f !== "all" ? `No ${NOUN[type]} found` : `No ${NOUN[type]} yet`} hint={dq || f !== "all" ? "Try another search or filter." : "Make your first one."} action={dq || f !== "all" ? undefined : fab} /> : (
        <>
          {!pick.active ? <Txt size={12} tone={t.muted}>Tip: press and hold a row to select several.</Txt> : null}
          {p.items.map((d, i) => {
            const chip = docChip(d, todayIso());
            return <Row key={d.id} first={i === 0} href={pick.active ? undefined : `/invoice/${d.id}`} onPress={pick.active ? () => pick.toggle(d.id) : undefined} onLongPress={() => pick.toggle(d.id)} selecting={pick.active} selected={pick.has(d.id)}
              title={d.partyName} sub={`${d.number || "Draft"} · ${shortDate(d.date)}`} right={<><Txt size={14} weight="700">{rupees(d.total)}</Txt><Badge label={chip.label} tone={chip.tone} /></>} />;
          })}
        </>
      )}</Async>
      <ConfirmSheet visible={cancelling} onClose={() => setCancelling(false)}
        title={drafts ? `Delete ${pick.count} draft${pick.count > 1 ? "s" : ""}?` : `Cancel ${pick.count} ${pick.count > 1 ? NOUN[type] : NOUN[type].replace(/s$/, "")}?`}
        message={drafts ? "Drafts are removed for good." : type === "invoice" ? "Stock goes back and the amounts leave your books. A bill with a payment against it must have the payment cancelled first." : "They stay in the list as Cancelled."}
        confirmLabel={drafts ? "Delete" : "Cancel them"} reason={drafts || type !== "invoice" ? undefined : { label: "Why are you cancelling?", required: true }}
        onConfirm={cancelAll} />
      <InfoSheet visible={!!info} title="Reminder" message={info} onClose={() => setInfo("")} />
    </Screen>
  );

  async function cancelAll(reason: string) {
    const ids = [...pick.sel];
    const fails: string[] = [];
    for (const id of ids) {
      try {
        if (drafts) await api.del(`/sales/drafts/${id}`); else await api.post(`/sales/docs/${id}/cancel`, { reason: reason || "Cancelled" });
      } catch (x) { fails.push(`${list.data?.items.find((d) => d.id === id)?.number || "Draft"}: ${friendlyError(x)}`); }
    }
    pick.clear(); list.reload();
    if (fails.length) throw new Error(`${ids.length - fails.length} of ${ids.length} done. ${fails.join(" ")}`);
  }
  async function pending() {
    const docs = (list.data?.items ?? []).filter((d) => pick.has(d.id) && d.status !== "cancelled" && d.outstanding > 0);
    return Promise.all(docs.map(async (d) => ({ name: d.partyName, amount: d.outstanding, ref: d.number, phone: docs.length === 1 ? (await api.get<SalesDoc>(`/sales/docs/${d.id}`).catch(() => null))?.partyPhone : undefined })));
  }
  async function remind() { const m = await sendReminders(await pending()); if (m) setInfo(m); else pick.clear(); }
  async function shareList() {
    const docs = (list.data?.items ?? []).filter((d) => pick.has(d.id));
    await Share.share({ message: docs.map((d) => `${d.number || "Draft"} ${d.partyName} ${rupees(d.total)}`).join("\n") });
  }
}
