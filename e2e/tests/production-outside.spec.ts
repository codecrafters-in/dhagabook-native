import { expect, test } from "@playwright/test";
import { boot, clean } from "./ext-helpers";

type StepJob = { id: string; number: string; partyId: string; party: string; sent: number; good: number; rejected: number; left: number; dueDate: string | null; charge: number; entries: number };

/** A production order with a step done outside: send it from the order, receive it back in lots, and the next step opens. */
test("a step goes to an outside party and comes back on the production order", async ({ page }) => {
  await boot(page);
  const step = (seq: number, name: string, o: object = {}) => ({ id: `w${seq}`, planId: "pp1", planNumber: "PP-0007", planStatus: "in_progress", item: "Cotton kurta", qty: 100, unit: "pcs", orderNumber: "", customer: "", dueDate: null, seq, steps: 3, name, workCenterId: null, workCenter: "", minutes: 0, uses: [], inQty: 98, doneQty: null as number | null, rejectQty: 0, note: "", workedSec: 0, runningSince: null, short: [], status: "waiting", startedAt: null, doneAt: null, doneBy: "", workerId: null, worker: "", assignedId: null, assigned: "", instructions: "", files: [], unread: false, outside: false, jobPartyId: null, jobParty: "", jobRate: 0, jobs: [] as StepJob[], ...o });
  const steps = [step(1, "Cutting", { status: "done", workCenter: "Cutting", inQty: 100, doneQty: 98, rejectQty: 2, doneBy: "Ravi" }), step(2, "Dyeing", { status: "ready", outside: true, jobPartyId: "p1", jobParty: "Sahyog Dyeing", jobRate: 8, uses: [{ name: "Navy dye", qty: 5, unit: "kg" }] }), step(3, "Stitching")], dye = steps[1]!;
  const plan = { id: "pp1", number: "PP-0007", item: "Cotton kurta", bomId: null, bom: "", qty: 100, startDate: null, dueDate: null, status: "in_progress", note: "", godownId: null, outputVariantId: "v9", stockPosted: false, cancelReason: "", salesOrderId: null, orderNumber: "", customer: "", step: "", madeQty: null };
  const posted: Record<string, unknown>[] = [];
  const job = () => dye.jobs.map((j) => ({ ...j, workType: "Dyeing", sentM: j.sent, receivedM: j.good, wastageM: j.rejected, balanceM: j.left, returnedQty: 0, note: "", status: j.left > 0 ? "part" : "received", materialUnit: "pcs", outputUnit: "pcs", outputVariantId: "v9", outputLabel: "Cotton kurta", materialLabel: "Cotton kurta, after Cutting", issuedQty: 0, jobCharge: j.charge, extraItems: [], extraMaterials: [], purchaseOrders: [], planId: "pp1", planNumber: "PP-0007", rate: 8, date: "2026-12-30", vehicleNo: "", challanNo: "CH-0041", value: 0, piecesIn: 0, hsn: "" }));
  await page.route("**/teams/t1/production-plans/pp1", (r) => r.fulfill({ json: { steps, plan, unit: "pcs", makesPer: 1, started: true, godown: "", purchaseOrders: [], noVendor: [], lines: [], components: [], canMake: null } }));
  await page.route("**/teams/t1/parties?*", (r) => r.fulfill({ json: { items: [{ id: "p1", name: "Sahyog Dyeing", kinds: ["vendor"], city: "Surat" }] } }));
  await page.route("**/teams/t1/work-orders/w2/send", (r) => { const b = r.request().postDataJSON(); posted.push(b); dye.jobs.push({ id: "j1", number: "JW-0001", partyId: b.partyId, party: "Sahyog Dyeing", sent: b.qty, good: 0, rejected: 0, left: b.qty, dueDate: b.dueDate, charge: 0, entries: 0 }); dye.status = "in_progress"; return r.fulfill({ status: 201, json: { id: "j1" } }); });
  await page.route("**/teams/t1/job-works", (r) => r.fulfill({ json: job() }));
  await page.route("**/teams/t1/job-works/j1/receive", (r) => { const b = r.request().postDataJSON(), j = dye.jobs[0]!; posted.push(b); j.good += b.receivedM; j.rejected += b.wastageM; j.left -= b.receivedM + b.wastageM; j.charge += b.jobCharge; j.entries++; if (!j.left) { Object.assign(dye, { status: "done", doneQty: j.good, rejectQty: j.rejected, doneBy: j.party }); steps[2]!.status = "ready"; } return r.fulfill({ json: { id: "j1" } }); });
  await page.goto("/app/production-plan/pp1");
  await expect(page.getByText("To send", { exact: true })).toBeVisible();
  await clean(page);
  await page.getByRole("button", { name: "Send to party" }).click();
  const dialog = page.getByRole("dialog");
  await expect(dialog.getByLabel("Party (job worker)")).toHaveValue("Sahyog Dyeing");
  await dialog.getByLabel("How many to send (pcs)").fill("99");
  await dialog.getByRole("button", { name: "Send", exact: true }).click();
  await expect(dialog.getByText("Only 98 pcs can be sent.")).toBeVisible();
  await dialog.getByLabel("How many to send (pcs)").fill("98");
  await dialog.getByRole("button", { name: "Send", exact: true }).click();
  await expect(page.getByText("98 pcs with them")).toBeVisible();
  expect(posted[0]).toMatchObject({ partyId: "p1", qty: 98, rate: 8 });
  await expect(page.getByRole("link", { name: "JW-0001" })).toHaveAttribute("href", "/app/job-work/j1");
  // A part comes back: the charge follows the agreed rate, and the next step still waits.
  await page.getByRole("button", { name: "Receive back" }).click();
  await dialog.getByLabel(/^Good, received now/).fill("50");
  await expect(dialog.getByLabel(/^Job charge/)).toHaveValue("400");
  await expect(dialog.getByText("48 pcs stay with the party.", { exact: false })).toBeVisible();
  await dialog.getByRole("button", { name: "Save" }).click();
  await expect(page.getByText("48 pcs with them")).toBeVisible();
  await expect(page.getByRole("button", { name: "Start", exact: true })).toHaveCount(0);
  // The rest, two of them spoiled.
  await page.getByRole("button", { name: "Receive back" }).click();
  await dialog.getByLabel(/^Good, received now/).fill("46");
  await dialog.getByLabel(/^Rejected or lost/).fill("2");
  await dialog.getByRole("button", { name: "Save" }).click();
  await expect(page.getByRole("button", { name: "Start", exact: true })).toBeVisible();
  expect(posted[2]).toMatchObject({ receivedM: 46, wastageM: 2, pieces: 0, returnedQty: 0, jobCharge: 368 });
  await clean(page);
});

