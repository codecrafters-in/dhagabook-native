import { BadRequestException, Body, Controller, Delete, ForbiddenException, Get, HttpCode, NotFoundException, Param, ParseUUIDPipe, Post, Query, Req } from "@nestjs/common";
import { z } from "zod";
import { can, type Module } from "@dhagabook/shared";
import { TeamScoped, type AuthedRequest } from "../auth/auth.guard";
import { TenantResource } from "../common/tenant-resource";
import { ArchiveService } from "../archive/archive.service";
import { Db } from "../db/db.service";

const KINDS = ["sales_doc", "party", "expense", "employee", "payment", "purchase_order", "step"] as const;
const MODULE_OF: Record<(typeof KINDS)[number], Module> = { sales_doc: "sales", party: "parties", expense: "payments", employee: "hr", payment: "payments", purchase_order: "purchase", step: "production" };
const MAX_BYTES = 2 * 1024 * 1024, MAX_FILES = 5;
const MIMES = ["image/jpeg", "image/png", "image/webp", "application/pdf"];
const uuid = new ParseUUIDPipe();
const Target = z.object({ kind: z.enum(KINDS), entityId: z.string().uuid() });
const FileBody = Target.extend({ name: z.string().trim().min(1).max(120), mime: z.enum(MIMES as [string, ...string[]]), data: z.string().min(1).max(3_000_000) });
const NoteBody = Target.extend({ body: z.string().trim().min(1, "Write the note").max(1000) });
interface AttachmentRow { id: string; name: string; mime: string; size: number; at: string; who: string | null }
interface NoteRow { id: string; body: string; at: string; who: string | null }

@Controller("teams/:tid")
@TeamScoped()
export class AttachmentsController {
  constructor(private readonly db: Db, private readonly archive: ArchiveService) {}
  private need(r: AuthedRequest, kind: (typeof KINDS)[number], action: "view" | "edit") {
    if (!can(r.auth.role, MODULE_OF[kind], action)) throw new ForbiddenException("You do not have permission to do this");
  }
  private target(q: unknown) { const p = Target.safeParse(q); if (!p.success) throw new BadRequestException("Unknown record"); return p.data; }

  @TenantResource() @Get("attachments") async list(@Req() r: AuthedRequest, @Query() q: unknown) {
    const t = this.target(q); this.need(r, t.kind, "view");
    const files = await this.db.q<AttachmentRow>(`SELECT a.id, a.name, a.mime, a.size, to_char(a.created_at AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS"Z"') AS at, (SELECT u.email FROM users u WHERE u.id = a.created_by) AS who FROM attachments a WHERE a.kind = $1 AND a.entity_id = $2 ORDER BY a.created_at`, [t.kind, t.entityId]);
    const notes = await this.db.q<NoteRow>(`SELECT n.id, n.body, to_char(n.created_at AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS"Z"') AS at, (SELECT u.email FROM users u WHERE u.id = n.created_by) AS who FROM record_notes n WHERE n.kind = $1 AND n.entity_id = $2 ORDER BY n.created_at`, [t.kind, t.entityId]);
    return { files, notes };
  }
  @TenantResource() @Get("attachments/counts") async counts(@Req() r: AuthedRequest, @Query("kind") kind?: string) {
    const k = Target.shape.kind.safeParse(kind); if (!k.success) throw new BadRequestException("Unknown record");
    this.need(r, k.data, "view");
    const rows = await this.db.q<{ id: string; n: number }>(`SELECT entity_id AS id, count(*)::int AS n FROM attachments WHERE kind = $1 GROUP BY entity_id`, [k.data]);
    return Object.fromEntries(rows.map((x) => [x.id, x.n]));
  }
  @TenantResource() @Post("attachments") async add(@Req() r: AuthedRequest, @Body() b: unknown) {
    const p = FileBody.safeParse(b); if (!p.success) throw new BadRequestException("Attach a photo or PDF up to 2 MB");
    this.need(r, p.data.kind, "edit");
    const bytes = Buffer.from(p.data.data, "base64");
    if (bytes.length === 0 || bytes.length > MAX_BYTES) throw new BadRequestException("The file must be 2 MB or smaller");
    const n = await this.db.one<{ n: number }>("SELECT count(*)::int AS n FROM attachments WHERE kind = $1 AND entity_id = $2", [p.data.kind, p.data.entityId]);
    if ((n?.n ?? 0) >= MAX_FILES) throw new BadRequestException(`At most ${MAX_FILES} files on one record`);
    const row = await this.db.one<{ id: string }>("INSERT INTO attachments (team_id, kind, entity_id, name, mime, size, data, created_by) VALUES ($1,$2,$3,$4,$5,$6,$7,$8) RETURNING id", [r.auth.teamId, p.data.kind, p.data.entityId, p.data.name, p.data.mime, bytes.length, bytes, r.auth.userId]);
    return { id: row!.id };
  }
  @TenantResource() @Get("attachments/:id/file") async file(@Req() r: AuthedRequest, @Param("id", uuid) id: string) {
    const a = await this.db.one<{ kind: (typeof KINDS)[number]; name: string; mime: string; data: Buffer }>("SELECT kind, name, mime, data FROM attachments WHERE id = $1", [id]);
    if (!a) throw new NotFoundException();
    this.need(r, a.kind, "view");
    return { name: a.name, mime: a.mime, data: a.data.toString("base64") };
  }
  @TenantResource() @Delete("attachments/:id") @HttpCode(204) async remove(@Req() r: AuthedRequest, @Param("id", uuid) id: string) {
    const a = await this.db.one<{ kind: (typeof KINDS)[number]; name: string }>("SELECT kind, name FROM attachments WHERE id = $1", [id]);
    if (!a) throw new NotFoundException();
    this.need(r, a.kind, "edit");
    await this.archive.keep("file", "attachments", id, MODULE_OF[a.kind], a.name);
    await this.db.q("DELETE FROM attachments WHERE id = $1", [id]);
  }
  @TenantResource() @Post("record-notes") async addNote(@Req() r: AuthedRequest, @Body() b: unknown) {
    const p = NoteBody.safeParse(b); if (!p.success) throw new BadRequestException(p.error.issues[0]?.message ?? "Write the note");
    this.need(r, p.data.kind, "edit");
    await this.db.q("INSERT INTO record_notes (team_id, kind, entity_id, body, created_by) VALUES ($1,$2,$3,$4,$5)", [r.auth.teamId, p.data.kind, p.data.entityId, p.data.body, r.auth.userId]);
    return { ok: true };
  }
  @TenantResource() @Delete("record-notes/:id") @HttpCode(204) async removeNote(@Req() r: AuthedRequest, @Param("id", uuid) id: string) {
    const a = await this.db.one<{ kind: (typeof KINDS)[number]; name: string }>("SELECT kind, body AS name FROM record_notes WHERE id = $1", [id]);
    if (!a) throw new NotFoundException();
    this.need(r, a.kind, "edit");
    await this.archive.keep("note", "record_notes", id, MODULE_OF[a.kind], a.name);
    await this.db.q("DELETE FROM record_notes WHERE id = $1", [id]);
  }
}
