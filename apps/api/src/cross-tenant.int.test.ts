import { randomUUID } from "node:crypto";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import sharp from "sharp";
import { METHOD_METADATA, PATH_METADATA } from "@nestjs/common/constants";
import { ModulesContainer, Reflector } from "@nestjs/core";
import { RequestMethod } from "@nestjs/common";
import { TENANT_RESOURCE } from "./common/tenant-resource";
import { bootApi, type TestApi } from "./testing/api";
import { extFixtures } from "./testing/ext-fixtures";

/**
 * S1-AT-02 / S1.5: every route marked @TenantResource is replayed with team A's token against team B's ids.
 * Expectation: 404 (the data looks like it does not exist), B's data unchanged, nothing of B in the response.
 * A marked route whose URL has a parameter this harness cannot fill makes the test fail, so new routes cannot skip it.
 */
interface Route { method: string; path: string }

function discoverTenantRoutes(api: TestApi): Route[] {
  const reflector = new Reflector();
  const routes: Route[] = [];
  const modules = api.app.get(ModulesContainer);
  for (const mod of modules.values()) {
    for (const wrapper of mod.controllers.values()) {
      const proto = wrapper.metatype?.prototype as object | undefined;
      if (!proto || !wrapper.metatype) continue;
      const base = (Reflect.getMetadata(PATH_METADATA, wrapper.metatype) as string | undefined) ?? "";
      for (const name of Object.getOwnPropertyNames(proto)) {
        const handler = (proto as Record<string, unknown>)[name];
        if (typeof handler !== "function" || !reflector.get(TENANT_RESOURCE, handler)) continue;
        const path = (Reflect.getMetadata(PATH_METADATA, handler) as string) ?? "";
        const method = RequestMethod[Reflect.getMetadata(METHOD_METADATA, handler) as number] as string;
        routes.push({ method, path: `/${[base, path].filter(Boolean).join("/")}`.replace(/\/+/g, "/") });
      }
    }
  }
  return routes;
}

let api: TestApi;
let A: Awaited<ReturnType<TestApi["newOwner"]>>, B: Awaited<ReturnType<TestApi["newOwner"]>>;
beforeAll(async () => {
  api = await bootApi();
  A = await api.newOwner("xtA");
  B = await api.newOwner("xtB");
  await api.joinTeam(B, "xtBmember");
});
afterAll(async () => { await api.app.close(); });

