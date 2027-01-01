import { describe, expect, it } from "vitest";
import { todoOf, tripProblem, type Trip } from "./eway-steps";

const id = "00000000-0000-4000-8000-000000000001";

describe("todoOf", () => {
  it("lets a missing pincode be typed there", () => {
    expect(todoOf({ t: "Bill to Raj Fabrics: pincode is required and should be 6 digits.", href: `/app/parties/${id}/edit` })).toMatchObject({ step: "places", text: "Raj Fabrics: the 6-digit pincode is missing.", pin: true, fix: { party: id } });
    expect(todoOf({ t: "Bill from Aura: pincode is required and should be 6 digits.", href: "/app/settings/company" })).toMatchObject({ text: "Your company: the 6-digit pincode is missing.", pin: true, fix: { company: true } });
    // the delivery address is on this form, not on a party
    expect(todoOf({ t: "Ship to address: pincode is required and should be 6 digits." })).toMatchObject({ text: "Delivery place: the 6-digit pincode is missing.", pin: false });
  });
  it("sends an HSN problem to the product", () => {
    expect(todoOf({ t: "HSN code is not set in item Kurta.", href: `/app/products/${id}` })).toMatchObject({ step: "goods", text: "Kurta: the HSN code is missing.", fix: { product: id } });
    expect(todoOf({ t: "Invalid HSN code (52) in item Kurta: it has 4, 6 or 8 digits.", href: "/app/products" })).toMatchObject({ step: "goods", fix: { products: true } });
  });
  it("puts vehicle, transporter and distance under transport", () => {
    for (const t of ["Enter a vehicle number, a transporter doc no, or choose a transporter.", "Transporter VRL does not have a valid GST number.", "Set a valid distance when the dispatch and delivery pincodes are the same.", "RR no is required for rail transport."]) expect(todoOf({ t }).step).toBe("transport");
  });
  it("keeps the words of anything it does not know", () => expect(todoOf({ t: "Something new." })).toMatchObject({ step: "goods", text: "Something new." }));
});

describe("tripProblem", () => {
  const f: Trip = { mode: "road", vehicleNo: "", transporterId: "", distance: "", docNo: "", docDate: "" };
  it("needs a vehicle or a transporter by road", () => {
    expect(tripProblem(f)).toMatch(/vehicle number, or choose/);
    expect(tripProblem({ ...f, vehicleNo: "GJ05AB1234" })).toBeNull();
    expect(tripProblem({ ...f, transporterId: id })).toBeNull();
  });
  it("checks the number and the distance", () => {
    expect(tripProblem({ ...f, vehicleNo: "ABC" })).toMatch(/GJ05AB1234/);
    expect(tripProblem({ ...f, vehicleNo: "GJ05AB1234", distance: "5000" })).toMatch(/4000/);
  });
  it("needs the paper's number and date by rail, air and ship", () => {
    expect(tripProblem({ ...f, mode: "rail" })).toBe("Write the RR no.");
    expect(tripProblem({ ...f, mode: "air", docNo: "1" })).toMatch(/date/);
    expect(tripProblem({ ...f, mode: "air", docNo: "1", docDate: "2026-12-31" })).toBeNull();
  });
});
