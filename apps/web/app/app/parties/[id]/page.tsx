"use client";
import Link from "next/link";
import { useParams, useRouter, useSearchParams } from "next/navigation";
import { useCallback, useEffect, useState } from "react";
import { GST_STATES, whatsappLink, type ItemBought, type JobWorkRow, type OpenBill, type LedgerRow, type PartyDetail, type PaymentItem, type SalesDocItem } from "@dhagabook/shared";
import { crm, production } from "../../../lib/ext-api";
import { ApiError, catalog, parties, payments, sales, settings } from "../../../lib/api";
import { Area, Btn, Card, Chip, Empty, Ico, Kpi, PageHead, Seg, TabsBar, Tbl, ListSkel, SkelBlock } from "../../../components/ds";
import { useSession } from "../../session";
import { Attachments } from "../../../components/attachments";
import { longDate, rupee } from "../_c/fmt";
import { todayIso } from "../../../lib/dates";
import { OpeningBills } from "../../../components/opening-bills";
import { PartyPlaces } from "../../../components/party-places";
import { MergeParty } from "../../../components/merge-party";
import { DeleteParty } from "../../../components/delete-party";
import { Modal } from "../../_ext/ui";

const TABS = [{ id: "ledger", label: "Ledger" }, { id: "invoices", label: "Invoices" }, { id: "payments", label: "Payments" }, { id: "orders", label: "Orders and quotes" }, { id: "items", label: "Items bought" }, { id: "followups", label: "Follow-ups" }, { id: "notes", label: "Notes" }, { id: "shipments", label: "Shipments" }, { id: "places", label: "Addresses and contacts" }];
const TABS_OTHER = TABS.filter((t) => t.id === "ledger" || t.id === "payments" || t.id === "followups" || t.id === "notes" || t.id === "shipments" || t.id === "places");
const KIND = { customer: "Customer", vendor: "Vendor", agent: "Agent", transporter: "Transporter" } as const;
const DOC_PATH: Record<string, string> = { invoice: "invoices", credit_note: "credit-notes", bill: "vendor-bills", debit_note: "debit-notes", receipt: "payments", payment: "payments" };
const RowLink = ({ r, children }: { r: LedgerRow; children: React.ReactNode }) => (r.id && DOC_PATH[r.kind] ? <Link href={`/app/${DOC_PATH[r.kind]}/${r.id}`}>{children}</Link> : <>{children}</>);
const entry = (r: LedgerRow) => (r.kind === "opening" ? (r.ref === "Opening" ? "Opening balance" : `Opening balance ${r.ref}`) : r.kind === "receipt" ? `Receipt ${r.ref}` : r.kind === "payment" ? `Payment ${r.ref}` : r.kind === "credit_note" ? `Credit note ${r.ref}` : r.ref);

