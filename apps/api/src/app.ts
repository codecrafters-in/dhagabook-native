import { Readable } from "node:stream";
import rateLimit from "@fastify/rate-limit";
import { BadRequestException, HttpException, HttpStatus } from "@nestjs/common";
import { NestFactory } from "@nestjs/core";
import { FastifyAdapter, type NestFastifyApplication } from "@nestjs/platform-fastify";
import { AppModule } from "./app.module";
import { trustProxy } from "./common/env";
import { CONFIG, type AppConfig } from "./config";
import { Db } from "./db/db.service";

export const fastifyAdapter = () => new FastifyAdapter({ trustProxy: trustProxy(), bodyLimit: 4 * 1024 * 1024 });

/** The workers' shop floor page is open all day on many phones behind one address, so it gets the normal limit; its PIN check (/open) does not. */
const FLOOR = /^\/public\/floor\/[\w-]+(\/(work|files\/[\w-]+|steps\/[\w-]+\/(start|pause|done)))?(\?|$)/;
/** Sign-in style routes (login, signup, codes, reset) get the strict limit. /auth/me and /auth/refresh run on every page load, so they use the normal API limit. */
const strict = (url: string) => (url.startsWith("/auth") && !/^\/auth\/(me|refresh)(\?|$)/.test(url)) || (url.startsWith("/public") && !FLOOR.test(url));

/** Plugins shared by the real app and the test app: stricter rate limit on /auth, looser elsewhere. */
export async function configureApp(app: NestFastifyApplication): Promise<void> {
  const cfg = app.get<AppConfig>(CONFIG);
  await app.register(rateLimit, {
    max: (req) => (strict(req.url) ? cfg.rateLimit.auth : cfg.rateLimit.other),
    timeWindow: cfg.rateLimit.windowMs,
    // Nest only maps HttpException to a status; a plain error from the plugin would become a 500.
    errorResponseBuilder: () => new HttpException("Too many requests. Slow down and try again shortly.", HttpStatus.TOO_MANY_REQUESTS),
    keyGenerator: (req) => `${req.ip}:${strict(req.url) ? (req.url.startsWith("/public") ? "public" : "auth") : "api"}`,
  });
  // The in-memory limiter above is per server instance. Sign-in style routes are also counted in the database, so the limit holds across every instance.
  const db = app.get(Db);
  let swept = 0;
  app.getHttpAdapter().getInstance().addHook("onRequest", async (req, reply) => {
    if (!strict(req.url)) return;
    const bucket = Math.floor(Date.now() / cfg.rateLimit.windowMs), key = `${cfg.rateLimit.scope ?? ""}${req.ip}:${req.url.startsWith("/public") ? "public" : "auth"}`;
    try {
      const r = await db.pool.query<{ n: number }>("INSERT INTO rate_hits (key, bucket, n) VALUES ($1, $2, 1) ON CONFLICT (key, bucket) DO UPDATE SET n = rate_hits.n + 1 RETURNING n", [key, bucket]);
      if (Date.now() - swept > 600_000) { swept = Date.now(); void db.pool.query("DELETE FROM rate_hits WHERE bucket < $1", [bucket - 5]).catch(() => undefined); }
      if ((r.rows[0]?.n ?? 0) > cfg.rateLimit.auth) return reply.code(429).send({ statusCode: 429, message: "Too many requests. Slow down and try again shortly." });
    } catch { /* if the counter table is unreachable the in-memory limit still applies */ }
  });
  app.enableCors({ origin: allowedOrigins(), methods: ["GET", "POST", "PATCH", "PUT", "DELETE", "OPTIONS"], allowedHeaders: ["Authorization", "Content-Type", "Idempotency-Key"], maxAge: 600 });
  // The API only ever returns JSON: tell browsers not to sniff, frame, cache or run anything from it.
  app.getHttpAdapter().getInstance().addHook("onSend", async (req, reply, payload) => {
    reply.header("x-content-type-options", "nosniff").header("x-frame-options", "DENY").header("referrer-policy", "no-referrer")
      .header("content-security-policy", "default-src 'none'; frame-ancestors 'none'").header("strict-transport-security", "max-age=31536000; includeSubDomains")
      .header("cross-origin-resource-policy", "cross-origin").header("permissions-policy", "camera=(), microphone=(), geolocation=()");
    if (!req.url.startsWith("/images/") && !reply.hasHeader("cache-control")) reply.header("cache-control", "no-store");
    return payload;
  });
  // Meta signs the exact bytes it posts to the WhatsApp webhook, so keep them before they are parsed.
  app.getHttpAdapter().getInstance().addHook("preParsing", async (req, _reply, payload) => {
    if (req.method !== "POST" || !req.url.startsWith("/whatsapp/webhook/")) return payload;
    const chunks: Buffer[] = [];
    for await (const c of payload) chunks.push(Buffer.from(c as Buffer));
    const raw = Buffer.concat(chunks);
    (req as unknown as { rawBody?: Buffer }).rawBody = raw;
    return Readable.from(raw);
  });
  // A JSON content type with no body (a button press from a client that always sends the header) is an empty object, not an error.
  const fx = app.getHttpAdapter().getInstance();
  app.useBodyParser("application/json", { bodyLimit: 4 * 1024 * 1024 }, (_req, body, done) => {
    const text = body.toString();
    if (!text.trim()) return done(null, {});
    try { done(null, JSON.parse(text, (k, v) => (k === "__proto__" ? undefined : v))); } catch { done(new BadRequestException("Body is not valid JSON"), undefined); }
  });
  fx.addContentTypeParser(/^image\/(jpeg|png|webp)$/, { parseAs: "buffer", bodyLimit: MAX_IMAGE_BYTES }, (_req, body, done) => done(null, body));
}

/** Product photos arrive as a raw image body (the browser shrinks them first; Vercel caps request bodies at 4.5 MB). */
const MAX_IMAGE_BYTES = 4_500_000;

/** Browsers on other origins (the web app) may call the API only from WEB_ORIGINS (comma separated). */
export function allowedOrigins(env: NodeJS.ProcessEnv = process.env): string[] {
  return (env.WEB_ORIGINS ?? "http://localhost:3000").split(",").map((o) => o.trim()).filter(Boolean);
}

export async function createApp(): Promise<NestFastifyApplication> {
  const app = await NestFactory.create<NestFastifyApplication>(AppModule, fastifyAdapter(), { logger: ["error", "warn"] });
  await configureApp(app);
  return app;
}
