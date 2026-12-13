import { stateOfGstin, type Company, type MasterItem, type PartyListItem } from "@dhagabook/shared";
import { api } from "./client";
import { useLoad } from "./hooks";

export interface Lookups {
  godowns: { id: string; name: string }[];
  terms: { id: string; name: string; days: number }[];
  agents: PartyListItem[];
  transporters: PartyListItem[];
  /** The company's own GST state code (decides CGST+SGST or IGST). */
  companyState: string | null;
}

const page = (kind: string) => api.get<{ items: PartyListItem[] }>("/parties", { kind, limit: 100 }).then((p) => p.items, () => [] as PartyListItem[]);

/** Everything the bill form offers in dropdowns, loaded once when the screen opens. */
export function useLookups() {
  return useLoad<Lookups>(async () => {
    const [godowns, terms, agents, transporters, company] = await Promise.all([
      api.get<MasterItem[]>("/masters/godowns").catch(() => [] as MasterItem[]),
      api.get<MasterItem[]>("/masters/terms").catch(() => [] as MasterItem[]),
      page("agent"), page("transporter"),
      api.get<Company>("/company").catch(() => null),
    ]);
    return {
      godowns: godowns.map((g) => ({ id: g.id, name: g.name })),
      terms: terms.map((x) => ({ id: x.id, name: x.name, days: Number(x.days ?? 0) })),
      agents, transporters,
      companyState: company?.gstin ? stateOfGstin(company.gstin) : null,
    };
  }, []);
}