export default function PartyPage() {
  const { id } = useParams<{ id: string }>();
  const s = useSession(), r = useRouter();
  const [p, setP] = useState<PartyDetail | null>(null), [error, setError] = useState<string>(), [askDel, setAskDel] = useState(false);
  const [tab, setTab] = useState("ledger"), [book, setBook] = useState<"gst" | "ch">("gst");
  const [led, setLed] = useState<{ rows: LedgerRow[]; closing: number } | null>(null), [pays, setPays] = useState<PaymentItem[] | null>(null), [items, setItems] = useState<ItemBought[] | null>(null);
  const [invs, setInvs] = useState<SalesDocItem[] | null>(null);
  const [notes, setNotes] = useState(""), [msg, setMsg] = useState<string>(), [open, setOpen] = useState<OpenBill[]>([]);
  const load = useCallback(() => parties.get(s.team.id, id).then((x) => { setP(x); setNotes(x.notes); }, (e) => setError(e instanceof ApiError ? e.message : "Could not load.")), [s.team.id, id]);
  useEffect(() => { void load(); }, [load]);
  const [upi, setUpi] = useState<{ id: string; name: string } | null>(null), [preview, setPreview] = useState<string | null>(null);
  useEffect(() => { void settings.printProfile(s.team.id).then((x) => setUpi(x.company.upiId ? { id: x.company.upiId, name: x.company.tradeName || x.company.legalName || "" } : null), () => undefined); }, [s.team.id]);
  const asVendor = useSearchParams().get("as") === "vendor";
  const [askMerge, setAskMerge] = useState(false);
  const [ords, setOrds] = useState<{ id: string; kind: string; number: string; date: string; total: number; status: string }[] | null>(null);
  useEffect(() => { if (tab !== "orders") return; void Promise.all([sales.list(s.team.id, { kind: "order", partyId: id }), sales.list(s.team.id, { kind: "quotation", partyId: id })]).then(([a, b]) => setOrds([...a.items, ...b.items].sort((x, y) => y.date.localeCompare(x.date))), () => setOrds([])); }, [tab, s.team.id, id]);
  const [ships, setShips] = useState<{ id: string; number: string; date: string; partyName: string; lrNo: string; total: number }[] | null>(null);
  useEffect(() => { if (tab === "shipments") void sales.list(s.team.id, { kind: "invoice", transporterId: id }).then((r) => setShips(r.items as never), () => setShips([])); }, [tab, s.team.id, id]);
  const [plEmpty, setPlEmpty] = useState(false);
  const [fus, setFus] = useState<{ id: string; dueAt: string; about: string; kind: string; done: boolean }[] | null>(null);
  const pName = p?.name;
  const [jobs, setJobs] = useState<JobWorkRow[] | null>(null);
  const canJobs = s.can("production", "view");
  useEffect(() => { if (tab === "jobwork") void production.jobWorks(s.team.id).then((l) => setJobs(l.filter((x) => x.partyId === id && x.status !== "cancelled")), () => setJobs([])); }, [tab, s.team.id, id]);
  useEffect(() => { if (tab === "followups" && pName) void crm.followups(s.team.id).then((l) => setFus(l.filter((x) => x.partyName.trim().toLowerCase() === pName.trim().toLowerCase()).reverse()), () => setFus([])); }, [tab, pName, s.team.id]);
  const plId = p?.pricelistId;
  useEffect(() => { if (!plId) { setPlEmpty(false); return; } void catalog.pricelists(s.team.id).then((l) => setPlEmpty((l.find((x) => x.id === plId)?.itemCount ?? 1) === 0), () => setPlEmpty(false)); }, [plId, s.team.id]);
  const canPay = s.can("payments", "view");
  useEffect(() => { if (s.can("payments", "view")) void payments.openBills(s.team.id, id, "gst", p?.kinds.includes("customer") || !p?.kinds.includes("vendor") ? "receipt" : "payment").then(setOpen, () => setOpen([])); }, [s.team.id, id, p?.kinds, s]);
  const loadLedger = useCallback(() => { if (canPay) payments.ledger(s.team.id, id, book).then(setLed, () => setLed({ rows: [], closing: 0 })); }, [s.team.id, id, book, canPay]);
  useEffect(() => { loadLedger(); }, [loadLedger]);
  // Sales invoices of this party with paid, balance and due date (the ledger only shows the entries).
  useEffect(() => {
    if (tab !== "invoices") return;
    let cursor: string | null = null, all: SalesDocItem[] = [], pages = 0;
    const go = async (): Promise<void> => {
      const page = await sales.list(s.team.id, { kind: "invoice", partyId: id, cursor: cursor ?? undefined });
      all = all.concat(page.items); cursor = page.nextCursor; pages += 1;
      if (cursor && pages < 20) return go();
    };
    void go().then(() => setInvs(all), () => setInvs([]));
  }, [tab, s.team.id, id]);
  useEffect(() => { if (tab === "payments" && canPay) payments.list(s.team.id, { partyId: id }).then((x) => setPays(x.items), () => setPays([])); if (tab === "items") parties.itemsBought(s.team.id, id).then(setItems, () => setItems([])); }, [tab, s.team.id, id, canPay]);
  if (!p) return <Card><p className="err" role="alert">{error}</p>{!error && <SkelBlock lines={5} />}</Card>;
  const isVend = p.kinds.includes("vendor"), vendor = isVend && (!p.kinds.includes("customer") || asVendor), dual = isVend && p.kinds.includes("customer") && !asVendor;
  const owes = vendor ? p.owe : p.owes;
  // A party that is both customer and vendor has one net position: what they owe us less what we owe them.
  const net = Math.round((p.owes - p.owe) * 100) / 100;
  const kind = KIND[p.kinds[0]!];
  const place = [p.city, stateNameOf(p.stateCode)].filter(Boolean).join(", ");
  const edit = s.can("parties", "edit");
  // The ledger closing is the real position: below zero the customer has paid us more than he owes (an advance or credit note).
  const closing = led?.closing ?? null;
  const advance = closing === null ? (vendor ? p.advOut : p.advIn) ?? 0 : vendor ? Math.max(0, closing) : Math.max(0, -(closing));
  const isCust = p.kinds.includes("customer");
  const used = isCust ? Math.max(0, closing !== null && book === "gst" ? closing : p.owes) : 0;
  const left = p.creditLimit > 0 ? p.creditLimit - used : null;
  const statement = dual ? `${p.name}: ${net >= 0 ? "balance" : "you owe"} ${rupee(Math.abs(net))} net as on ${longDate(todayIso())}.` : `${p.name}: balance ${rupee(owes)} as on ${longDate(todayIso())}.`;
  const list = open.slice(0, 15).map((b) => `${b.ref} (${longDate(b.date)}${b.due ? `, due ${longDate(b.due)}` : ""}): ${rupee(b.outstanding)}`);
  const pay = upi && !vendor && owes > 0 ? `\nPay by UPI to ${upi.id}: upi://pay?pa=${encodeURIComponent(upi.id)}&pn=${encodeURIComponent(upi.name)}&am=${owes.toFixed(2)}&cu=INR` : "";
  const full = (list.length ? `${statement}\nOpen bills:\n${list.join("\n")}${open.length > list.length ? `\n...and ${open.length - list.length} more` : ""}` : statement) + pay;
  const wa = whatsappLink(p.phone, preview ?? full);
  return (
    <>
      <PageHead title={p.archived ? `${p.name} (Archived)` : p.name} sub={`${p.kinds.map((k) => KIND[k]).join(" and ")}${isCust ? " · " : ""}${isCust ? (p.gstin ? "Business, with GSTIN" : "Retail") : ""}${place ? ` · ${place}` : ""}`} crumbs={[{ href: vendor ? "/app/vendors" : kind === "Agent" && !isCust ? "/app/agents" : kind === "Transporter" && !isCust ? "/app/transporters" : "/app/customers", label: vendor ? "Vendors" : kind === "Agent" ? "Agents" : kind === "Transporter" ? "Transporters" : "Customers" }, { label: p.name }]} primary={s.can("sales", "create") && !vendor && isCust && !p.archived ? { label: "New invoice", href: `/app/invoices/new?partyId=${id}`, inline: true } : s.can("sales", "create") && isVend ? { label: "New vendor bill", href: `/app/vendor-bills/new?partyId=${id}`, inline: true } : undefined}
        more={[
          { label: "Send statement", icon: "chat", onClick: () => setPreview(full), keep: true },
          { label: "Receive payment", icon: "wallet", href: `/app/payments/new?partyId=${id}`, keep: true, hidden: !(s.can("payments", "create") && isCust && !p.archived) },
          { label: "Make payment", icon: "wallet", href: `/app/payments/new?kind=payment&partyId=${id}`, keep: true, hidden: !(s.can("payments", "create") && isVend) },
          { label: "New vendor bill", icon: "plus", href: `/app/vendor-bills/new?partyId=${id}`, keep: true, hidden: !(s.can("sales", "create") && isVend && !vendor && isCust && !p.archived) },
          { label: "Messages sent", icon: "chat", href: `/app/whatsapp/messages?tab=customer&q=${encodeURIComponent(p.name)}`, hidden: !s.can("settings", "view") },
        ]} />
      {preview !== null && <Modal title="Statement message" onClose={() => setPreview(null)} footer={<><Btn kind="secondary" onClick={() => setPreview(null)}>Cancel</Btn><a className="btn" href={wa} target="_blank" rel="noreferrer" onClick={() => setPreview(null)}>Open WhatsApp</a></>}>
        <Area label={`To ${p.name}${p.phone ? ` (${p.phone})` : ""}. You can change the words before sending.`} rows={9} value={preview} onChange={(e) => setPreview(e.target.value)} />
        {!p.phone && <p className="err" role="status">This party has no phone number. WhatsApp will ask you to choose a contact.</p>}
      </Modal>}
      {error && <p className="err" role="alert">{error}</p>}
      {!(p.kinds.length === 1 && p.kinds[0] === "transporter" && !owes && !advance) && <div className="kpis">
        {dual ? <>
          <Kpi tone="blue" label="They owe you" value={rupee(p.owes)} note="Open invoices" testId="owes" />
          <Kpi tone="orange" label="You owe them" value={rupee(p.owe)} note="Open vendor bills" testId="owe" />
          <Kpi tone={net >= 0 ? "green" : "red"} label="Net position" value={net === 0 ? "Settled" : rupee(Math.abs(net))} note={net === 0 ? "Nothing either way" : net > 0 ? "They owe you" : "You owe them"} testId="net" />
        </> : <Kpi tone="blue" label={vendor ? "You owe" : isCust ? "Owes you" : "Balance"} value={rupee(owes)} note={p.openings.length ? "Includes opening balance" : "Open bills"} testId="owes" />}
        {advance > 0 && <Kpi tone="green" label={vendor ? "Paid in advance" : "Advance with you"} value={rupee(advance)} note={vendor ? "You paid more than you owed" : "Credit to adjust against the next bill"} testId="advance" />}
        {isCust && (left !== null && left < 0
          ? <Kpi tone="red" label="Over credit limit" value={rupee(-left)} note={`Limit is ${rupee(p.creditLimit)}`} />
          : <Kpi tone="green" label="Credit left" value={left === null ? "No limit" : rupee(left)} note={p.creditLimit ? `Limit is ${rupee(p.creditLimit)}` : "No credit limit set"} />)}
        <Kpi tone="purple" label="Last payment" value={p.lastPayment ? rupee(p.lastPayment.amount) : "–"} note={p.lastPayment ? `${vendor ? "Paid" : "Received"} on ${longDate(p.lastPayment.date)}` : "No payments yet"} />
      </div>}
      <div className="pr-split2">
        <Card title="Details" action={edit && <Link className="btn text sm" href={`/app/parties/${id}/edit`}><Ico n="edit" size={16} />Edit</Link>}>
          <dl className="pr-dl">
            {[["Contact person", p.contactPerson], ["Phone", p.phone], ["Email", p.email], ["GSTIN", p.gstin], ["PAN", p.pan], ["Address", [p.address, p.city, p.pincode].filter(Boolean).join(", ")], ["Payment terms", p.creditDays ? `Net ${p.creditDays} days` : "Immediate"], ["Price list", p.pricelistName && plEmpty ? `${p.pricelistName} (no prices set yet, so the normal selling price is used)` : p.pricelistName],
              ["Agent", p.agentName ? p.agentName : "Direct"], ["Bank", [p.bankAccountName, p.bankAccountNo, p.bankIfsc].filter(Boolean).join(" · ")], ...p.extra.map((x) => [x.label, x.value])].filter(([, v]) => v).map(([k, v]) => <div key={k}><dt>{k}</dt><dd>{v}</dd></div>)}
          </dl>
          {(edit || s.can("parties", "delete")) && <div className="flex">{edit && <Btn kind="secondary" className="sm" onClick={async () => { if (!p.archived && (p.owes > 0 || p.owe > 0) && !window.confirm(`${p.name} still has a balance (${p.owes > 0 ? `owes you ${rupee(p.owes)}` : ""}${p.owes > 0 && p.owe > 0 ? ", " : ""}${p.owe > 0 ? `you owe ${rupee(p.owe)}` : ""}). Archived parties are hidden from lists but the money still counts, and you can find them under Archived. Archive anyway?`)) return; setError(undefined); try { setP(await parties.update(s.team.id, id, { archived: !p.archived })); } catch (e) { setError(e instanceof ApiError ? e.message : "Could not archive."); } }}>{p.archived ? "Unarchive" : "Archive"}</Btn>}{s.can("parties", "delete") && !p.archived && <Btn kind="secondary" className="sm" onClick={() => setAskMerge(true)}>Merge into...</Btn>}{s.can("parties", "delete") && <Btn kind="danger" className="sm" onClick={() => setAskDel(true)}>Delete</Btn>}</div>}
        </Card>
        <Card>
          <TabsBar items={[...(isCust || isVend ? TABS : TABS_OTHER).filter((t) => (t.id !== "orders" || !vendor) && (t.id !== "shipments" || p.kinds.includes("transporter"))), ...(canJobs ? [{ id: "jobwork", label: "Job work" }] : [])]} value={tab} onChange={setTab} />
          {tab === "ledger" && (!canPay ? <Empty>You do not have access to the ledger.</Empty> : (
            <>
              {s.team.ch && <Seg label="Book" items={[{ id: "gst", label: "GST" }, { id: "ch", label: "CH" }]} value={book} onChange={setBook} />}
              {!led ? <ListSkel cols={5} rows={6} compact /> : led.rows.length === 0 ? <Empty>No entries yet.</Empty> : (
                <Tbl cards min={520} head={[{ label: "Date" }, { label: "Entry" }, { label: vendor ? "Bills" : "Billed", right: true }, { label: vendor ? "Paid" : "Received", right: true }, { label: vendor ? "You owe" : "Balance", right: true }]}>
                  {led.rows.map((x, i) => <tr key={i}><td className="b">{longDate(x.date)}</td><td><RowLink r={x}>{entry(x)}</RowLink></td><td className="r">{(vendor ? x.credit : x.debit) ? rupee(vendor ? x.credit : x.debit) : ""}</td><td className="r">{(vendor ? x.debit : x.credit) ? rupee(vendor ? x.debit : x.credit) : ""}</td><td className="r" data-testid={i === led.rows.length - 1 ? "closing" : undefined}>{rupee(vendor ? -x.balance : x.balance)}</td></tr>)}
                </Tbl>
              )}
              {s.can("payments", "create") && advance > 0 && !vendor && <div><Btn kind="secondary" className="sm" onClick={async () => { try { const a = await payments.applyAdvance(s.team.id, id, book); setMsg(a.applied ? `${rupee(a.applied)} of advance applied.` : "No open bill to apply the advance to."); loadLedger(); void load(); } catch (e) { setError(e instanceof ApiError ? e.message : "Failed"); } }}>Apply {rupee(advance)} advance</Btn></div>}
              {msg && <p className="ok" role="status">{msg}</p>}
            </>
          ))}
          {tab === "invoices" && (!invs ? <ListSkel cols={5} rows={5} compact /> : invs.length === 0 ? <Empty>No invoices yet.</Empty> : <Tbl cards min={560} head={[{ label: "Date" }, { label: "Number" }, { label: "Due" }, { label: "Amount", right: true }, { label: "Balance", right: true }, { label: "Status" }]}>{invs.map((x) => { const st = invStatus(x); return <tr key={x.id}><td>{longDate(x.date)}</td><td><Link className="num" href={`/app/invoices/${x.id}`}>{x.number}</Link></td><td>{x.dueDate ? longDate(x.dueDate) : ""}</td><td className="r">{rupee(x.total)}</td><td className="r">{rupee(Math.max(0, x.outstanding))}</td><td><Chip tone={st.tone}>{st.label}</Chip></td></tr>; })}</Tbl>)}
          {tab === "payments" && (!pays ? <ListSkel cols={5} rows={5} compact /> : pays.length === 0 ? <Empty>No payments yet.</Empty> : <Tbl cards min={560} head={[{ label: "Date" }, { label: "Number" }, { label: "Mode" }, { label: "Against" }, { label: "Amount", right: true }, { label: "Status" }]}>{pays.map((x) => <tr key={x.id}><td>{longDate(x.date)}</td><td><Link className="num" href={`/app/payments/${x.id}`}>{x.number}</Link></td><td>{x.mode}</td><td>{x.againstDocs && x.againstDocs.length ? x.againstDocs.map((d, i) => <span key={d.id}>{i > 0 ? ", " : ""}<Link href={`/app/invoices/${d.id}`}>{d.ref}</Link></span>) : (x.against || "On account")}</td><td className="r">{rupee(x.amount)}</td><td>{x.status === "confirmed" ? "Done" : x.chequeStatus ?? x.status}</td></tr>)}</Tbl>)}
          {tab === "orders" && (!ords ? <ListSkel cols={5} rows={5} compact /> : ords.length === 0 ? <Empty>No orders or quotations yet.</Empty> : <Tbl cards min={420} head={[{ label: "Date" }, { label: "Document" }, { label: "Status" }, { label: "Amount", right: true }]}>{ords.map((x) => <tr key={x.id}><td>{longDate(x.date)}</td><td><Link className="num" href={`/app/${x.kind === "order" ? "sales-orders" : "quotations"}/${x.id}`}>{x.kind === "order" ? "Order" : "Quote"} {x.number}</Link></td><td>{x.status === "converted" ? "Order made" : x.status === "invoiced" ? "Invoiced" : x.status === "confirmed" ? "Open" : x.status}</td><td className="r">{rupee(x.total)}</td></tr>)}</Tbl>)}
          {tab === "shipments" && (!ships ? <ListSkel cols={5} rows={5} compact /> : ships.length === 0 ? <Empty>No goods sent with this transporter yet.</Empty> : <Tbl cards min={420} head={[{ label: "Date" }, { label: "Invoice" }, { label: "Customer" }, { label: "LR no" }]}>{ships.map((x) => <tr key={x.id}><td>{longDate(x.date)}</td><td><Link className="num" href={`/app/invoices/${x.id}`}>{x.number}</Link></td><td>{x.partyName}</td><td>{x.lrNo}</td></tr>)}</Tbl>)}
          {tab === "places" && <PartyPlaces partyId={id} canEdit={edit} />}
          {tab === "items" && (!items ? <ListSkel cols={5} rows={5} compact /> : items.length === 0 ? <Empty>Nothing bought yet.</Empty> : <Tbl cards min={480} head={[{ label: "Design and colour" }, { label: "Qty", right: true }, { label: "Amount", right: true }, { label: "Last" }]}>{items.map((x) => <tr key={x.label}><td>{x.label}</td><td className="r">{x.qty}</td><td className="r">{rupee(x.amount)}</td><td>{longDate(x.last)}</td></tr>)}</Tbl>)}
          {tab === "followups" && (!fus ? <ListSkel cols={5} rows={5} compact /> : fus.length === 0 ? <Empty>No follow-ups for this party yet. <Link href="/app/followups">Open Follow-ups</Link> to add one.</Empty> : <Tbl cards min={420} head={[{ label: "When" }, { label: "What" }, { label: "Status" }]}>{fus.map((x) => <tr key={x.id}><td>{longDate(x.dueAt.slice(0, 10))}</td><td>{x.kind === "call" ? "Call: " : ""}{x.about}</td><td>{x.done ? "Done" : "Open"}</td></tr>)}</Tbl>)}
          {tab === "jobwork" && (!jobs ? <ListSkel cols={5} rows={5} compact /> : jobs.length === 0 ? <Empty>No job work sent to this party. <Link href="/app/job-work">Open Job work</Link></Empty> : <Tbl cards min={480} head={[{ label: "Challan" }, { label: "Work" }, { label: "Sent (m)", right: true }, { label: "Back (m)", right: true }, { label: "Still with them (m)", right: true }, { label: "Status" }]}>{jobs.map((j) => <tr key={j.id}><td><Link href="/app/job-work">{j.number}</Link></td><td>{j.workType}</td><td className="r">{j.sentM}</td><td className="r">{j.receivedM}</td><td className="r">{Math.max(0, Math.round((j.sentM - j.receivedM) * 100) / 100)}</td><td>{j.status === "received" ? "All back" : j.status === "part" ? "Part back" : "With them"}</td></tr>)}</Tbl>)}
          {tab === "notes" && <><Area label="Notes" value={notes} onChange={(e) => setNotes(e.target.value)} maxLength={500} readOnly={!edit} />{edit && <div><Btn disabled={notes === p.notes} onClick={async () => setP(await parties.update(s.team.id, id, { notes }))}>Save notes</Btn></div>}</>}
        </Card>
      </div>
      <OpeningBills tid={s.team.id} party={p} canEdit={s.can("parties", "create")} canDelete={s.can("parties", "delete")} onChanged={() => { void load(); loadLedger(); }} />
      <Attachments tid={s.team.id} kind="party" entityId={id} canEdit={edit} title="Files" />
      {askMerge && <MergeParty id={id} name={p.name} onClose={() => setAskMerge(false)} onDone={(to) => r.push(`/app/parties/${to}`)} />}
      {askDel && <DeleteParty tid={s.team.id} id={id} name={p.name} onClose={() => setAskDel(false)} onDone={() => r.push("/app/customers")} />}
    </>
  );
}
const stateNameOf = (c: string | null) => (c ? GST_STATES[c] ?? "" : "");
/** Paid, part paid, overdue or unpaid, for an invoice row. */
const invStatus = (x: SalesDocItem): { label: string; tone: "green" | "yellow" | "red" | "grey" } => {
  if (x.status === "cancelled") return { label: "Cancelled", tone: "grey" };
  if (x.outstanding <= 0) return { label: "Paid", tone: "green" };
  if (x.dueDate && x.dueDate < todayIso()) return { label: "Overdue", tone: "red" };
  return x.paid > 0 ? { label: "Part paid", tone: "yellow" } : { label: "Unpaid", tone: "yellow" };
};
