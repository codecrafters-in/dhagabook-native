import { BadRequestException, Body, Controller, Delete, Get, HttpCode, NotFoundException, Param, ParseUUIDPipe, Patch, Post, Put, Query, Req } from "@nestjs/common";
import { CompanySchema, MASTER_KINDS, MASTER_SCHEMAS, NumberingPatchSchema, PREF_SCHEMAS, TeamRoleSchema, UserInviteSchema, type MasterKind, type PrefSection } from "@dhagabook/shared";
import { TeamScoped, type AuthedRequest } from "../auth/auth.guard";
import { Can, RequireCh } from "../common/permissions";
import { TenantResource } from "../common/tenant-resource";
import { parse } from "../common/zod";
import { CompanyService } from "./company.service";
import { BackupService } from "./backup.service";
import { MastersService } from "./masters.service";
import { RolesService } from "./roles.service";
import { UsersService } from "./users.service";

const uuid = new ParseUUIDPipe();
function kindOf(k: string): MasterKind {
  if (!(MASTER_KINDS as readonly string[]).includes(k)) throw new NotFoundException();
  return k as MasterKind;
}

function prefOf(k: string): PrefSection {
  if (!(k in PREF_SCHEMAS)) throw new NotFoundException();
  return k as PrefSection;
}

/** Every route here lives under /teams/:tid and only works for the active team (checked in TenantInterceptor). */
@Controller("teams/:tid")
@TeamScoped()
export class SettingsController {
  constructor(private readonly masters: MastersService, private readonly company: CompanyService, private readonly users: UsersService, private readonly roles: RolesService, private readonly backup: BackupService) {}

  /** Download everything the team has entered as one JSON file. Owner only: it holds every customer, vendor and amount. */
  @TenantResource() @Can("team", "edit") @Get("backup")
  fullBackup(@Req() r: AuthedRequest) { return this.backup.build(r.auth.teamId!); }

  @TenantResource() @Can("masters", "view") @Get("masters/:kind/usage")
  usage(@Param("kind") kind: string) { return this.masters.usage(kindOf(kind)); }

  @TenantResource() @Can("masters", "view") @Get("masters/:kind")
  list(@Param("kind") kind: string, @Query("archived") archived?: string) { return this.masters.list(kindOf(kind), archived === "1"); }

  @TenantResource() @Can("masters", "create") @Post("masters/:kind")
  create(@Req() r: AuthedRequest, @Param("kind") kind: string, @Body() b: unknown) {
    const k = kindOf(kind);
    return this.masters.create(k, r.auth.teamId!, parse(MASTER_SCHEMAS[k], b));
  }

  @TenantResource() @Can("masters", "edit") @Patch("masters/:kind/:itemId")
  update(@Param("kind") kind: string, @Param("itemId", uuid) id: string, @Body() b: unknown) {
    const k = kindOf(kind);
    const body = parse(MASTER_SCHEMAS[k].partial(), b);
    if (!Object.keys(body).length) throw new BadRequestException("Nothing to change");
    return this.masters.update(k, id, body);
  }

  @TenantResource() @Can("masters", "delete") @Delete("masters/:kind/:itemId") @HttpCode(204)
  async remove(@Param("kind") kind: string, @Param("itemId", uuid) id: string) { await this.masters.remove(kindOf(kind), id); }

  @TenantResource() @Can("settings", "view") @Get("company") getCompany() { return this.company.get(); }
  @TenantResource() @Can("settings", "edit") @Put("company")
  putCompany(@Req() r: AuthedRequest, @Body() b: unknown) {
    const c = parse(CompanySchema, b);
    if (!c.legalName) throw new BadRequestException("Enter the business name: it is printed on every bill");
    return this.company.put(r.auth.teamId!, c);
  }

  /** What a printed document needs: company details and the print look (logo, UPI QR, footer note, paper). Anyone who can see sales may read it, so a salesman's prints carry the company too. */
  @Can("sales", "view") @Get("print-profile")
  async printProfile() { return { company: await this.company.forPrint(), branding: await this.company.pref("branding"), eway: await this.company.pref("eway") }; }

  /** How far the owner is with the first steps: whether anything exists yet, for the checklist on Home. */
  @Can("settings", "view") @Get("getting-started")
  gettingStarted() { return this.company.started(); }

  /** CH (cash book) numbering. Without the CH right this route looks like it does not exist (404). */
  @TenantResource() @RequireCh() @Get("ch/numbering") async chNumbering() { return (await this.company.series()).filter((s) => s.book === "ch"); }

  @TenantResource() @Can("settings", "view") @Get("numbering") numbering() { return this.company.series(); }
  @TenantResource() @Can("settings", "edit") @Patch("numbering/:itemId")
  async patchNumbering(@Param("itemId", uuid) id: string, @Body() b: unknown) {
    const s = await this.company.patchSeries(id, parse(NumberingPatchSchema, b));
    if (!s) throw new NotFoundException();
    return s;
  }

  /** Preference blocks of the Settings screens (branding, whatsapp, ...). Anything not saved yet comes back as the design's default. */
  /** Which optional menu parts are on. Everyone on the team may read it (the menu needs it); only settings editors change it. */
  @TenantResource() @Get("modules") modules() { return this.company.pref("modules"); }
  @TenantResource() @Can("settings", "view") @Get("prefs/:section")
  getPref(@Param("section") section: string) { return this.company.pref(prefOf(section)); }
  @TenantResource() @Can("settings", "edit") @Put("prefs/:section")
  putPref(@Req() r: AuthedRequest, @Param("section") section: string, @Body() b: unknown) {
    const k = prefOf(section);
    return this.company.putPref(r.auth.teamId!, k, parse(PREF_SCHEMAS[k], b) as never);
  }

  // Roles the company makes itself. Everyone who can be shown a role may read them; the owner and managers make them, and only the owner changes one that someone has.
  @TenantResource() @Can("masters", "view") @Get("roles") listRoles() { return this.roles.list(); }
  @TenantResource() @Can("team", "create") @Post("roles") addRole(@Req() r: AuthedRequest, @Body() b: unknown) { return this.roles.add(r.auth.userId, parse(TeamRoleSchema, b)); }
  @TenantResource() @Can("team", "create") @Put("roles/:roleId") changeRole(@Req() r: AuthedRequest, @Param("roleId", uuid) id: string, @Body() b: unknown) { return this.roles.change(r.auth.role === "owner", id, parse(TeamRoleSchema, b)); }
  @TenantResource() @Can("team", "create") @Delete("roles/:roleId") @HttpCode(204) async removeRole(@Param("roleId", uuid) id: string) { await this.roles.remove(id); }

  @TenantResource() @Can("team", "view") @Get("users") listUsers() { return this.users.list(); }
  @TenantResource() @Can("team", "create") @Post("users")
  inviteUser(@Req() r: AuthedRequest, @Body() b: unknown) { return this.users.invite(r.auth, r.auth.teamId!, parse(UserInviteSchema, b)); }
}
