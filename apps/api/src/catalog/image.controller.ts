import { Controller, Get, Inject, NotFoundException, Param, ParseUUIDPipe, Query, Res } from "@nestjs/common";
import type { FastifyReply } from "fastify";
import { CONFIG, type AppConfig } from "../config";
import { verifyImage } from "./images";
import { ProductsService } from "./products.service";

/** Public image bytes. The link carries a signature, the id never changes, so browsers and CDNs may keep it for a year. */
@Controller("img")
export class ImageController {
  constructor(private readonly products: ProductsService, @Inject(CONFIG) private readonly cfg: AppConfig) {}

  @Get(":id/:size")
  async get(@Param("id", new ParseUUIDPipe()) id: string, @Param("size") size: string, @Query("s") sig: string | undefined, @Res() reply: FastifyReply) {
    if ((size !== "large" && size !== "thumb") || !verifyImage(this.cfg.jwtSecret, id, sig)) throw new NotFoundException();
    const bytes = await this.products.readImage(id, size);
    if (!bytes) throw new NotFoundException();
    return reply.header("Cache-Control", "public, max-age=31536000, immutable").header("Content-Type", "image/webp").header("X-Content-Type-Options", "nosniff").send(bytes);
  }
}
