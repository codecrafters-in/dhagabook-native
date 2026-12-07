import { api } from "../lib/client";
import { useLoad } from "../lib/hooks";
import { Async, Row, Screen } from "../lib/ui";

const ITEMS = [
  ["Purchase", "Orders, bills, debit notes", "/invoices"], ["Accounts", "Payments, expenses, ledger", "/payment"], ["GST and e-way", "e-Invoice, e-way, returns", "/gst"],
  ["Reports", "All reports", "/reports"], ["Staff", "Attendance and leave", "/attendance"], ["Labels", "Barcode and QR printing", "/labels"],
  ["Online store", "Share your catalog", "/catalog"], ["Settings", "Company, users, more", "/settings"],
] as const;

export default function Menu() {
  const me = useLoad(() => api.me());
  return (
    <Screen tab="More" title="More">
      {ITEMS.map(([title, sub, href], i) => <Row key={title} first={i === 0} title={title} sub={sub} href={href} />)}
      <Async load={me}>{(m) => <Row title="My profile" sub={m.email} href="/profile" />}</Async>
    </Screen>
  );
}
