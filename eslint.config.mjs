import js from "@eslint/js";
import tseslint from "typescript-eslint";
import globals from "globals";

export default tseslint.config(
  { ignores: ["**/dist/**", "**/.next/**", "**/.expo/**", "**/node_modules/**", "**/coverage/**", "**/next-env.d.ts"] },
  js.configs.recommended,
  ...tseslint.configs.recommended,
  { languageOptions: { globals: { ...globals.node, ...globals.browser } } },
  {
    rules: {
      "@typescript-eslint/no-unused-vars": ["error", { argsIgnorePattern: "^_" }],
      "@typescript-eslint/no-explicit-any": "error",
      "no-console": ["warn", { allow: ["warn", "error"] }],
    },
  },
  { files: ["e2e/k6/**/*.js"], languageOptions: { globals: { __ENV: "readonly", __VU: "readonly" } } },
  // Nest relies on emitted decorator metadata, which needs value imports in constructors.
  { files: ["apps/api/**/*.ts"], rules: { "@typescript-eslint/consistent-type-imports": "off" } },
  { files: ["**/*.config.{js,mjs,ts}", "apps/mobile/metro.config.js", "apps/api/api/*.js"], languageOptions: { globals: globals.node }, rules: { "@typescript-eslint/no-require-imports": "off" } },
);
