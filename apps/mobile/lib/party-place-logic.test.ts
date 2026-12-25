import { describe, expect, it } from "vitest";
import type { PartyPlace } from "@dhagabook/shared";
import { fromPlace, isBlank, newPlace, nextLabel, placesProblem, placeText, syncPlaces, type PlaceRow } from "./party-place-logic";

const saved = (id: string, address: string): PartyPlace => ({ id, kind: "address", label: "Shop", contactName: "", phone: "", address, city: "Surat", pincode: "" });
describe("extra addresses and contacts", () => {
  it("names the next one", () => { const a = [newPlace("address", "Shop")]; expect(nextLabel(a, "Shop")).toBe("Shop 2"); expect(nextLabel(a, "Godown")).toBe("Godown"); expect(nextLabel(a, "")).toBe(""); });
  it("ignores an empty box and explains a half filled one", () => {
    expect(isBlank(newPlace("address", "Shop"))).toBe(true);
    expect(placesProblem([newPlace("contact")])).toBe("");
    expect(placesProblem([{ ...newPlace("address", "Shop"), pincode: "395002" }])).toMatch(/address for Shop/);
    expect(placesProblem([{ ...newPlace("contact"), contactName: "Ravi", phone: "123" }])).toMatch(/Ravi should have at least 10/);
    expect(placeText({ address: "Ring Road", city: "Surat", pincode: "" })).toBe("Ring Road, Surat");
  });
  it("saves new and changed ones, deletes the old, and a retry does not save twice", async () => {
    let db = [saved("a", "Old"), saved("b", "Gone")], made = 0, fail = true;
    const api = { list: async () => db, add: async (b: object) => { db = [...db, { ...saved(`n${++made}`, ""), ...b }]; return db; }, remove: async (id: string) => { if (fail) { fail = false; throw new Error("offline"); } db = db.filter((x) => x.id !== id); } };
    let rows: PlaceRow[] = [{ ...fromPlace(saved("a", "New")), dirty: true }, { ...newPlace("address", "Godown"), address: "GIDC" }, newPlace("contact")], gone = ["b"];
    const step = (r: PlaceRow[], g: string[]) => { rows = r; gone = g; };
    await expect(syncPlaces(api, rows, gone, step)).rejects.toThrow("offline");
    await syncPlaces(api, rows, gone, step);
    expect(db.map((x) => x.address).sort()).toEqual(["GIDC", "New"]);
    expect(made).toBe(2);
    expect(gone).toEqual([]);
  });
});
