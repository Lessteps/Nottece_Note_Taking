// What the person must not eat. Alimentación keeps it; every assistant that may talk about food reads it here.

import type { NutriProfile } from "../lib/nutritionTypes.js";

/** Free text and list together, without repeats; "" when there is nothing registered. */
export function foodRestrictions(profile: Pick<NutriProfile, "dietary_restrictions" | "allergies"> | undefined): string {
  const same = (s: string) => s.trim().toLowerCase();
  const text = profile?.dietary_restrictions?.trim() ?? "";
  const all = [...(text.toLowerCase() === "ninguno" ? [] : [text]), ...(profile?.allergies ?? [])].map((s) => s.trim()).filter(Boolean);
  // Whole items only: «ajo» is not a repeat of «Comer bajo en grasas».
  return all.filter((s, i) => !all.slice(0, i).some((before) => before.split(/[,;\n]/).some((item) => same(item) === same(s)))).join(", ");
}
