import { Body, Controller, Delete, Get, HttpCode, NotFoundException, Param, ParseUUIDPipe, Patch, Post, Query, Req } from "@nestjs/common";
import { AccountPatchSchema, AccountSchema, OpeningSchema, PARTY_KINDS, PartyImportSchema, PartyListQuerySchema, PartyPatchSchema, PartyPlaceSchema, PartySchema, type PartyKind } from "@dhagabook/shared";
import { TeamScoped, type AuthedRequest } from "../auth/auth.guard";
import { Can } from "../common/permissions";
import { TenantResource } from "../common/tenant-resource";
import { z } from "zod";
import { parse } from "../common/zod";
import { PartiesService } from "./parties.service";
import { istToday } from "../today";

const uuid = new ParseUUIDPipe();
const date = /^\d{4}-\d{2}-\d{2}$/;
const uuidRe = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

@Controller("teams/:tid")
@TeamScoped()
export class PartiesController {
  constructor(private readonly parties: PartiesService) {}

  @TenantResource() @Can("parties", "view") @Get("parties") list(@Query() q: unknown) { return this.parties.list(parse(PartyListQuerySchema, q)); }

  @TenantResource() @Can("parties", "view") @Get("parties/search")
  search(@Query("q") q?: string, @Query("kind") kind?: string) {
    if (kind && !(PARTY_KINDS as readonly string[]).includes(kind)) throw new NotFoundException();
    return this.parties.search((q ?? "").trim().slice(0, 60), kind as PartyKind | undefined);
  }

  @TenantResource() @Can("parties", "create") @Post("parties") create(@Req() r: AuthedRequest, @Body() b: unknown) {
    const x = parse(PartySchema, b);
    // A vendor created without saying anything about terms gets the usual 30 days, not "Immediate": otherwise every bill is due the day it is entered.
    if (x.kinds.includes("vendor") && (b as { creditDays?: unknown } | null)?.creditDays === undefined) x.creditDays = 30;
    return this.parties.create(r.auth.teamId!, x, !!r.auth.ch);
  }

  @TenantResource() @Can("parties", "create") @Post("parties/import") @HttpCode(200)
  import(@Req() r: AuthedRequest, @Body() b: unknown, @Query("offset") offset?: string) { return this.parties.importRows(r.auth.teamId!, parse(PartyImportSchema, b).rows, Math.max(0, Number(offset) || 0), !!r.auth.ch); }

  @TenantResource() @Can("parties", "view") @Get("parties/summary")
  summary(@Query("kind") kind?: string) {
    if (!kind || !(PARTY_KINDS as readonly string[]).includes(kind)) throw new NotFoundException();
    return this.parties.summary(kind as PartyKind);
  }

  @TenantResource() @Can("parties", "view") @Get("parties/:partyId/items-bought") itemsBought(@Param("partyId", uuid) id: string) { return this.parties.itemsBought(id); }

  @TenantResource() @Can("parties", "view") @Get("parties/:partyId") get(@Param("partyId", uuid) id: string) { return this.parties.get(id); }
  @TenantResource() @Can("parties", "edit") @Patch("parties/:partyId") update(@Req() r: AuthedRequest, @Param("partyId", uuid) id: string, @Body() b: unknown) { return this.parties.update(id, parse(PartyPatchSchema, b) as never, r.auth.teamId!, !!r.auth.ch); }
  @TenantResource() @Can("parties", "view") @Get("parties/:partyId/places") places(@Param("partyId", uuid) id: string) { return this.parties.places(id); }
  @TenantResource() @Can("parties", "edit") @Post("parties/:partyId/places") addPlace(@Req() r: AuthedRequest, @Param("partyId", uuid) id: string, @Body() b: unknown) { return this.parties.addPlace(r.auth.teamId!, id, parse(PartyPlaceSchema, b)); }
  @TenantResource() @Can("parties", "edit") @Delete("parties/:partyId/places/:placeId") removePlace(@Param("partyId", uuid) id: string, @Param("placeId", uuid) pid: string) { return this.parties.removePlace(id, pid); }
  @TenantResource() @Can("parties", "delete") @Post("parties/:partyId/merge") @HttpCode(200) merge(@Param("partyId", uuid) id: string, @Body() b: unknown) { return this.parties.merge(id, parse(z.object({ intoId: z.string().uuid() }), b).intoId); }
  /** Copies of the phone app from before the Archive ask this before a delete: nothing stops one any more. */
  @TenantResource() @Can("parties", "delete") @Get("parties/:partyId/delete-check") deleteCheck() { return { blockers: [] }; }
  @TenantResource() @Can("parties", "delete") @Delete("parties/:partyId") @HttpCode(204) async remove(@Param("partyId", uuid) id: string) { await this.parties.remove(id); }

  @TenantResource() @Can("parties", "create") @Post("parties/:partyId/openings")
  addOpening(@Req() r: AuthedRequest, @Param("partyId", uuid) id: string, @Body() b: unknown) { return this.parties.addOpening(r.auth.teamId!, id, parse(OpeningSchema, b), !!r.auth.ch); }
  @TenantResource() @Can("parties", "delete") @Delete("openings/:openingId") @HttpCode(204) async removeOpening(@Param("openingId", uuid) id: string) { await this.parties.removeOpening(id); }

  @TenantResource() @Can("parties", "view") @Get("openings/summary") openingsSummary() { return this.parties.openingSummary(); }

  @TenantResource() @Can("reports", "view") @Get("reports/ageing")
  ageing(@Req() r: AuthedRequest, @Query("type") type = "receivable", @Query("book") book = "gst", @Query("asOf") asOf?: string, @Query("partyId") partyId?: string, @Query("agentId") agentId?: string) {
    if ((partyId && !uuidRe.test(partyId)) || (agentId && !uuidRe.test(agentId))) throw new NotFoundException();
    if ((type !== "receivable" && type !== "payable") || (book !== "gst" && book !== "ch") || (asOf && !date.test(asOf))) throw new NotFoundException();
    return this.parties.ageing(type, book, asOf ?? istToday(), !!r.auth.ch, { partyId, agentId });
  }

  @TenantResource() @Can("payments", "view") @Get("accounts") accounts(@Query("archived") a?: string) { return this.parties.accounts(a === "1"); }
  @TenantResource() @Can("payments", "create") @Post("accounts") createAccount(@Req() r: AuthedRequest, @Body() b: unknown) { return this.parties.createAccount(r.auth.teamId!, parse(AccountSchema, b), !!r.auth.ch); }
  @TenantResource() @Can("payments", "edit") @Patch("accounts/:accountId") updateAccount(@Param("accountId", uuid) id: string, @Body() b: unknown) { return this.parties.updateAccount(id, parse(AccountPatchSchema, b)); }
  @TenantResource() @Can("payments", "delete") @Delete("accounts/:accountId") @HttpCode(204) async removeAccount(@Param("accountId", uuid) id: string) { await this.parties.removeAccount(id); }
}
