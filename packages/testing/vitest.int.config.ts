import { defineConfig } from "vitest/config";
// Integration tests start real containers (Docker required). One at a time keeps CI memory low.
export default defineConfig({ test: { include: ["src/**/*.int.test.ts"], testTimeout: 120_000, hookTimeout: 180_000, fileParallelism: false } });
