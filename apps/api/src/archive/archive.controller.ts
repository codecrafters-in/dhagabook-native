import { Controller, Delete, Get, HttpCode, Param, ParseUUIDPipe, Post, Query, Req } from "@nestjs/common";
import { TeamScoped, type AuthedRequest } from "../auth/auth.guard";
import { TenantResource } from "../common/tenant-resource";
import { ArchiveService } from "./archive.service";

const uuid = new ParseUUIDPipe();
const who = (r: AuthedRequest) => ({ teamId: r.auth.teamId!, userId: r.auth.userId, role: r.auth.role ?? null });

/** Everything that was deleted or put away. Each kind follows the right of its own module, so the check is in the service. */
@Controller("teams/:tid")
@TeamScoped()
export class ArchiveController {
  constructor(private readonly s: ArchiveService) {}
  @TenantResource() @Get("archive") list(@Req() r: AuthedRequest, @Query("q") q?: string, @Query("kind") kind?: string) { return this.s.list(who(r), { q: q?.trim().slice(0, 60) || undefined, kind: kind?.slice(0, 200) || undefined }); }
  @TenantResource() @Post("archive/:kind/:archiveId") @HttpCode(204) async put(@Req() r: AuthedRequest, @Param("kind") kind: string, @Param("archiveId", uuid) id: string) { await this.s.put(who(r), kind, id); }
  @TenantResource() @Post("archive/:kind/:archiveId/restore") @HttpCode(204) async restore(@Req() r: AuthedRequest, @Param("kind") kind: string, @Param("archiveId", uuid) id: string) { await this.s.restore(who(r), kind, id); }
  @TenantResource() @Delete("archive/:kind/:archiveId") @HttpCode(204) async remove(@Req() r: AuthedRequest, @Param("kind") kind: string, @Param("archiveId", uuid) id: string) { await this.s.remove(who(r), kind, id); }
}
