"use client";
import Link from "next/link";
import { useEffect, useState } from "react";
import type { DashboardData, DashboardExtra } from "@dhagabook/shared";
import { auth, imgSrc, reports, settings } from "../lib/api";
import { Btn, Card, Chip, Empty, Ico, Kpi, PageHead, Seg, Tbl } from "../components/ds";
import type { IconName } from "../components/icons";
import { rupee } from "./parties/_c/fmt";
import { useSession } from "./session";

const QA: { icon: IconName; label: string; href: string }[] = [
  { icon: "receipt", label: "New invoice", href: "/app/invoices/new" }, { icon: "box", label: "Add product", href: "/app/products/new" }, { icon: "wallet", label: "Receive money", href: "/app/payments/new" },
  { icon: "barcode", label: "Print labels", href: "/app/barcode-labels" }, { icon: "users", label: "Add party", href: "/app/parties/new" }, { icon: "scan", label: "Scan stock", href: "/app/stock-count" },
];
type D = DashboardData & DashboardExtra;
const STATUS = { paid: ["green", "Paid"], due: ["grey", "Due"], draft: ["yellow", "Draft"], cancelled: ["red", "Cancelled"] } as const;

function Attention({ d }: { d: D }) {
  const a: { tone: string; title: string; sub: string; go: string; href: string }[] = [];
  if (d.overdue.amount > 0) a.push({ tone: "red", title: `${rupee(d.overdue.amount)} is overdue`, sub: `From ${d.overdue.parties} ${d.overdue.parties === 1 ? "party" : "parties"}`, go: "Open", href: "/app/reports/ageing" });
  if (d.lowCount > 0) a.push({ tone: "orange", title: `${d.lowCount} ${d.lowCount === 1 ? "design" : "designs"} below minimum`, sub: "Reorder from vendors", go: "See list", href: "/app/stock" });
  if (d.dueWeek.bills > 0) a.push({ tone: "yellow", title: `${rupee(d.dueWeek.amount)} to pay this week`, sub: `${d.dueWeek.bills} ${d.dueWeek.bills === 1 ? "bill" : "bills"} due`, go: "Review", href: "/app/reports/ageing?type=payable" });
  if (d.negativeStock > 0) a.push({ tone: "blue", title: `${d.negativeStock} item(s) have negative stock`, sub: "Check the last stock entries", go: "Open", href: "/app/stock" });
  if (d.todo.ordersToPack > 0) a.push({ tone: "blue", title: `${d.todo.ordersToPack} ${d.todo.ordersToPack === 1 ? "order" : "orders"} to pack`, sub: "Confirmed orders waiting to be packed", go: "Open", href: "/app/sales-orders" });
  if (d.todo.drafts > 0) a.push({ tone: "grey", title: `${d.todo.drafts} unfinished ${d.todo.drafts === 1 ? "draft" : "drafts"}`, sub: "Saved invoices and bills that are not confirmed", go: "Open", href: "/app/invoices" });
  if (d.todo.ewayPending > 0) a.push({ tone: "yellow", title: `${d.todo.ewayPending} e-way ${d.todo.ewayPending === 1 ? "bill" : "bills"} not made yet`, sub: "Goods that need an e-way bill before they travel", go: "Open", href: "/app/e-way-bill" });
  return (
    <Card title="Needs attention">
      {a.length === 0 ? <Empty>Nothing needs attention.</Empty> : <div className="stack" style={{ gap: 12 }}>{a.map((x) => <Link key={x.title} href={x.href} className={`attn ${x.tone}`}><span><b>{x.title}</b><small>{x.sub}</small></span><span className="go">{x.go}</span></Link>)}</div>}
    </Card>
  );
}

