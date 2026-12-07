import { SetMetadata } from "@nestjs/common";
import type { Action, Module } from "@dhagabook/shared";

export const CAN = "dhagabook:can";
export const REQUIRE_CH = "dhagabook:require-ch";
export const ACTIVE_TEAM_PARAM = "tid";

/** The route needs this role permission (see ROLE_PERMISSIONS in packages/shared). Enforced by TenantInterceptor. */
export const Can = (module: Module, action: Action) => SetMetadata(CAN, { module, action });
/** CH (cash book) routes: without the right the route looks like it does not exist (404, not 403). */
export const RequireCh = (level: "access" | "manager" = "access") => SetMetadata(REQUIRE_CH, level);
