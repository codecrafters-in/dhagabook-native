import { BadRequestException, Body, Controller, Get, HttpCode, HttpException, HttpStatus, NotFoundException, Param, ParseUUIDPipe, Post } from "@nestjs/common";
import { FloorDoneSchema, FloorPassSchema, PLAN_ENDED, ShopOpenSchema } from "@dhagabook/shared";
import { parse } from "../common/zod";
import { Db } from "../db/db.service";
import { ProductionService } from "./production.service";

const uuid = new ParseUUIDPipe();

/** The shop floor for workers, opened from a link: no account. Safe by an unguessable key, a PIN per person with a lock after wrong tries, and because it only ever answers with the work of the person whose PIN it was. */
@Controller("public/floor/:key")
export class FloorController {
  constructor(private readonly s: ProductionService, private readonly db: Db) {}

  private async inTeam<T>(key: string, fn: (teamId: string, userId: string) => Promise<T>, saves = false): Promise<T> {
    const l = await this.db.scoped({ "app.floor_key": key }, () => this.db.one<{ team: string; by: string }>("SELECT team_id AS team, created_by AS by FROM floor_links WHERE key = $1", [key]));
    if (!l) throw new NotFoundException("This link is not active");
    return this.db.scoped({ "app.team_id": l.team }, async () => { if (saves && (await this.db.planLocked())) throw new HttpException(PLAN_ENDED, HttpStatus.PAYMENT_REQUIRED); return fn(l.team, l.by); });
  }
  @Get() page(@Param("key") key: string) { return this.inTeam(key, () => this.s.floorPage()); }
  /** The wrong try is counted in the database, so the answer is turned into an error only after that is saved. */
  @Post("open") @HttpCode(200) async open(@Param("key") key: string, @Body() b: unknown) {
    const x = parse(ShopOpenSchema, b), out = await this.inTeam(key, () => this.s.openShop(x));
    if ("error" in out) throw new BadRequestException(out.error);
    return out;
  }
  @Post("work") @HttpCode(200) work(@Param("key") key: string, @Body() b: unknown) { const x = parse(FloorPassSchema, b); return this.inTeam(key, () => this.s.floorWork(x)); }
  @Post("files/:fileId") @HttpCode(200) file(@Param("key") key: string, @Param("fileId", uuid) id: string, @Body() b: unknown) { const x = parse(FloorPassSchema, b); return this.inTeam(key, () => this.s.floorFile(x, id)); }
  @Post("steps/:workId/read") @HttpCode(200) read(@Param("key") key: string, @Param("workId", uuid) id: string, @Body() b: unknown) { const x = parse(FloorPassSchema, b); return this.inTeam(key, () => this.s.floorRead(x, id)); }
  @Post("steps/:workId/start") @HttpCode(200) start(@Param("key") key: string, @Param("workId", uuid) id: string, @Body() b: unknown) { const x = parse(FloorPassSchema, b); return this.inTeam(key, (t, u) => this.s.floorStep(t, u, id, x, "start"), true); }
  @Post("steps/:workId/pause") @HttpCode(200) pause(@Param("key") key: string, @Param("workId", uuid) id: string, @Body() b: unknown) { const x = parse(FloorPassSchema, b); return this.inTeam(key, (t, u) => this.s.floorStep(t, u, id, x, "pause"), true); }
  @Post("steps/:workId/done") @HttpCode(200) done(@Param("key") key: string, @Param("workId", uuid) id: string, @Body() b: unknown) { const x = parse(FloorDoneSchema, b); return this.inTeam(key, (t, u) => this.s.floorStep(t, u, id, x, "done"), true); }
}
