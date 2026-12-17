"use client";
import { DocView } from "../../../components/doc-view";

/** Same page as a vendor bill: print, PDF and share, status and stock, link back to the bill, cancel, refund. */
export default function Page() { return <DocView kind="debit_note" />; }
