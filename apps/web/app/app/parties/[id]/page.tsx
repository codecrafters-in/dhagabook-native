"use client";
import Link from "next/link";
import { useParams, useRouter } from "next/navigation";
import { useCallback, useEffect, useState } from "react";
import { GST_STATES, whatsappLink, type ItemBought, type OpenBill, type LedgerRow, type PartyDetail, type PaymentItem } from "@dhagabook/shared";
import { ApiError, parties, payments } from "../../../lib/api";
import { Area, Btn, Card, Empty, Ico, Kpi, LinkBtn, PageHead, Seg, TabsBar, Tbl } from "../../../components/ds";
import { useSession } from "../../session";
import { longDate, rupee } from "../_c/fmt";
import { todayIso } from "../../../lib/dates";
import { DeleteParty } from "../../../components/delete-party";

const TABS = [{ id: "ledger", label: "Ledger" }, { id: "invoices", label: "Invoices" }, { id: "payments", label: "Payments" }, { id: "items", label: "Items bought" }, { id: "notes", label: "Notes" }];
const TABS_OTHER = TABS.filter((t) => t.id === "ledger" || t.id === "payments" || t.id === "notes");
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
  const [notes, setNotes] = useState(""), [msg, setMsg] = useState<string>(), [open, setOpen] = useState<OpenBill[]>([]);
  const load = useCallback(() => parties.get(s.team.id, id).then((x) => { setP(x); setNotes(x.notes); }, (e) => setError(e instanceof ApiError ? e.message : "Could not load.")), [s.team.id, id]);
  useEffect(() => { void load(); }, [load]);
  const canPay = s.can("payments", "view");
  useEffect(() => { if (s.can("payments", "view")) void payments.openBills(s.team.id, id, "gst", p?.kinds.includes("customer") || !p?.kinds.includes("vendor") ? "receipt" : "payment").then(setOpen, () => setOpen([])); }, [s.team.id, id, p?.kinds, s]);
  const loadLedger = useCallback(() => { if (canPay) payments.ledger(s.team.id, id, book).then(setLed, () => setLed({ rows: [], closing: 0 })); }, [s.team.id, id, book, canPay]);
  useEffect(() => { loadLedger(); }, [loadLedger]);
  useEffect(() => { if (tab === "payments" && canPay) payments.list(s.team.id, { partyId: id }).then((x) => setPays(x.items), () => setPays([])); if (tab === "items") parties.itemsBought(s.team.id, id).then(setItems, () => setItems([])); }, [tab, s.team.id, id, canPay]);
  if (!p) return <Card><p className="err" role="alert">{error}</p><div className="skel" style={{ height: 120 }} aria-busy="true" /></Card>;
  const isVend = p.kinds.includes("vendor"), vendor = isVend && !p.kinds.includes("customer"), dual = isVend && p.kinds.includes("customer");
  const owes = vendor ? p.owe : p.owes;
  // A party that is both customer and vendor has one net position: what they owe us less what we owe them.
  const net = Math.round((p.owes - p.owe) * 100) / 100;
  const kind = KIND[p.kinds[0]!];
  const place = [p.city, stateNameOf(p.stateCode)].filter(Boolean).join(", ");
  const edit = s.can("parties", "edit");
  // The ledger closing is the real position: below zero the customer has paid us more than he owes (an advance or credit note).
  const closing = led?.closing ?? null;
  const advance = closing === null ? 0 : vendor ? Math.max(0, closing) : Math.max(0, -(closing));
  const isCust = p.kinds.includes("customer");
  const used = isCust ? Math.max(0, closing !== null && book === "gst" ? closing : p.owes) : 0;
  const left = p.creditLimit > 0 ? p.creditLimit - used : null;
  const statement = dual ? `${p.name}: ${net >= 0 ? "balance" : "you owe"} ${rupee(Math.abs(net))} net as on ${longDate(todayIso())}.` : `${p.name}: balance ${rupee(owes)} as on ${longDate(todayIso())}.`;
  const invoices = (led?.rows ?? []).filter((x) => x.kind === "invoice" || x.kind === "bill" || x.kind === "credit_note" || x.kind === "debit_note");
  const list = open.slice(0, 15).map((b) => `${b.ref} (${longDate(b.date)}${b.due ? `, due ${longDate(b.due)}` : ""}): ${rupee(b.outstanding)}`);
  const full = list.length ? `${statement}\nOpen bills:\n${list.join("\n")}${open.length > list.length ? `\n...and ${open.length - list.length} more` : ""}` : statement;
  const wa = whatsappLink(p.phone, full);
  return (
    <>
      <PageHead title={p.archived ? `${p.name} (Archived)` : p.name} sub={`${p.kinds.map((k) => KIND[k]).join(" and ")}${isCust ? " · " : ""}${isCust ? (p.gstin ? "Business, with GSTIN" : "Retail") : ""}${place ? ` · ${place}` : ""}`} crumbs={[{ href: vendor ? "/app/vendors" : kind === "Agent" && !isCust ? "/app/agents" : kind === "Transporter" && !isCust ? "/app/transporters" : "/app/customers", label: vendor ? "Vendors" : kind === "Agent" ? "Agents" : kind === "Transporter" ? "Transporters" : "Customers" }, { label: p.name }]}>
        <a className="btn secondary" href={wa} target="_blank" rel="noreferrer"><Ico n="chat" size={18} />Send statement</a>
        {s.can("payments", "create") && isCust && !p.archived && <LinkBtn kind="secondary" icon="wallet" href={`/app/payments/new?partyId=${id}`}>Receive payment</LinkBtn>}
        {s.can("payments", "create") && isVend && <LinkBtn kind="secondary" icon="wallet" href={`/app/payments/new?kind=payment&partyId=${id}`}>Make payment</LinkBtn>}
        {s.can("sales", "create") && !vendor && isCust && !p.archived && <LinkBtn icon="plus" href={`/app/invoices/new?partyId=${id}`}>New invoice</LinkBtn>}
        {s.can("sales", "create") && isVend && <LinkBtn icon="plus" kind={dual ? "secondary" : undefined} href={`/app/vendor-bills/new?partyId=${id}`}>New vendor bill</LinkBtn>}
      </PageHead>
      {error && <p className="err" role="alert">{error}</p>}
      <div className="kpis">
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
      </div>
      <div className="pr-split2">
        <Card title="Details" action={edit && <Link className="btn text sm" href={`/app/parties/${id}/edit`}><Ico n="edit" size={16} />Edit</Link>}>
          <dl className="pr-dl">
            {[["Contact person", p.contactPerson], ["Phone", p.phone], ["Email", p.email], ["GSTIN", p.gstin], ["PAN", p.pan], ["Address", [p.address, p.city, p.pincode].filter(Boolean).join(", ")], ["Payment terms", p.creditDays ? `Net ${p.creditDays} days` : "Immediate"], ["Price list", p.pricelistName],
              ["Agent", p.agentName ? p.agentName : "Direct"], ["Bank", [p.bankAccountName, p.bankAccountNo, p.bankIfsc].filter(Boolean).join(" · ")], ...p.extra.map((x) => [x.label, x.value])].filter(([, v]) => v).map(([k, v]) => <div key={k}><dt>{k}</dt><dd>{v}</dd></div>)}
          </dl>
          {(edit || s.can("parties", "delete")) && <div className="flex">{edit && <Btn kind="secondary" className="sm" onClick={async () => { if (!p.archived && (p.owes > 0 || p.owe > 0) && !window.confirm(`${p.name} still has a balance (${p.owes > 0 ? `owes you ${rupee(p.owes)}` : ""}${p.owes > 0 && p.owe > 0 ? ", " : ""}${p.owe > 0 ? `you owe ${rupee(p.owe)}` : ""}). Archived parties are hidden from lists but the money still counts, and you can find them under Archived. Archive anyway?`)) return; setError(undefined); try { setP(await parties.update(s.team.id, id, { archived: !p.archived })); } catch (e) { setError(e instanceof ApiError ? e.message : "Could not archive."); } }}>{p.archived ? "Unarchive" : "Archive"}</Btn>}{s.can("parties", "delete") && <Btn kind="danger" className="sm" onClick={() => setAskDel(true)}>Delete</Btn>}</div>}
        </Card>
        <Card>
          <TabsBar items={isCust || isVend ? TABS : TABS_OTHER} value={tab} onChange={setTab} />
          {tab === "ledger" && (!canPay ? <Empty>You do not have access to the ledger.</Empty> : (
            <>
              {s.team.ch && <Seg label="Book" items={[{ id: "gst", label: "GST" }, { id: "ch", label: "CH" }]} value={book} onChange={setBook} />}
              {!led ? <div className="skel" style={{ height: 120 }} aria-busy="true" /> : led.rows.length === 0 ? <Empty>No entries yet.</Empty> : (
                <Tbl cards min={520} head={[{ label: "Date" }, { label: "Entry" }, { label: vendor ? "Bills" : "Billed", right: true }, { label: vendor ? "Paid" : "Received", right: true }, { label: vendor ? "You owe" : "Balance", right: true }]}>
                  {led.rows.map((x, i) => <tr key={i}><td className="b">{longDate(x.date)}</td><td><RowLink r={x}>{entry(x)}</RowLink></td><td className="r">{(vendor ? x.credit : x.debit) ? rupee(vendor ? x.credit : x.debit) : ""}</td><td className="r">{(vendor ? x.debit : x.credit) ? rupee(vendor ? x.debit : x.credit) : ""}</td><td className="r" data-testid={i === led.rows.length - 1 ? "closing" : undefined}>{rupee(vendor ? -x.balance : x.balance)}</td></tr>)}
                </Tbl>
              )}
              {s.can("payments", "create") && advance > 0 && !vendor && <div><Btn kind="secondary" className="sm" onClick={async () => { try { const a = await payments.applyAdvance(s.team.id, id, book); setMsg(a.applied ? `${rupee(a.applied)} of advance applied.` : "No open bill to apply the advance to."); loadLedger(); void load(); } catch (e) { setError(e instanceof ApiError ? e.message : "Failed"); } }}>Apply {rupee(advance)} advance</Btn></div>}
              {msg && <p className="ok" role="status">{msg}</p>}
            </>
          ))}
          {tab === "invoices" && (invoices.length === 0 ? <Empty>No invoices yet.</Empty> : <Tbl cards min={420} head={[{ label: "Date" }, { label: "Number" }, { label: "Amount", right: true }]}>{invoices.map((x, i) => <tr key={i}><td>{longDate(x.date)}</td><td><RowLink r={x}>{x.ref}</RowLink></td><td className="r">{rupee(x.debit || x.credit)}</td></tr>)}</Tbl>)}
          {tab === "payments" && (!pays ? <div className="skel" style={{ height: 80 }} aria-busy="true" /> : pays.length === 0 ? <Empty>No payments yet.</Empty> : <Tbl cards min={420} head={[{ label: "Date" }, { label: "Number" }, { label: "Amount", right: true }]}>{pays.map((x) => <tr key={x.id}><td>{longDate(x.date)}</td><td><Link href={`/app/payments/${x.id}`}>{x.number}</Link></td><td className="r">{rupee(x.amount)}</td></tr>)}</Tbl>)}
          {tab === "items" && (!items ? <div className="skel" style={{ height: 80 }} aria-busy="true" /> : items.length === 0 ? <Empty>Nothing bought yet.</Empty> : <Tbl cards min={480} head={[{ label: "Design and colour" }, { label: "Qty", right: true }, { label: "Amount", right: true }, { label: "Last" }]}>{items.map((x) => <tr key={x.label}><td>{x.label}</td><td className="r">{x.qty}</td><td className="r">{rupee(x.amount)}</td><td>{longDate(x.last)}</td></tr>)}</Tbl>)}
          {tab === "notes" && <><Area label="Notes" value={notes} onChange={(e) => setNotes(e.target.value)} maxLength={500} readOnly={!edit} />{edit && <div><Btn disabled={notes === p.notes} onClick={async () => setP(await parties.update(s.team.id, id, { notes }))}>Save notes</Btn></div>}</>}
        </Card>
      </div>
      {askDel && <DeleteParty tid={s.team.id} id={id} name={p.name} onClose={() => setAskDel(false)} onDone={() => r.push("/app/customers")} />}
    </>
  );
}
const stateNameOf = (c: string | null) => (c ? GST_STATES[c] ?? "" : "");
