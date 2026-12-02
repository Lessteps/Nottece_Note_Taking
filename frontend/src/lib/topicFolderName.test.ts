import { expect, it } from "vitest";
import { topicFolderName } from "./topicFolderName";

it("mantiene el título legible fuera del nombre de carpeta y convierte caracteres incompatibles con Windows", () => {
  expect(topicFolderName("2.1.4.3 Variadic arguments with *args and **kwargs")).toBe("2.1.4.3 Variadic arguments with _args and __kwargs");
  expect(topicFolderName("CON")).toBe("_CON");
  expect(topicFolderName(".." )).toBe("");
});
