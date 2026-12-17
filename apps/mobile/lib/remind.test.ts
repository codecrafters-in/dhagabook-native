import { describe, expect, it, vi } from "vitest";

vi.mock("react-native", () => ({ Linking: { openURL: vi.fn() }, Share: { share: vi.fn() } }));
const { bulkReminderText } = await import("./remind");

describe("bulkReminderText", () => {
  it("adds up amounts per party", () => {
    const t = bulkReminderText([{ name: "Ravi", amount: 100 }, { name: "Ravi", amount: 50 }, { name: "Asha", amount: 1200 }]);
    expect(t).toContain("Ravi: ₹150");
    expect(t).toContain("Asha: ₹1,200");
  });
});