/** First-run checklist for a new owner: three steps, each one click. It disappears once all three are done, or when dismissed. */
function GettingStarted() {
  const s = useSession(), [c, setC] = useState<{ products: number; parties: number; invoices: number } | null>(null), [hide, setHide] = useState(true);
  const key = `dhagabook.started.${s.team.id}`;
  useEffect(() => {
    try { setHide(localStorage.getItem(key) === "1"); } catch { setHide(false); }
    if (s.team.role === "owner" || s.team.role === "manager") void settings.gettingStarted(s.team.id).then(setC, () => undefined);
  }, [s.team.id, s.team.role, key]);
  if (hide || !c) return null;
  const steps = [
    { done: c.products > 0, label: "Add a product", sub: "A design with its sizes and colours", href: "/app/products/new" },
    { done: c.parties > 0, label: "Add a customer", sub: "Name and phone is enough", href: "/app/parties/new" },
    { done: c.invoices > 0, label: "Make your first invoice", sub: "Pick the customer and the designs", href: "/app/invoices/new" },
  ];
  if (steps.every((x) => x.done)) return null;
  const next = steps.findIndex((x) => !x.done);
  return (
    <Card title="Get started" action={<button type="button" className="btn ghost sm" onClick={() => { try { localStorage.setItem(key, "1"); } catch { /* private mode */ } setHide(true); }}>Hide</button>}>
      <ol className="stack" style={{ gap: 10, margin: 0, padding: 0, listStyle: "none" }}>
        {steps.map((x, i) => (
          <li key={x.label}><Link href={x.href} className={`attn ${x.done ? "green" : i === next ? "blue" : "grey"}`}>
            <span><b>{x.done ? "Done: " : `Step ${i + 1}: `}{x.label}</b><small>{x.sub}</small></span><span className="go">{x.done ? "Open" : "Start"}</span></Link></li>
        ))}
      </ol>
    </Card>
  );
}

function Home() {
  const s = useSession();
  const [book, setBook] = useState<"gst" | "ch" | "both">("gst"), [d, setD] = useState<D | null>(null), [err, setErr] = useState(false);
  useEffect(() => { setD(null); reports.dashboard(s.team.id, book).then(setD, () => setErr(true)); }, [s.team.id, book]);
  if (err) return <p className="err" role="alert">Could not load your figures.</p>;
  if (!d) return <div className="kpis" aria-busy="true">{[0, 1, 2, 3].map((i) => <div key={i} className="skel" style={{ height: 112, borderRadius: 16 }} />)}</div>;
  const week = d.trend.slice(-7), max = Math.max(1, ...week.map((p) => p.total));
  const wd = (iso: string) => new Date(iso + "T00:00:00Z").toLocaleDateString("en-GB", { weekday: "short", timeZone: "UTC" });
  const k = (v: number) => `${Math.round(v / 100) / 10}k`;
  return (
    <>
      <GettingStarted />
      {s.team.ch && <div><Seg label="Books" items={[{ id: "gst", label: "GST" }, { id: "ch", label: "CH" }, { id: "both", label: "Both" }]} value={book} onChange={setBook} /></div>}
      <div className="kpis">
        <Kpi tone="green" label="Sales today" value={<span data-testid="sales-today">{rupee(d.salesToday)}</span>} note={`${d.invoicesToday} ${d.invoicesToday === 1 ? "invoice" : "invoices"}${d.returnsToday.count > 0 ? `, less ${d.returnsToday.count} ${d.returnsToday.count === 1 ? "return" : "returns"} (${rupee(d.returnsToday.amount)})` : ""}`} />
        <Kpi tone="blue" label="To receive" value={<span data-testid="receivable">{rupee(d.receivable)}</span>} note={`from ${d.receivableParties} ${d.receivableParties === 1 ? "party" : "parties"}`} />
        <Kpi tone="orange" label="To pay" value={<span data-testid="payable">{rupee(d.payable)}</span>} note={`to ${d.payableParties} ${d.payableParties === 1 ? "vendor" : "vendors"}`} />
        <Kpi tone="purple" label="Stock value" value={<span data-testid="stock-value">{rupee(d.stockValue)}</span>} note="at purchase cost" />
      </div>
      <div className="qa">{QA.map((q) => <Link key={q.label} href={q.href}><span className="ti"><Ico n={q.icon} size={20} /></span>{q.label}</Link>)}</div>
      <div className="grid2">
        <Card title="Sales, last 7 days" action={<Link href="/app/reports/design">Open report</Link>}>
          <div className="pr-bars" role="img" aria-label="Sales for the last 7 days, in thousand rupees">
            {week.map((p, i) => <div key={p.date} className={`pr-bar${i === week.length - 1 ? " today" : ""}`}><b>{k(p.total)}</b><i style={{ height: `${Math.max(1, (Math.max(0, p.total) / max) * 100)}%` }} /><span>{wd(p.date)}</span></div>)}
          </div>
          <span className="sub">Amounts in thousand rupees (k = ₹1,000). The dark bar is today.</span>
        </Card>
        <Attention d={d} />
      </div>
      <div className="grid2">
        <Card title="Recent invoices" action={<Link href="/app/invoices">See all</Link>}>
          {d.recent.length === 0 ? <Empty icon="receipt" add={{ label: "Make an invoice", href: "/app/invoices/new", hidden: !s.can("sales", "create") }}>No invoices yet.</Empty> : (
            <Tbl min={420} head={[{ label: "Invoice" }, { label: "Party" }, { label: "Amount", right: true }, { label: "Status" }]}>
              {d.recent.map((r) => <tr key={r.id}><td className="b"><Link href={`/app/invoices/${r.id}`}>{r.number}</Link></td><td>{r.party}</td><td className="r">{rupee(r.total)}</td><td><Chip tone={STATUS[r.status][0]}>{STATUS[r.status][1]}</Chip></td></tr>)}
            </Tbl>
          )}
        </Card>
        <Card title="Running low" action={<Link href="/app/stock">All stock</Link>}>
          {d.low.length === 0 ? <Empty>Nothing is running low.</Empty> : d.low.map((x) => (
            <Link key={x.productId} href={`/app/products/${x.productId}`} className="pr-low">
              <span className="th photo" style={{ aspectRatio: "1 / 1", backgroundImage: x.lqip ? `url(${x.lqip})` : undefined, borderRadius: 8 }}>{x.thumbUrl && <img src={imgSrc(x.thumbUrl)} alt="" />}</span>
              <span className="nm"><span>{x.designNo} {x.name}</span><small>Alert below {x.alertBelow}</small></span><Chip tone="red">{x.qty} left</Chip>
            </Link>
          ))}
        </Card>
      </div>
    </>
  );
}

