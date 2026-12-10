import { Body, Controller, Delete, Get, HttpCode, NotFoundException, Param, ParseUUIDPipe, Patch, Post, Put, Req } from "@nestjs/common";
import { AcceptInviteSchema, CreateTeamSchema, InviteSchema, MemberPatchSchema } from "@dhagabook/shared";
import { z } from "zod";
import { TeamScoped, type AuthedRequest } from "../auth/auth.guard";
import { Can } from "../common/permissions";
import { TenantResource } from "../common/tenant-resource";
import { parse } from "../common/zod";
import { TeamsService } from "./teams.service";

const uuid = new ParseUUIDPipe();

@Controller()
@TeamScoped()
export class TeamsController {
  constructor(private readonly teams: TeamsService) {}

  @Post("teams") create(@Req() r: AuthedRequest, @Body() b: unknown) { return this.teams.create(r.auth, parse(CreateTeamSchema, b).name); }
  @Get("teams") list(@Req() r: AuthedRequest) { return this.teams.list(r.auth); }

  @TenantResource() @Get("teams/:id") get(@Req() r: AuthedRequest, @Param("id", uuid) id: string) { return this.teams.get(r.auth, id); }
  @TenantResource() @Get("teams/:id/books") books(@Req() r: AuthedRequest, @Param("id", uuid) id: string) { return this.teams.books(r.auth, id); }
  @TenantResource() @Put("teams/:id/books") async setBooks(@Req() r: AuthedRequest, @Param("id", uuid) id: string, @Body() b: unknown) { await this.teams.get(r.auth, id); /* 404 for a team that is not yours, before anything else */ return this.teams.setBooks(r.auth, id, parse(z.object({ chEnabled: z.boolean() }), b).chEnabled); }
  @TenantResource() @Post("teams/:id/switch") @HttpCode(200) switchTo(@Req() r: AuthedRequest, @Param("id", uuid) id: string) { return this.teams.switchTo(r.auth, id); }
  @TenantResource() @Get("teams/:id/members") members(@Req() r: AuthedRequest, @Param("id", uuid) id: string) { return this.teams.members(r.auth, id); }
  @TenantResource() @Get("teams/:id/invites") pendingInvites(@Req() r: AuthedRequest, @Param("id", uuid) id: string) { return this.teams.pendingInvites(r.auth, id); }
  @TenantResource() @Delete("teams/:id/invites/:inviteId") @HttpCode(204) async revokeInvite(@Req() r: AuthedRequest, @Param("id", uuid) id: string, @Param("inviteId", uuid) inviteId: string) { await this.teams.revokeInvite(r.auth, id, inviteId); }
  @TenantResource() @Post("teams/:id/invites") invite(@Req() r: AuthedRequest, @Param("id", uuid) id: string, @Body() b: unknown) {
    const x = parse(InviteSchema, b); return this.teams.invite(r.auth, id, x.email, x.role);
  }
  @TenantResource() @Can("team", "edit") @Patch("teams/:id/members/:userId") updateMember(@Req() r: AuthedRequest, @Param("id", uuid) id: string, @Param("userId", uuid) userId: string, @Body() b: unknown) {
    if (r.auth.teamId !== id) throw new NotFoundException("Team not found");
    return this.teams.updateMember(r.auth, userId, parse(MemberPatchSchema, b));
  }
  @TenantResource() @Delete("teams/:id/members/:userId") @HttpCode(204) async remove(@Req() r: AuthedRequest, @Param("id", uuid) id: string, @Param("userId", uuid) userId: string) {
    await this.teams.removeMember(r.auth, id, userId);
  }
  @TenantResource() @Post("teams/:id/leave") @HttpCode(204) async leave(@Req() r: AuthedRequest, @Param("id", uuid) id: string) { await this.teams.leave(r.auth, id); }

  @Post("invites/accept") @HttpCode(200) accept(@Req() r: AuthedRequest, @Body() b: unknown) { return this.teams.acceptInvite(r.auth, parse(AcceptInviteSchema, b).token); }
}
