// @vitest-environment jsdom
import { beforeEach, expect, it } from "vitest";
import { nextInPracticeSession, nextInTopic, rememberPracticeSession } from "./practiceNavigation";
beforeEach(() => sessionStorage.clear());
it("mantiene el orden de la sesión y no cruza vaults ni continúa después del último", () => {
  rememberPracticeSession("vault", [{ path: "c" }, { path: "a" }, { path: "b" }]);
  expect(nextInPracticeSession("vault", "c")).toBe("a");
  expect(nextInPracticeSession("vault", "b")).toBe("");
  expect(nextInPracticeSession("otro", "c")).toBeNull();
  expect(nextInPracticeSession("vault", "x")).toBeNull();
});
it("selecciona el siguiente de la misma competencia y dificultad", () => {
  const items = [{path:"a",skill_id:"solve",difficulty:1},{path:"b",skill_id:"solve",difficulty:2},{path:"c",skill_id:"solve",difficulty:1},{path:"d",skill_id:"debug",difficulty:1}];
  expect(nextInTopic(items,"a")).toBe("c");
  expect(nextInTopic(items,"c")).toBe("");
  expect(nextInTopic(items,"x")).toBe("");
  expect(nextInTopic([{ path:"x", difficulty:1 }, {path:"y", difficulty:1}], "x")).toBe("");
});
