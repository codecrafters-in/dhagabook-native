import { SetMetadata } from "@nestjs/common";

export const TENANT_RESOURCE = "dhagabook:tenant-resource";
/**
 * Marks a route that takes the id of team-owned data in the URL. The cross-tenant harness
 * (src/testing/cross-tenant.ts) finds every marked route and requires a fixture for it, so a new
 * team-scoped endpoint cannot ship without being replayed against another team's ids.
 */
export const TenantResource = () => SetMetadata(TENANT_RESOURCE, true);
