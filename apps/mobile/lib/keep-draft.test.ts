import { beforeEach, describe, expect, it, vi } from "vitest";

const { post, put } = vi.hoisted(() => ({ post: vi.fn(), put: vi.fn() }));
vi.mock("./client", () => ({ api: { post, put } }));
import { addLine, getCart, patchCart, resetCart, setParty } from "./cart";
import { cartSig, keepCart, leaving } from "./keep-draft";

const item = { variantId: "v1", label: "Poplin", taxPct: 5 };
const fill = () => { resetCart("invoice"); setParty({ id: "p1", name: "Asha" }); addLine(item, 2, 100); };
beforeEach(() => { post.mockReset().mockResolvedValue({}); put.mockReset().mockResolvedValue({}); fill(); });

describe("leaving a bill without saving", () => {
  it("keeps a bill with a customer and items as a draft, and the next one starts empty", async () => {
    await keepCart("");
    expect(post).toHaveBeenCalledWith("/sales/drafts", expect.objectContaining({ partyId: "p1", kind: "invoice", lines: [expect.objectContaining({ variantId: "v1", qty: 2 })] }));
    expect(getCart().lines).toEqual([]);
  });
  it("holds what cannot be a draft: an estimate, or a bill with no customer", async () => {
    patchCart({ kind: "quotation" }); await keepCart(""); expect(getCart().lines).toHaveLength(1);
    fill(); setParty(null); await keepCart(""); expect(getCart().lines).toHaveLength(1);
    expect(post).not.toHaveBeenCalled();
  });
  it("does not make a draft of something only looked at", () => {
    const opened = cartSig(getCart());
    patchCart({ godownId: "g1" }); // filled in by the screen
    expect(leaving(getCart(), opened)).toBe("drop");
    addLine(item, 3, 100); expect(leaving(getCart(), opened)).toBe("save");
    patchCart({ editId: "d1" }); expect(leaving(getCart(), opened)).toBe("drop");
  });
  it("updates a draft that was opened, and keeps the bill on the phone when the server cannot be reached", async () => {
    patchCart({ draftId: "dr1" }); await keepCart("older"); expect(put).toHaveBeenCalledWith("/sales/drafts/dr1", expect.anything());
    fill(); post.mockRejectedValue(new Error("offline")); await keepCart(""); expect(getCart().lines).toHaveLength(1);
  });
});
