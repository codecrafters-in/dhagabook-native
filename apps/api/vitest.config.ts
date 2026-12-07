import swc from "unplugin-swc";
import { defineConfig } from "vitest/config";
// SWC keeps Nest's decorator metadata, which esbuild drops. Integration tests (need Docker) run via test:int.
export default defineConfig({ plugins: [swc.vite()], test: { include: ["src/**/*.test.ts"], exclude: ["**/*.int.test.ts", "**/node_modules/**"] } });
