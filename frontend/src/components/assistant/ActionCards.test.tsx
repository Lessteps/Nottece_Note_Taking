// @vitest-environment jsdom
(globalThis as unknown as { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const h = vi.hoisted(() => ({ states: {} as Record<string, string>, needs: {} as Record<string, string>, applied: [] as string[], skills: { skills: [] as unknown[], local: false, provider: "OpenAI" }, saved: vi.fn(), open: {} as Record<string, unknown>, page: new Set<string>(), accept: {} as Record<string, string>, went: [] as unknown[] }));
vi.mock("../../lib/chatPlaces", () => ({ openPlace: async (p: unknown) => void h.went.push(p), showBrowser: () => void h.went.push("browser"), saveOpenNotes: async () => void h.went.push("guardado"), keepAssistant: (id: string) => void h.went.push(id), showSavedSettings: async () => undefined }));
vi.mock("../../lib/bridge", () => {
  const view = ({ key }: { key: string }) => {
    const waits = h.needs[key] && h.states[h.needs[key]!] !== "applied";
    const state = h.states[key] ?? (waits ? "blocked" : "ready");
    return { key, module: "Tareas", moduleId: "tareas", state, title: `Tarjeta ${key}`, lines: [["Tarea", key]], ...(h.open[key] ? { open: h.open[key] } : {}), ...(h.page.has(key) ? { page: true } : {}), ...(h.accept[key] ? { accept: h.accept[key] } : {}), ...(waits ? { error: `Falta ${h.needs[key]}` } : {}), undoable: state === "applied" && !h.open[key] };
  };
  return {
    api: {
      chatActionsPreview: async (cards: { key: string }[]) => cards.map(view),
      chatActionApply: async (c: { key: string }) => {
        const v = view(c);
        if (v.state === "blocked") throw new Error(v.error);
        h.states[c.key] = "applied";
        h.applied.push(c.key);
        return view(c);
      },
      chatActionUndo: async (c: { key: string }) => {
        if (c.key === "stuck") throw new Error("Lo cambiaste después");
        h.states[c.key] = "undone";
        return view(c);
      },
      chatActionDiscard: async (c: { key: string }, on = true) => {
        if (on) h.states[c.key] = "discarded";
        else delete h.states[c.key];
        return view(c);
      },
      chatSkills: async () => structuredClone(h.skills),
      chatSkillsSave: h.saved,
    },
  };
});

import { onDataChange } from "../../lib/dataChanged";
import { ActionCards } from "./ActionCards";
import { ChatAccessGroup, ChatAccessStrip } from "./ChatAccess";

let host: HTMLDivElement;
let root: Root;
const refs = (...keys: string[]) => keys.map((key) => ({ key, fence: "tareas-action", body: "{}" }));
const buttons = (text: string) => [...host.querySelectorAll("button")].filter((b) => b.textContent?.trim().startsWith(text));
const click = (text: string, n = 0) => act(async () => buttons(text)[n]!.click());
const cards = () => [...host.querySelectorAll<HTMLElement>("[data-testid=action-card]")].map((c) => c.dataset.state);

beforeEach(() => {
  h.states = {};
  h.needs = {};
  h.applied = [];
  h.open = {};
  h.page.clear();
  h.accept = {};
  h.went = [];
  h.saved.mockReset();
  h.saved.mockImplementation(async (next: Record<string, boolean>) => {
    h.skills.skills = (h.skills.skills as { id: string }[]).map((s) => (s.id in next ? { ...s, allowed: next[s.id] } : s));
  });
  host = document.body.appendChild(document.createElement("div"));
  root = createRoot(host);
});
afterEach(() => {
  act(() => root.unmount());
  host.remove();
});

describe("ActionCards", () => {
  it("goes on by itself once a page is ready, and only then", async () => {
    h.page.add("pulsar");
    h.open.abrir = { url: "https://x.com" };
    h.open.ir = { screen: "metas" };
    const goOn = () => { h.went.push("aquí"); return async () => void h.went.push("sigue"); };
    await act(async () => root.render(<ActionCards cards={refs("tarea", "ir", "pulsar", "abrir")} chat={{ id: "finanzas", goOn }} />));
    await click("Aplicar");
    await click("Abrir");
    expect(h.went).not.toContain("sigue");
    h.went = [];
    await click("Aplicar");
    // The conversation is taken before leaving it, and the open notes are saved first.
    expect(h.went).toEqual(["aquí", "guardado", "browser", "finanzas", "sigue"]);
    expect(host.textContent).toContain("Hecho");
    h.went = [];
    await click("Abrir", 1); // the first one is now «Abrir otra vez»
    expect(h.went).toEqual(["aquí", "guardado", { url: "https://x.com" }, "finanzas", "sigue"]);
  });
  it("does not go on when it could not be done, was discarded, or the talk moved on", async () => {
    h.page.add("a").add("b").add("c");
    h.needs.a = "z";
    const after = vi.fn();
    const goOn = () => after;
    await act(async () => root.render(<ActionCards cards={refs("a", "b")} chat={{ id: "general", goOn }} />));
    await click("Descartar");
    expect(after).not.toHaveBeenCalled();
    await act(async () => root.render(<ActionCards cards={refs("c")} chat={{ id: "general" }} />));
    await click("Aplicar");
    expect(h.states.c).toBe("applied");
  });
  it("says on the button what is being allowed", async () => {
    h.open.solo = { url: "https://x.com" };
    h.accept.solo = "Permitir";
    const after = vi.fn();
    await act(async () => root.render(<ActionCards cards={refs("solo")} chat={{ id: "general", goOn: () => after }} />));
    await click("Permitir");
    expect(h.went).toContainEqual({ url: "https://x.com" });
    expect(after).toHaveBeenCalledOnce();
    expect(host.textContent).toContain("Permitido");
    expect(host.textContent).not.toContain("Abrir otra vez");
  });
  it("does not give a permission together with other changes", async () => {
    h.accept.solo = "Permitir";
    await act(async () => root.render(<ActionCards cards={refs("solo", "a", "b")} />));
    await click("Aplicar todo (2)");
    expect(h.applied).toEqual(["a", "b"]);
  });
  it("lets a long value be read whole before accepting it", async () => {
    const long = `Uno ${"dos ".repeat(80)}tres`;
    await act(async () => root.render(<ActionCards cards={refs(long, "corto")} />));
    expect(buttons("Ver todo")).toHaveLength(1);
    expect(host.querySelector("dd span")!.className).toContain("line-clamp");
    await click("Ver todo");
    expect(host.querySelector("dd span")!.className).not.toContain("line-clamp");
  });
  it("shows whole what is written in a page", async () => {
    h.page.add("2031-12-25");
    await act(async () => root.render(<ActionCards cards={refs("2031-12-25")} />));
    const value = host.querySelector("dd")!;
    expect(value.textContent).toBe("2031-12-25");
    expect(value.className).not.toContain("line-clamp");
  });
  it("writes dates the way people read them", async () => {
    await act(async () => root.render(<ActionCards cards={refs("2031-12-25", "Copia 2031-12-25 vieja")} />));
    const values = [...host.querySelectorAll("dd")].map((d) => d.textContent);
    expect(values[0]).toMatch(/^jue, 25 dic 2031$/);
    expect(values[1]).toBe("Copia 2031-12-25 vieja"); // only at the ends: the text of a note is shown as it is
  });
  it("goes to a page only when it is told to, showing its address as it is", async () => {
    const url = "https://x.com/diario/2031-12-25";
    h.open[url] = { url };
    await act(async () => root.render(<ActionCards cards={refs(url)} />));
    const value = host.querySelector("dd")!;
    expect(value.textContent).toBe(url);
    expect(value.className).not.toContain("line-clamp");
    expect(h.went).toEqual([]);
    await click("Abrir");
    expect(h.went).toEqual(["guardado", { url }]);
    expect(buttons("Deshacer")).toHaveLength(0);
    await click("Abrir otra vez");
    expect(h.went).toEqual(["guardado", { url }, { url }]);
    expect(h.applied).toEqual([url]);
  });
  it("does nothing until a card is applied, and tells the screens when it is", async () => {
    const changed = vi.fn();
    const off = onDataChange(changed);
    await act(async () => root.render(<ActionCards cards={refs("a")} />));
    expect(cards()).toEqual(["ready"]);
    expect(h.applied).toEqual([]);
    expect(buttons("Aplicar todo")).toHaveLength(0);
    await click("Aplicar");
    expect(cards()).toEqual(["applied"]);
    expect(changed).toHaveBeenCalledTimes(1);
    await click("Deshacer");
    expect(cards()).toEqual(["undone"]);
    expect(changed).toHaveBeenCalledTimes(2);
    await click("Volver a aplicar");
    expect(cards()).toEqual(["applied"]);
    off();
  });

  it("applies all in order, also the one that needed another first", async () => {
    h.needs = { b: "a" };
    await act(async () => root.render(<ActionCards cards={refs("a", "b", "c")} />));
    expect(cards()).toEqual(["ready", "blocked", "ready"]);
    expect(host.textContent).toContain("Falta a");
    await click("Aplicar todo (3)");
    expect(h.applied).toEqual(["a", "b", "c"]);
    expect(cards()).toEqual(["applied", "applied", "applied"]);
    expect(host.querySelector("[role=alert]")).toBeNull();
  });

  it("a card that fails says why and does not stop the others", async () => {
    h.needs = { a: "nadie" };
    await act(async () => root.render(<ActionCards cards={refs("a", "b")} />));
    await click("Aplicar todo (2)");
    expect(cards()).toEqual(["blocked", "applied"]);
    expect(host.querySelector("[role=alert]")!.textContent).toContain("Falta nadie");
  });

  it("keeps a card applied when it cannot be undone", async () => {
    h.states = { stuck: "applied" };
    await act(async () => root.render(<ActionCards cards={refs("stuck")} />));
    await click("Deshacer");
    expect(cards()).toEqual(["applied"]);
    expect(host.textContent).toContain("Lo cambiaste después");
  });

  it("discards one and brings it back without telling anybody", async () => {
    const changed = vi.fn();
    const off = onDataChange(changed);
    await act(async () => root.render(<ActionCards cards={refs("a", "b")} />));
    await click("Descartar");
    expect(cards()).toEqual(["discarded", "ready"]);
    expect(buttons("Aplicar todo")).toHaveLength(0);
    await click("Recuperar");
    expect(cards()).toEqual(["ready", "ready"]);
    expect(changed).not.toHaveBeenCalled();
    off();
  });
});

describe("permission of the chat", () => {
  const skill = (id: string, allowed: boolean | null) => ({ id, name: id.toUpperCase(), allowed });
  beforeEach(() => {
    h.skills = { skills: [skill("tareas", null), skill("notas", null)], local: false, provider: "OpenAI" };
  });

  it("asks once, says where it goes and allows everything", async () => {
    await act(async () => root.render(<ChatAccessStrip />));
    expect(host.textContent).toContain("TAREAS y NOTAS");
    expect(host.textContent).toContain("se envía a OpenAI");
    await click("Permitir todo");
    expect(h.saved).toHaveBeenCalledWith({ tareas: true, notas: true });
    expect(host.textContent).toBe("");
  });

  it("lets the person choose, with nothing chosen beforehand", async () => {
    await act(async () => root.render(<ChatAccessStrip />));
    await click("Elegir");
    const boxes = [...host.querySelectorAll<HTMLInputElement>("input[type=checkbox]")];
    expect(boxes.map((b) => b.checked)).toEqual([false, false]);
    await act(async () => boxes[1]!.click());
    await click("Guardar");
    expect(h.saved).toHaveBeenCalledWith({ tareas: false, notas: true });
  });

  it("only asks about a new module, and says when nothing leaves the computer", async () => {
    h.skills = { skills: [skill("tareas", true), skill("finanzas", null)], local: true, provider: "Ollama" };
    await act(async () => root.render(<ChatAccessStrip />));
    expect(host.textContent).toContain("en FINANZAS?");
    expect(host.textContent).toContain("nada sale de él");
    await click("Ahora no");
    expect(h.saved).toHaveBeenCalledWith({ finanzas: false });
  });

  it("is changed in Settings", async () => {
    h.skills.skills = [skill("tareas", true), skill("notas", false)];
    await act(async () => root.render(<ChatAccessGroup />));
    const [tasks, notes] = [...host.querySelectorAll<HTMLElement>("[role=switch]")];
    expect([tasks!.getAttribute("aria-checked"), notes!.getAttribute("aria-checked")]).toEqual(["true", "false"]);
    await act(async () => notes!.click());
    expect(h.saved).toHaveBeenCalledWith({ notas: true });
  });
});
