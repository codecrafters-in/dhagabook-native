export interface AppConfig {
  databaseUrl: string;
  jwtSecret: string;
  accessTtlSeconds: number;
  refreshTtlDays: number;
  rateLimit: { auth: number; other: number; windowMs: number; /** Keeps the shared counters of separate test apps apart. */ scope?: string };
}

export function loadConfig(env: NodeJS.ProcessEnv = process.env): AppConfig {
  const need = (k: string) => {
    const v = env[k];
    if (!v) throw new Error(`${k} is required`);
    return v;
  };
  const jwtSecret = need("JWT_SECRET");
  if (jwtSecret.length < 32) throw new Error("JWT_SECRET must be at least 32 characters");
  return {
    databaseUrl: need("DATABASE_URL"),
    jwtSecret,
    accessTtlSeconds: Number(env.ACCESS_TTL_SECONDS ?? 900),
    refreshTtlDays: Number(env.REFRESH_TTL_DAYS ?? 30),
    rateLimit: { auth: Number(env.RATE_LIMIT_AUTH ?? 20), other: Number(env.RATE_LIMIT_OTHER ?? 600), windowMs: 60_000 },
  };
}
export const CONFIG = Symbol("CONFIG");
