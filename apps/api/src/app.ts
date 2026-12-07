import rateLimit from "@fastify/rate-limit";
import { HttpException, HttpStatus } from "@nestjs/common";
import { NestFactory } from "@nestjs/core";
import { FastifyAdapter, type NestFastifyApplication } from "@nestjs/platform-fastify";
import { AppModule } from "./app.module";
import { CONFIG, type AppConfig } from "./config";

export const fastifyAdapter = () => new FastifyAdapter({ trustProxy: process.env.TRUST_PROXY === "true" });

/** Plugins shared by the real app and the test app: stricter rate limit on /auth, looser elsewhere. */
export async function configureApp(app: NestFastifyApplication): Promise<void> {
  const cfg = app.get<AppConfig>(CONFIG);
  await app.register(rateLimit, {
    max: (req) => (req.url.startsWith("/auth") ? cfg.rateLimit.auth : cfg.rateLimit.other),
    timeWindow: cfg.rateLimit.windowMs,
    // Nest only maps HttpException to a status; a plain error from the plugin would become a 500.
    errorResponseBuilder: () => new HttpException("Too many requests. Slow down and try again shortly.", HttpStatus.TOO_MANY_REQUESTS),
    keyGenerator: (req) => `${req.ip}:${req.url.startsWith("/auth") ? "auth" : "api"}`,
  });
}

export async function createApp(): Promise<NestFastifyApplication> {
  const app = await NestFactory.create<NestFastifyApplication>(AppModule, fastifyAdapter(), { logger: ["error", "warn"] });
  await configureApp(app);
  return app;
}
