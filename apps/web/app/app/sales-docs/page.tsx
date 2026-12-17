"use client";
import { Suspense } from "react";
import { useSearchParams } from "next/navigation";
import Quotations from "../quotations/page";
import SalesOrders from "../sales-orders/page";
import Invoices from "../invoices/page";
import CreditNotes from "../credit-notes/page";

/**
 * One sales list. Quotes, orders, invoices and returns are filters of it (?type=quote|order|invoice|return); each keeps its own
 * columns and actions, and the old addresses (/app/quotations, /app/sales-orders, /app/invoices) still open the same screens.
 */
const TYPES = { quote: Quotations, order: SalesOrders, invoice: Invoices, return: CreditNotes } as const;

function SalesDocs() {
  const t = useSearchParams().get("type") as keyof typeof TYPES | null;
  const Screen = t && TYPES[t] ? TYPES[t] : Invoices;
  return <Screen />;
}

export default function Page() { return <Suspense><SalesDocs /></Suspense>; }