test("new production: a step is given to an outside party", async ({ page }) => {
  await boot(page);
  let posted: { operations: object[] } | undefined;
  const bom = { id: "b1", name: "Cotton kurta", outputQty: 10, unit: "pcs", lines: [{ component: "Cotton", qty: 25, unit: "m", rate: 120, variantId: null }], note: "", active: true, cost: 3000, outputVariantId: "v9", makeBy: "jobwork", jobPartyId: "p1", jobParty: "Sahyog Dyeing", workType: "Dyeing", operations: [] };
  await page.route("**/teams/t1/boms", (r) => r.fulfill({ json: [bom] }));
  await page.route("**/teams/t1/work-centers", (r) => r.fulfill({ json: [] }));
  await page.route("**/teams/t1/shop-floor/people", (r) => r.fulfill({ json: [] }));
  await page.route("**/teams/t1/masters/godowns", (r) => r.fulfill({ json: [] }));
  await page.route("**/teams/t1/parties?*", (r) => r.fulfill({ json: { items: [{ id: "p1", name: "Sahyog Dyeing", kinds: ["vendor"], city: "Surat" }] } }));
  await page.route("**/teams/t1/production-plans", (r) => { posted = r.request().postDataJSON(); return r.fulfill({ status: 201, json: { id: "pp1" } }); });
  await page.goto("/app/production-plan/new?variant=v9&label=Cotton%20kurta&qty=20");
  // A product its bill of materials gives to one outside party is an order with that one step.
  await expect(page.getByLabel("Step 1", { exact: true })).toHaveValue("Dyeing");
  await expect(page.getByLabel("Party (or choose when sending)")).toHaveValue("Sahyog Dyeing");
  await page.getByRole("button", { name: "Add a step" }).click();
  await page.getByLabel("Step 2", { exact: true }).fill("Stitching");
  await page.getByRole("button", { name: "Outside (job work)" }).nth(1).click();
  await page.getByLabel("Job rate for one (optional)").nth(1).fill("15");
  await clean(page);
  await page.getByRole("button", { name: "Create" }).first().click();
  await expect.poll(() => posted?.operations).toMatchObject([{ name: "Dyeing", outside: true, jobPartyId: "p1" }, { name: "Stitching", outside: true, jobPartyId: null, jobRate: 15 }]);
});