/** A new shop sees what is still missing before the first bill: company name, GSTIN and address print on every invoice. */
function SetupCard() {
  const s = useSession();
  const [todo, setTodo] = useState<string[] | null>(null);
  useEffect(() => {
    if (!s.can("settings", "view")) return;
    void settings.company(s.team.id).then((c) => setTodo([!c.legalName && "your business name", !c.gstin && "your GSTIN", !c.address && "your address", !c.bankAccount && !c.upiId && "a bank account or UPI id for payments"].filter((x): x is string => !!x)), () => setTodo(null));
  }, [s]);
  if (!todo || todo.length === 0) return null;
  return <Card title="Finish setting up your shop" sub="These print on every invoice"><p style={{ margin: "0 0 10px" }}>Still to add: {todo.join(", ")}.</p><Link className="btn" style={{ alignSelf: "flex-start" }} href="/app/settings/company">Add company details</Link></Card>;
}

export default function Dashboard() {
  const s = useSession();
  const [sent, setSent] = useState(false);
  const today = new Date().toLocaleDateString("en-GB", { weekday: "long", day: "numeric", month: "long", year: "numeric" });
  return (
    <>
      <PageHead title="Home" sub={today} />
      <SetupCard />
      {s.can("reports", "view") && <Home />}
      {!s.emailVerified && (
        <Card title="Verify your email" className="verify-card" sub="You need a verified email to accept team invites and reset your password.">
          {sent ? <p className="ok">Code sent. <Link href={`/verify-email?email=${encodeURIComponent(s.email)}`}>Enter it now</Link></p> : <div><Btn onClick={() => void auth.resendVerification().then(() => setSent(true))}>Send code</Btn></div>}
        </Card>
      )}
    </>
  );
}
