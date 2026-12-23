// @vitest-environment jsdom
// The AI section: what this computer offers, one click to connect it, and a form that does not lose what is written.
(globalThis as unknown as { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
const calls: Array<[string, ...unknown[]]> = [];
const answers: Record<string, unknown> = {};
(window as unknown as { nv: unknown }).nv = { invoke: async (method: string, args: unknown[]) => {
  calls.push([method, ...args]);
  const answer = answers[method];
  if (answer instanceof Error) throw answer;
  return typeof answer === "function" ? (answer as (...a: unknown[]) => unknown)(...args) : answer ?? {};
} };

import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, expect, it } from "vitest";
import { useApp } from "../../store/app";
import { useSettingsDialog } from "../../store/panelToggles";
import { useSkillsPanel } from "../../store/skillsPanel";
import { AiSection } from "./AiSection";

let root: Root;
let box: HTMLElement;
const provider = (key: string, o: object = {}) => ({ key, label: key, hint: "", needs_key: false, needs_url: true, default_url: `http://${key}/v1`, default_model: `${key}-m`, default_models: [`${key}-m`], bridge: false, cli: false, ...o });
const current = { provider: "deepseek", base_url: "http://deepseek/v1", model: "deepseek-m", has_key: true, temperature: 0.7, max_tokens: 1500, include_note: true, is_bridge: false };
const found = [
  { provider: "codex_cli", name: "Codex", state: "ready", detail: "/usr/bin/codex" },
  { provider: "ollama", name: "Ollama", state: "ready", detail: "2 modelos", base_url: "http://localhost:11434/v1", models: ["llama3.1", "qwen"] },
  { provider: "lmstudio", name: "LM Studio", state: "off", detail: "Está apagado" },
];
const settle = () => act(async () => { await new Promise((ok) => setTimeout(ok, 15)); });
const button = (name: string) => [...box.querySelectorAll("button")].find((b) => (b.getAttribute("aria-label") ?? b.textContent)!.trim() === name)!;
const click = async (name: string) => { await act(async () => { button(name).click(); }); await settle(); };
const row = (name: string) => [...box.querySelectorAll('[data-testid="ai-found"]')].find((r) => r.getAttribute("data-setting") === name)!;
const sent = (method: string) => calls.filter(([m]) => m === method).map(([, ...args]) => args);
const set = async (el: HTMLInputElement | HTMLSelectElement, value: string) => {
  await act(async () => {
    Object.getOwnPropertyDescriptor(Object.getPrototypeOf(el), "value")!.set!.call(el, value);
    el.dispatchEvent(new Event(el instanceof HTMLSelectElement ? "change" : "input", { bubbles: true }));
  });
};
const inputs = () => [...box.querySelectorAll("input")].map((i) => i.value);

beforeEach(async () => {
  for (const k of Object.keys(answers)) delete answers[k];
  let now: Record<string, unknown> = { ...current };
  Object.assign(answers, {
    ai_settings: {
      config: current, models: [],
      providers: [provider("deepseek", { needs_key: true }), provider("openai", { needs_key: true }), provider("ollama"), provider("lmstudio"), provider("codex_cli", { cli: true, default_url: "", default_model: "default" }), provider("bridge_claude", { bridge: true, default_url: "", default_model: "" })],
      saved: { openai: { base_url: "https://mine/v1", model: "mine", has_key: true }, ollama: { base_url: "http://localhost:11434/v1", model: "qwen", has_key: false } },
    },
    ai_settings_save: (patch: object) => (now = { ...now, ...patch, has_key: false }),
    ai_test: { ok: true, reply: "OK" }, ai_detect: found, ai_models: ["a", "b"],
  });
  useApp.setState({ info: { vault_name: "v" } as never, toasts: [] });
  useSkillsPanel.setState({ open: false });
  box = document.body.appendChild(document.createElement("div"));
  root = createRoot(box);
  await act(async () => { root.render(<AiSection />); });
  await settle();
  calls.length = 0;
});
afterEach(async () => { await act(async () => root.unmount()); document.body.innerHTML = ""; });

it("shows what is on this computer, and only offers to connect what is ready", () => {
  expect([...box.querySelectorAll('[data-testid="ai-found"]')].map((r) => r.getAttribute("data-setting"))).toEqual(["Codex", "Ollama", "LM Studio"]);
  expect(button("Conectar Codex")).toBeTruthy();
  expect(button("Conectar LM Studio")).toBeUndefined();
  expect(row("LM Studio").textContent).toContain("Está apagado");
});

it("connects a tool with one click and says it works", async () => {
  await click("Conectar Codex");
  expect(sent("ai_settings_save")).toEqual([[{ provider: "codex_cli" }]]);
  expect(sent("ai_test")).toHaveLength(1);
  expect(row("Codex").textContent).toContain("En uso");
  expect(row("Codex").textContent).toContain("✓ Conectado. Respondió: OK");
  expect(box.querySelector("select")!.value).toBe("codex_cli");
});

it("connects a local server with the model last used there", async () => {
  await click("Conectar Ollama");
  expect(sent("ai_settings_save")).toEqual([[{ provider: "ollama", base_url: "http://localhost:11434/v1", model: "qwen" }]]);
});

it("goes back to the provider that worked when the new one does not answer", async () => {
  answers.ai_test = new Error("Codex no tiene la sesión iniciada");
  await click("Conectar Codex");
  expect(sent("ai_settings_save").at(-1)).toEqual([{ provider: "deepseek", base_url: "http://deepseek/v1", model: "deepseek-m" }]);
  expect(row("Codex").textContent).toContain("⚠ Codex no tiene la sesión iniciada");
  expect(row("Codex").textContent).not.toContain("En uso");
});

it("looks again when asked, and explains an empty result", async () => {
  answers.ai_detect = [];
  await click("Buscar de nuevo");
  expect(sent("ai_detect")).toHaveLength(1);
  expect(box.querySelector('[data-testid="ai-found"]')).toBeNull();
  expect(box.textContent).toContain("No se encontró ninguna");
});

it("groups the providers by how they connect", () => {
  expect([...box.querySelectorAll("optgroup")].map((g) => [...g.querySelectorAll("option")].map((o) => o.value))).toEqual([
    ["codex_cli"], ["ollama", "lmstudio"], ["deepseek", "openai"], ["bridge_claude"],
  ]);
});

it("brings back what was saved for a provider, and says whether it has a key", async () => {
  await set(box.querySelector("select")!, "openai");
  expect(inputs()).toEqual(expect.arrayContaining(["https://mine/v1", "mine"]));
  expect(box.textContent).toContain("API key (guardada)");
  expect(sent("ai_settings_save")).toEqual([]);
});

it("a tool asks for no address and no key", async () => {
  await set(box.querySelector("select")!, "codex_cli");
  expect(box.textContent).not.toContain("API key (");
  expect(box.textContent).not.toContain("URL del servidor");
  expect(box.textContent).not.toContain("Ruta de Claude Code");
  expect(box.textContent).toContain("Tiempo máximo por respuesta");
});

it("«Buscar modelos» uses the key just written", async () => {
  await set(box.querySelector<HTMLInputElement>('input[type="password"]')!, "sk-new");
  await click("Buscar modelos");
  expect(sent("ai_settings_save")).toEqual([[expect.objectContaining({ api_key: "sk-new" })]]);
  expect(sent("ai_models")).toEqual([[true]]);
  expect(box.textContent).toContain("2 modelos disponibles");
});

it("opens the instructions the AI follows", async () => {
  useSettingsDialog.setState({ open: true });
  await click("Abrir");
  expect(useSettingsDialog.getState().open).toBe(false);
  expect(useSkillsPanel.getState().open).toBe(true);
});
