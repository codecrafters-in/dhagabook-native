import swc from "unplugin-swc";
import { defineConfig } from "vitest/config";
// SWC keeps Nest's decorator metadata, which esbuild drops.
export default defineConfig({ plugins: [swc.vite()], test: { include: ["src/**/*.test.ts"] } });
