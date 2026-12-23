import { describe, expect, it } from "vitest";
import { foodRestrictions } from "./foodRestrictions";

const of = (dietary_restrictions: string, allergies: string[] = []) => foodRestrictions({ dietary_restrictions, allergies });

describe("food restrictions", () => {
  it("joins the free text and the list, without repeats", () => {
    expect(of("Maní, lactosa", ["maní", "Huevo"])).toBe("Maní, lactosa, Huevo");
    expect(of("Ninguno", ["Huevo"])).toBe("Huevo");
    expect(of("ninguno")).toBe("");
    expect(foodRestrictions(undefined)).toBe("");
  });

  it("never drops an allergy because its letters are inside another word", () => {
    expect(of("Comer bajo en grasas", ["ajo"])).toBe("Comer bajo en grasas, ajo");
    expect(of("", ["leche de coco", "coco"])).toBe("leche de coco, coco");
  });
});
