import { expect, it } from "vitest";
import { resolveRelative } from "./ReadView";

it("resuelve rutas Markdown codificadas con espacios, ampersands y paréntesis dentro de la vault", () => {
  expect(resolveRelative("Programación/22 Software Engineering/00 SDD deliverable index.md", "SDD%20references/Phase/API%20%26%20Contracts%20%28OpenAPI%29.md"))
    .toBe("Programación/22 Software Engineering/SDD references/Phase/API & Contracts (OpenAPI).md");
});

it("no falla ante una codificación incompleta", () => {
  expect(resolveRelative("Programación/note.md", "bad%2.md")).toBe("Programación/bad%2.md");
});
