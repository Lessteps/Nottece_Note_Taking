// @vitest-environment jsdom
// Settings > Instructions: what is written is never lost nor saved in the wrong place, and only «Guardar» writes.
(globalThis as unknown as { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
const calls: Array<[string, unknown]> = [];
const answers: Record<string, unknown> = {};
(window as unknown as { nv: unknown }).nv = { invoke: async (method: string, args: unknown[]) => {
  calls.push([method, args[0]]);
  const answer = answers[method];
  if (answer instanceof Error) throw answer;
  return typeof answer === "function" ? (answer as (a: unknown) => unknown)(args[0]) : answer;
} };

import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, expect, it } from "vitest";
import { useApp } from "../../store/app";
import { useInstructionDrafts } from "../../store/instructionDrafts";
import { useDialog } from "../ui";
import { InstructionsSection } from "./InstructionsSection";

let root: Root;
let box: HTMLElement;
const skill = (subject: string, kind: string, past: object[] = []) => ({ subject, kind, file: "f", version: "abcdef12", reads: 30, words: 2, updatedAt: null, past });
const subject = (name: string) => ({ subject: name, skills: [skill(name, "theory", [{ id: "20261029-100000_deadbeef", savedAt: "", version: "deadbeef", words: 90 }]), skill(name, "canvas"), skill(name, "practica")] });
const settle = () => act(async () => { await new Promise((ok) => setTimeout(ok, 10)); });
const mount = async () => {
  root = createRoot(box = document.body.appendChild(document.createElement("div")));
  await act(async () => { root.render(<InstructionsSection />); });
  await settle();
};
const button = (name: string, at = 0) => [...box.querySelectorAll("button")].filter((b) => (b.getAttribute("aria-label") ?? b.textContent)!.trim() === name)[at]!;
const click = async (el: HTMLElement) => { await act(async () => { el.click(); }); await settle(); };
const field = <T extends HTMLElement = HTMLTextAreaElement>(label: string) => box.querySelector<T>(`[aria-label="${label}"]`)!;
const editor = () => field("Texto de la instrucción");
const tab = (kind: string) => box.querySelector<HTMLElement>(`[data-testid="instruction-${kind}"]`)!;
const status = () => box.querySelector('[data-testid="instruction-status"]')!.textContent;
const type = async (el: HTMLElement, value: string) => {
  const proto = el instanceof HTMLSelectElement ? HTMLSelectElement : el instanceof HTMLInputElement ? HTMLInputElement : HTMLTextAreaElement;
  await act(async () => {
    Object.getOwnPropertyDescriptor(proto.prototype, "value")!.set!.call(el, value);
    el.dispatchEvent(new Event(el instanceof HTMLSelectElement ? "change" : "input", { bubbles: true }));
  });
  await settle();
};
const sent = (method: string) => calls.filter(([m]) => m === method).map(([, a]) => a);

beforeEach(async () => {
  for (const k of Object.keys(answers)) delete answers[k];
  Object.assign(answers, {
    skills_list: { maxPast: 3, subjects: [subject("Mate"), subject("Prog")] },
    skills_get: (o: { subject: string; kind: string; versionId?: string }) => ({ text: o.versionId ? "VIEJA" : `${o.subject} ${o.kind}` }),
    skills_save: {}, skills_default: { text: "ORIGINAL" }, skills_custom_list: [],
  });
  useInstructionDrafts.setState({ texts: {}, own: {} });
  useApp.setState({ info: { vault_path: "/v" } as never });
  await mount();
  calls.length = 0;
});
afterEach(async () => { await act(async () => root.unmount()); useDialog.getState().set(null); document.body.innerHTML = ""; });

it("saves what is written, in its own text, and nothing before that", async () => {
  expect(editor().value).toBe("Mate theory");
  expect(button("Guardar").disabled).toBe(true);
  await type(editor(), "NUEVA");
  expect(status()).toBe("Sin guardar");
  await click(button("Guardar"));
  expect(sent("skills_save")).toEqual([{ subject: "Mate", kind: "theory", text: "NUEVA" }]);
  expect(status()).toContain("Guardado");
  expect(button("Guardar").disabled).toBe(true);
});

it("keeps each draft apart when changing text or subject, and after closing the window", async () => {
  await type(editor(), "BORRADOR");
  await click(tab("canvas"));
  expect(editor().value).toBe("Mate canvas");
  expect(tab("theory").textContent).toContain("•");
  await type(field<HTMLSelectElement>("Texto de la instrucción").ownerDocument.querySelector("select")!, "Prog");
  await click(tab("theory"));
  expect(editor().value).toBe("Prog theory");
  await act(async () => root.unmount());
  await mount();
  expect(editor().value).toBe("BORRADOR");
  await click(button("Descartar"));
  expect(editor().value).toBe("Mate theory");
  expect(sent("skills_save")).toEqual([]);
});

it("a text that arrives late does not land in another one", async () => {
  let late!: (r: unknown) => void;
  answers.skills_get = (o: { kind: string }) => (o.kind === "canvas" ? new Promise((ok) => { late = ok; }) : { text: "PRACTICA" });
  await click(tab("canvas"));
  expect(editor().disabled).toBe(true);
  await click(tab("practica"));
  await act(async () => { late({ text: "MAPA" }); });
  await settle();
  expect(editor().value).toBe("PRACTICA");
});

it("the AI's proposal starts from the draft and stays in the text it was asked for", async () => {
  let reply!: (r: unknown) => void;
  answers.skills_ai_edit = () => new Promise((ok) => { reply = ok; });
  await type(editor(), "CON MIS CAMBIOS");
  await type(field("Qué quieres cambiar"), "más corta");
  await click(button("Proponer con la IA"));
  expect(sent("skills_ai_edit")).toEqual([{ subject: "Mate", kind: "theory", instruction: "más corta", mode: "app", text: "CON MIS CAMBIOS" }]);
  await click(tab("canvas"));
  await act(async () => { reply({ proposal: "PROPUESTA" }); });
  await settle();
  expect(editor().value).toBe("Mate canvas");
  await click(tab("theory"));
  expect(editor().value).toBe("PROPUESTA");
  expect(status()).toContain("1 palabra (antes 3 palabras)");
  expect(sent("skills_save")).toEqual([]);
});

it("brings back an earlier version or the original as a draft, and asks before replacing one", async () => {
  await click(button("Recuperar"));
  expect(editor().value).toBe("VIEJA");
  await click(button("Recuperar", 1));
  expect(useDialog.getState().req!.title).toContain("Reemplazar");
  expect(editor().value).toBe("VIEJA");
  await act(async () => { useDialog.getState().req!.resolve(true); });
  await settle();
  expect(editor().value).toBe("ORIGINAL");
  expect(sent("skills_save")).toEqual([]);
});

it("warns when the text is longer than what the AI reads", async () => {
  expect(box.textContent).not.toContain("no se tiene en cuenta");
  await type(editor(), "x".repeat(31));
  expect(box.textContent).toContain("La IA lee los primeros 30 caracteres y este texto tiene 31");
});

it("adds, changes and deletes the person's own instructions", async () => {
  const mine = [{ name: "Fútbol", text: "Usa fútbol" }];
  answers.skills_custom_save = mine;
  answers.skills_custom_delete = [];
  await click(button("Agregar"));
  await type(field("Nombre de la instrucción"), "Fútbol");
  await type(field("Tu instrucción"), "Usa fútbol");
  await click(button("Guardar instrucción"));
  expect(sent("skills_custom_save")).toEqual([{ subject: "Mate", name: "Fútbol", text: "Usa fútbol", isNew: true }]);
  await click(button("Editar Fútbol"));
  expect(field<HTMLInputElement>("Nombre de la instrucción").disabled).toBe(true);
  answers.skills_custom_save = new Error("No se pudo escribir");
  await click(button("Guardar instrucción"));
  expect(box.querySelector('[role="alert"]')!.textContent).toBe("No se pudo escribir");
  await click(button("Cancelar"));
  await click(button("Eliminar Fútbol"));
  expect(sent("skills_custom_delete")).toEqual([]);
  await act(async () => { useDialog.getState().req!.resolve(true); });
  await settle();
  expect(sent("skills_custom_delete")).toEqual([{ subject: "Mate", name: "Fútbol" }]);
  expect(box.querySelector('[data-testid="own-instruction"]')).toBeNull();
});

it("says what to do when no subject has instructions yet, and why it failed", async () => {
  answers.skills_list = { maxPast: 3, subjects: [] };
  await act(async () => root.unmount()); await mount();
  expect(box.textContent).toContain("al crear un espacio de estudio");
  answers.skills_list = new Error("disco");
  await act(async () => root.unmount()); await mount();
  expect(box.querySelector('[role="alert"]')!.textContent).toBe("disco");
});

it("what is typed while the AI writes, or while it is saved, is not lost", async () => {
  let proposal!: (r: unknown) => void;
  answers.skills_ai_edit = () => new Promise((ok) => { proposal = ok; });
  await type(field("Qué quieres cambiar"), "más corta");
  await click(button("Proponer con la IA"));
  await act(async () => root.unmount());
  await mount();
  await type(editor(), "LO QUE ESCRIBÍ");
  await act(async () => { proposal({ proposal: "PROPUESTA" }); });
  await settle();
  expect(editor().value).toBe("LO QUE ESCRIBÍ");
  await act(async () => { useDialog.getState().req!.resolve(false); });
  await settle();
  expect(editor().value).toBe("LO QUE ESCRIBÍ");

  let saved!: (r: unknown) => void;
  answers.skills_custom_save = () => new Promise((ok) => { saved = ok; });
  await click(button("Agregar"));
  await type(field("Nombre de la instrucción"), "Una");
  await type(field("Tu instrucción"), "uno");
  await click(button("Guardar instrucción"));
  await act(async () => root.unmount());
  await mount();
  await type(field("Tu instrucción"), "uno y dos");
  await act(async () => { saved([{ name: "Una", text: "uno" }]); });
  await settle();
  expect(Object.values(useInstructionDrafts.getState().own)).toEqual([{ name: "Una", text: "uno y dos", isNew: false }]);
});

it("warns when the person's own instructions are more than the AI reads", async () => {
  answers.skills_custom_list = [1, 2, 3, 4].map((n) => ({ name: `N${n}`, text: "x".repeat(4000) }));
  await act(async () => root.unmount()); await mount();
  expect(box.textContent).toContain("La IA lee los primeros 12.000 caracteres de tus instrucciones");
});

it("another instruction started while one is being saved keeps its own name", async () => {
  let saved!: (r: unknown) => void;
  answers.skills_custom_save = () => new Promise((ok) => { saved = ok; });
  await click(button("Agregar"));
  await type(field("Nombre de la instrucción"), "Una");
  await type(field("Tu instrucción"), "uno");
  await click(button("Guardar instrucción"));
  await act(async () => root.unmount());
  await mount();
  await click(button("Cancelar"));
  await click(button("Agregar"));
  await type(field("Nombre de la instrucción"), "Otra");
  await type(field("Tu instrucción"), "dos");
  await act(async () => { saved([{ name: "Una", text: "uno" }]); });
  await settle();
  expect(Object.values(useInstructionDrafts.getState().own)).toEqual([{ name: "Otra", text: "dos", isNew: true }]);
});
