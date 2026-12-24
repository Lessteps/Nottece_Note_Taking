import { describe, expect, it } from "vitest";
import {
  bugText, criteriaDone, descriptionTemplate, dumpCriteria, epicsOf, groupWords, parseCriteria, pendingNotice, storyText, typeName, typesOf,
} from "./projectSoftware";
import type { Issue } from "./types";

const software = { kind: "software" };
const other = { kind: "" };
const TYPES = ["Submeta", "Tarea", "Subtarea", "Error", "Mejora", "Historia"];
const issue = (id: string, type: string, parent = "", more: Partial<Issue> = {}) => ({ id, type, parent, key: id, criteria: [], ...more }) as unknown as Issue;

describe("software projects", () => {
  it("calls epic what other projects call submeta, and only there offers stories", () => {
    expect([typeName("Submeta", software), typeName("Submeta", other), typeName("Error", software)]).toEqual(["Épica", "Submeta", "Error"]);
    expect([groupWords(software), groupWords(other)]).toEqual([{ one: "épica", many: "épicas" }, { one: "submeta", many: "submetas" }]);
    expect(typesOf(TYPES, { ...software, types: [] })).toEqual(["Submeta", "Historia", "Tarea", "Subtarea", "Error", "Mejora"]);
    expect(typesOf(TYPES, { ...other, types: [] })).toEqual(["Submeta", "Tarea", "Subtarea", "Error", "Mejora"]);
    // A story of a project that is no longer of software keeps its type.
    expect(typesOf(TYPES, { ...other, types: [] }, "Historia")).toContain("Historia");
    expect(typesOf(TYPES, { ...other, types: [{ name: "Diseño", icon: "", colour: "" }] }, "Quitado").slice(-3)).toEqual(["Mejora", "Diseño", "Quitado"]);
  });

  it("writes a story and a bug as Markdown, leaving out what is empty", () => {
    expect(storyText({ who: "clienta", want: "pagar con tarjeta ", so: "" })).toBe("**Como** clienta\n**quiero** pagar con tarjeta");
    expect(storyText({ who: "", want: " ", so: "" })).toBe("");
    expect(bugText({ steps: "Abrir el menú\nPulsar Salir", expected: "Se cierra", actual: "" }))
      .toBe("### Pasos para repetirlo\n1. Abrir el menú\n2. Pulsar Salir\n\n### Qué se esperaba\nSe cierra");
    expect(bugText({ steps: "1. Abrir\n2) Pulsar", expected: "", actual: "" })).toBe("### Pasos para repetirlo\n1. Abrir\n2. Pulsar");
    expect(descriptionTemplate("Historia")).toContain("**quiero**");
    expect(descriptionTemplate("Error")).toContain("### Qué pasó");
    expect(descriptionTemplate("Tarea")).toBe("");
  });

  it("reads the criteria as they are stored, also when written by hand", () => {
    const list = [{ text: "Acepta Visa, y Mastercard", done: true }, { text: "Avisa si falla", done: false }];
    expect(dumpCriteria(list)).toEqual(["[x] Acepta Visa, y Mastercard", "[ ] Avisa si falla"]);
    expect(parseCriteria(dumpCriteria(list))).toEqual(list);
    expect(parseCriteria(["Sin casilla", "[X] Hecho", "", 7, null])).toEqual([{ text: "Sin casilla", done: false }, { text: "Hecho", done: true }]);
    expect([parseCriteria("texto"), parseCriteria(undefined)]).toEqual([[], []]);
    expect(criteriaDone(list)).toBe("1/2");
  });

  it("warns of what is left to check when something is finished", () => {
    const list = [{ text: "a", done: true }, { text: "b", done: false }];
    expect(pendingNotice({ key: "WEB-2", criteria: list })).toBe("WEB-2 se terminó con 1 criterio sin marcar.");
    expect(pendingNotice({ key: "WEB-2", criteria: [...list, { text: "c", done: false }] })).toBe("WEB-2 se terminó con 2 criterios sin marcar.");
    expect(pendingNotice({ key: "WEB-2", criteria: [list[0]!] })).toBe("");
  });

  it("finds the epic of each task, also through its parents, and does not hang on a loop", () => {
    const epics = epicsOf([issue("e", "Submeta"), issue("h", "Historia", "e"), issue("s", "Subtarea", "h"), issue("t", "Tarea"), issue("a", "Tarea", "b"), issue("b", "Tarea", "a")]);
    expect([...epics].map(([id, e]) => [id, e.id])).toEqual([["h", "e"], ["s", "e"]]);
  });
});