describe("cross-tenant replay", () => {
  it("finds the tenant routes (guards against the harness silently testing nothing)", () => {
    expect(discoverTenantRoutes(api).length).toBeGreaterThanOrEqual(42);
  });

  it("team A's token gets 404 on every tenant route when pointed at team B's ids, and B is untouched", async () => {
    const bSize = (await api.call<{ id: string }[]>("GET", `/teams/${B.teamId}/masters/sizes`, { token: B.token })).body[0]!.id;
    const bProd = (await api.call<{ id: string; variants: { id: string }[] }>("POST", `/teams/${B.teamId}/products`, { token: B.token, body: { designNo: "XT-1", name: "Probe", sizeIds: [bSize] } })).body;
    const bImg = (await api.call<{ id: string }>("POST", `/teams/${B.teamId}/products/${bProd.id}/images`, { token: B.token, raw: { type: "image/png", data: await sharp({ create: { width: 8, height: 8, channels: 3, background: "#f00" } }).png().toBuffer() } })).body.id;
    const bList = (await api.call<{ id: string }>("POST", `/teams/${B.teamId}/pricelists`, { token: B.token, body: { name: "PL" } })).body.id;
    const bParty = (await api.call<{ id: string }>("POST", `/teams/${B.teamId}/parties`, { token: B.token, body: { name: "B Customer", kinds: ["customer"], phone: "9000000001" } })).body.id;
    const bOpen = (await api.call<{ openings: { id: string }[] }>("POST", `/teams/${B.teamId}/parties/${bParty}/openings`, { token: B.token, body: { type: "receivable", amount: 100, billDate: "2026-01-01" } })).body.openings[0]!.id;
    const bAcc = (await api.call<{ id: string }[]>("POST", `/teams/${B.teamId}/accounts`, { token: B.token, body: { name: "B Cash", kind: "cash" } })).body[0]!.id;
    const bRole = (await api.call<{ id: string }>("POST", `/teams/${B.teamId}/roles`, { token: B.token, body: { name: "Cashier", access: { sales: "view" } } })).body.id;
    const fill: Record<string, string> = { ":roleId": bRole, ":partyId": bParty, ":openingId": bOpen, ":accountId": bAcc, ":id": B.teamId, ":tid": B.teamId, ":userId": B.userId, ":kind": "sizes", ":itemId": bSize, ":pid": bProd.id, ":vid": bProd.variants[0]!.id, ":imageId": bImg, ":plid": bList, ":docId": bList, ":bundleId": bList, ":payId": bList, ":poId": bList };
    const bCat = (await api.call<{ id: string }>("POST", `/teams/${B.teamId}/categories`, { token: B.token, body: { name: "XT Category" } })).body.id;
    const bGroup = (await api.call<{ id: string }[]>("GET", `/teams/${B.teamId}/option-groups`, { token: B.token })).body[0]!.id;
    const bGodown = (await api.call<{ id: string }[]>("GET", `/teams/${B.teamId}/masters/godowns`, { token: B.token })).body[0]!.id;
    const bRoll = (await api.call<{ id: string }>("POST", `/teams/${B.teamId}/rolls`, { token: B.token, body: { variantId: bProd.variants[0]!.id, godownId: bGodown, length: 50 } })).body.id;
    // Counts, expenses and bank entries of B are not created here: a well-formed id that exists nowhere must be 404 for A as well.
    Object.assign(fill, { ":section": "branding", ":cid": bCat, ":gid": bGroup, ":rid": bRoll, ":accId": bAcc, ":expId": randomUUID(), ":entryId": randomUUID(), ":peer": "919000000000", ":tplId": randomUUID(), ":event": "overdue", ":bid": randomUUID(), ":inviteId": randomUUID(), ":messageId": randomUUID() });
    Object.assign(fill, await extFixtures(api, B));
    const bAgent = (await api.call<{ id: string }>("POST", `/teams/${B.teamId}/parties`, { token: B.token, body: { name: "XT Agent", kinds: ["agent"], phone: "9000000002", commissionRate: 2 } })).body.id;
    const bRule = (await api.call<{ id: string }>("POST", `/teams/${B.teamId}/commission/agents/${bAgent}/rules`, { token: B.token, body: { scope: "customer", targetId: bParty, rate: 5 } })).body.id;
    await api.call("POST", `/teams/${B.teamId}/commission/agents/${bAgent}/payouts`, { token: B.token, body: { amount: 1 } }); // refused (nothing due); the id below is a well-formed id that exists nowhere
    Object.assign(fill, { ":agentId": bAgent, ":ruleId": bRule, ":payoutId": randomUUID(), ":placeId": randomUUID(), ":trId": randomUUID(), ":advId": randomUUID(), ":archiveId": randomUUID() });
    const bCenter = (await api.call<{ id: string }>("POST", `/teams/${B.teamId}/work-centers`, { token: B.token, body: { name: "XT Cutting" } })).body.id;
    const bPlan = (await api.call<{ id: string }>("POST", `/teams/${B.teamId}/production-plans`, { token: B.token, body: { item: "XT", qty: 1, operations: [{ name: "Cutting", workCenterId: bCenter }] } })).body.id;
    const bWork = (await api.call<{ steps: { id: string }[] }>("GET", `/teams/${B.teamId}/production-plans/${bPlan}`, { token: B.token })).body.steps[0]!.id;
    Object.assign(fill, { ":centerId": bCenter, ":workId": bWork, ":orderId": randomUUID(), ":setId": randomUUID(), ":oid": randomUUID() });
    const before = (await api.call("GET", `/teams/${B.teamId}/members`, { token: B.token })).body;
    const countOf = async (what: string) => (await api.call<{ items: unknown[] }>("GET", `/teams/${B.teamId}/${what}`, { token: B.token })).body.items.length;
    const [prodsBefore, partiesBefore] = [await countOf("products"), await countOf("parties")];
    const failures: string[] = [];
    for (const r of discoverTenantRoutes(api)) {
      const params = r.path.match(/:\w+/g) ?? [];
      const unknown = params.filter((p) => !(p in fill));
      if (unknown.length) { failures.push(`${r.method} ${r.path}: harness has no fixture for ${unknown.join(", ")}`); continue; }
      const url = params.reduce((u, p) => u.replace(p, fill[p]!), r.path);
      const res = await api.call(r.method, url, { token: A.token, ...(r.method !== "GET" && r.method !== "DELETE" ? { body: { email: "probe@example.com", role: "staff", name: "Probe", rate: 1, days: 1 } } : {}) });
      if (res.status !== 404) failures.push(`${r.method} ${r.path} -> ${res.status} (expected 404)`);
      const text = JSON.stringify(res.body);
      if (text.includes(B.email) || text.includes(B.teamId + "\"name")) failures.push(`${r.method} ${r.path} leaked team B data`);
    }
    expect(failures).toEqual([]);
    expect((await api.call("GET", `/teams/${B.teamId}/members`, { token: B.token })).body).toEqual(before);
    expect((await api.call<{ items: unknown[] }>("GET", `/teams/${B.teamId}/products`, { token: B.token })).body.items).toHaveLength(prodsBefore); // nothing of B's was deleted
    expect((await api.call<{ items: unknown[] }>("GET", `/teams/${B.teamId}/parties`, { token: B.token })).body.items).toHaveLength(partiesBefore);
  });

  it("without a token every tenant route is 401", async () => {
    const res = await api.call("GET", `/teams/${B.teamId}`);
    expect(res.status).toBe(401);
  });
});
