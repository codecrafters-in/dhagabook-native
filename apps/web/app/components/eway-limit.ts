"use client";
import { useEffect, useState } from "react";
import { ewayLimitFor } from "@dhagabook/shared";
import { settings } from "../lib/api";
import { useSession } from "../app/session";

/** The goods value above which an e-way bill is needed for this shop (its own state's limit if one is set in Settings, else the general one, normally 50,000). */
export function useEwayLimit(): number {
  const s = useSession();
  const [limit, setLimit] = useState(50000);
  useEffect(() => { void settings.printProfile(s.team.id).then((p) => setLimit(ewayLimitFor(p.eway, p.company.gstin ? p.company.gstin.slice(0, 2) : null)), () => undefined); }, [s.team.id]);
  return limit;
}
