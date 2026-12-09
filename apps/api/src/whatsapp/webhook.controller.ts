import { Body, Controller, Get, Headers, HttpCode, Param, ParseUUIDPipe, Post, Query, Req, Res } from "@nestjs/common";
import type { FastifyReply, FastifyRequest } from "fastify";
import { WhatsappWebhookService, type Hook } from "./webhook.service";

/** Public: Meta calls these. Safety comes from the verify token (GET) and the signature of the body (POST). */
@Controller("whatsapp/webhook")
export class WhatsappWebhookController {
  constructor(private readonly hook: WhatsappWebhookService) {}

  @Get(":teamId")
  async verify(@Param("teamId", new ParseUUIDPipe()) teamId: string, @Query("hub.mode") mode: string | undefined, @Query("hub.verify_token") token: string | undefined, @Query("hub.challenge") challenge: string | undefined, @Res() reply: FastifyReply) {
    return reply.type("text/plain").send(await this.hook.verify(teamId, mode, token, challenge));
  }

  @Post(":teamId") @HttpCode(200)
  async receive(@Param("teamId", new ParseUUIDPipe()) teamId: string, @Headers("x-hub-signature-256") sig: string | undefined, @Req() req: FastifyRequest & { rawBody?: Buffer }, @Body() body: Hook) {
    await this.hook.receive(teamId, req.rawBody, sig, body);
    return { ok: true };
  }
}
