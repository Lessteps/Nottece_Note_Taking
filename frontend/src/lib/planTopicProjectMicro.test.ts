import { expect, it } from "vitest";
import { templateProject } from "./planTopicProject";

it("propone prácticas relacionadas con el tema, también antes de saber imprimir texto", () => {
  const env = templateProject("language", "micro", "Python virtual environments with venv", "Python");
  expect(env.description).toContain("entorno");
  expect(env.title).not.toContain("Imprime");
  const imports = templateProject("language", "micro", "Modules and the import statement", "Python");
  expect(imports.description).toContain("estructura");
  expect(imports.description).not.toContain("nombre de tres maneras");
});
