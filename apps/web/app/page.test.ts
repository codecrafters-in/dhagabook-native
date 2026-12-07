import { expect, it } from "vitest";
import { cssVariables, tokens } from "@dhagabook/ui";
it("web can import the ui package", () => {
  expect(tokens.color.primary).toBe("#0B6B52");
  expect(cssVariables).toContain("--font-family");
});
