import type { TestApi } from "./api";

/** Team-owned ids of the production, HR, CRM and GST-record modules, for the cross-tenant replay (fills :jwId, :bomId, ...). */
export async function extFixtures(api: TestApi, B: { token: string; teamId: string }): Promise<Record<string, string>> {
  const post = async (path: string, body: object) => { const r = await api.call<{ id: string }>("POST", `/teams/${B.teamId}${path}`, { token: B.token, body }); if (r.status >= 300) throw new Error(`${path} ${r.status} ${JSON.stringify(r.body)}`); return r.body; };
  const party = (await post("/parties", { name: "XT Dyer", kinds: ["vendor", "customer"], phone: "9000000077" })).id;
  const bom = (await post("/boms", { name: "XT Kurta", lines: [{ component: "Cotton", qty: 2, unit: "m", rate: 100 }] })).id;
  const emp = (await post("/employees", { name: "XT Employee", basic: 10000 })).id;
  const fill: Record<string, string> = {
    ":jwId": (await post("/job-works", { partyId: party, workType: "Dyeing", sentM: 100 })).id,
    ":bomId": bom,
    ":planId": (await post("/production-plans", { item: "XT Kurta", qty: 10, bomId: bom })).id,
    ":empId": emp,
    ":leaveId": (await post("/leave-requests", { employeeId: emp, fromDate: "2026-12-01", toDate: "2026-12-02" })).id,
    ":leadId": (await post("/leads", { name: "XT Lead" })).id,
  };
  fill[":fuId"] = (await post("/followups", { partyName: "XT Lead", leadId: fill[":leadId"], dueAt: "2026-12-10T10:00:00Z" })).id;
  const sizes = (await api.call<{ id: string }[]>("GET", `/teams/${B.teamId}/masters/sizes`, { token: B.token })).body;
  const godown = (await api.call<{ id: string }[]>("GET", `/teams/${B.teamId}/masters/godowns`, { token: B.token })).body[0]!.id;
  const prod = await api.call<{ variants: { id: string }[] }>("POST", `/teams/${B.teamId}/products`, { token: B.token, body: { designNo: "XT-E", name: "E", hsn: "6204", sizeIds: [sizes[0]!.id] } });
  await post("/stock/adjust", { godownId: godown, lines: [{ variantId: prod.body.variants[0]!.id, qty: 10 }] });
  const cust = (await post("/parties", { name: "XT Buyer", kinds: ["customer"], phone: "9000000078" })).id;
  const inv = await post("/sales/invoices", { partyId: cust, godownId: godown, lines: [{ variantId: prod.body.variants[0]!.id, qty: 1, rate: 100, taxPct: 0 }] });
  fill[":ewayId"] = (await post("/e-way-bills", { docId: inv.id, vehicleNo: "GJ05AB4412" })).id;
  return fill;
}
