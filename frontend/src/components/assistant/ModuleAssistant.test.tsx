// @vitest-environment jsdom
(globalThis as unknown as { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const h = vi.hoisted(() => ({ clip: "", toast: vi.fn(), lookup: vi.fn(async (_reply: string, _own?: string) => ({ text: "RESULTADO" })) }));
vi.mock("../../lib/bridge", () => ({
  api: {
    aiSettings: async () => ({ config: { provider: "bridge_claude", model: "" }, providers: [{ key: "bridge_claude", label: "Claude web" }] }),
    onAiStream: () => () => undefined,
    chatSkills: async () => ({ skills: [{ id: "finanzas", name: "Finanzas", asks: "finance-consulta", allowed: true }], local: true, provider: "" }),
    chatLookup: h.lookup,
    chatActionsPreview: async (cards: { key: string; fence: string; body: string }[]) =>
      cards.map((c) => ({ key: c.key, module: "X", moduleId: "x", state: "ready", title: `${c.fence} ${c.body}`, lines: [] })),
  },
}));
vi.mock("../../lib/clipboard", () => ({ copyText: vi.fn(async () => true), readClipboard: async () => h.clip }));

import { copyText } from "../../lib/clipboard";
import { useApp } from "../../store/app";
import { createModuleChat, type ModuleChatWire } from "../../store/moduleChat";
import { ModuleAssistant, type AssistantProfile } from "./ModuleAssistant";

const wire = {
  module: "finanzas",
  context: async () => ({}), stream: vi.fn(), cancel: vi.fn(async () => ({})), list: async () => [], get: vi.fn(), rename: vi.fn(), remove: vi.fn(),
  save: async (id: string | null) => ({ id: id ?? "c1", title: "t" }), title: async () => ({ title: "t" }),
} satisfies ModuleChatWire<unknown>;
const useChat = createModuleChat<unknown>(wire);
const profile: AssistantProfile<unknown> = {
  id: "finanzas", useChat, intro: "Conozco tus números.", suggestions: ["¿Cómo voy?"], placeholder: "Pregunta…", thinking: "Revisando…",
  useBadges: () => [{ text: "maní", title: "No te propondrá: maní", alert: true }],
};

let host: HTMLDivElement;
let root: Root;
const button = (text: string) => [...host.querySelectorAll("button")].find((b) => b.textContent?.includes(text) || b.title === text);

beforeEach(async () => {
  h.clip = "";
  h.toast.mockClear();
  useApp.setState({ module: "finanzas", toast: h.toast });
  useChat.getState().newConversation();
  host = document.body.appendChild(document.createElement("div"));
  root = createRoot(host);
  await act(async () => root.render(<ModuleAssistant profile={profile} />));
});
afterEach(() => {
  act(() => root.unmount());
  host.remove();
});

describe("ModuleAssistant", () => {
  it("says who answers, what it knows and what it must never forget", () => {
    expect(host.querySelector("[data-testid=assistant-name]")!.textContent).toBe("Asesor Financiero");
    expect(host.textContent).toContain("Conozco tus números.");
    expect(host.textContent).toContain("No te propondrá: maní");
    expect(host.textContent).toContain("Claude web");
  });

  it("copy and paste: the pasted answer comes with its cards", async () => {
    wire.stream.mockResolvedValue({ bridge: true, prompt: "P", url: "", label: "Claude web" });
    await act(async () => button("¿Cómo voy?")!.click());
    expect(host.textContent).toContain("Consulta copiada");
    await act(async () => button("Pegar respuesta")!.click());
    expect(h.toast).toHaveBeenCalledWith("error", expect.stringContaining("vacío"));
    h.clip = 'Va bien.\n```x-action{"n":7}```\n```y-action\n{"n":8}\n```';
    await act(async () => button("Pegar respuesta")!.click());
    expect(host.textContent).toContain("Va bien.");
    expect([...host.querySelectorAll("[data-testid=action-card]")].map((c) => c.getAttribute("aria-label"))).toEqual(['x-action {"n":7}', 'y-action {"n":8}']);
    expect(button("Aplicar todo (2)")).toBeTruthy();
    expect(button("Pegar respuesta")).toBeUndefined();
  });

  it("copy and paste: an answer that asks for data leaves it copied for the same chat", async () => {
    wire.stream.mockResolvedValue({ bridge: true, prompt: "P", url: "", label: "Claude web" });
    await act(async () => button("¿Cómo voy?")!.click());
    h.clip = '```finance-consulta\n{"from":"2026-03-01","to":"2026-03-31"}\n```';
    await act(async () => button("Pegar respuesta")!.click());
    expect(h.lookup).toHaveBeenCalledWith(h.clip, "finanzas", [h.clip]);
    expect(vi.mocked(copyText)).toHaveBeenLastCalledWith("RESULTADO");
    expect(host.textContent).toContain("ya están copiados");
    expect(host.querySelector("[data-testid=lookups]")!.textContent).toBe("Finanzas · 2026-03-01 · 2026-03-31");
    expect(host.textContent).not.toContain("finance-consulta");
    h.clip = "Gastaste 120.";
    await act(async () => button("Pegar respuesta")!.click());
    expect(host.textContent).toContain("Gastaste 120.");
    expect(button("Pegar respuesta")).toBeUndefined();
  });

  it("says how many results it reads, not their numbers", async () => {
    const say = (body: object) => act(async () => useChat.setState({ busy: true, streamingId: "a", messages: [{ id: "a", role: "assistant", at: 1, content: `\`\`\`web-consulta\n${JSON.stringify(body)}\n\`\`\`` }] }));
    const shown = () => host.querySelector("[data-testid=lookups]")!.textContent;
    await say({ view: "k3f9a1", enter: [3, 5, 8] });
    expect(shown()).toMatch(/lee 3 resultados$/);
    await say({ view: "k3f9a1", enter: [3] });
    expect(shown()).toMatch(/entra en un enlace$/);
  });
  it("says what it is looking at while it answers", async () => {
    const say = (content: string) => act(async () => useChat.setState({ busy: true, streamingId: "a", messages: [{ id: "a", role: "assistant", at: 1, content }] }));
    const ask = '```finance-consulta\n{"text":"café"}\n```';
    await say(ask);
    expect(host.querySelector("[data-testid=lookups]")!.textContent).toBe("Finanzas · café");
    expect(host.querySelector("[data-testid=lookups] .animate-spin")).toBeTruthy();
    await say(`${ask}\n\nGastaste`);
    expect(host.querySelector("[data-testid=lookups] .animate-spin")).toBeNull();
    expect(host.textContent).toContain("Gastaste");
  });

  it("does not show a proposal as raw text while it is being written", async () => {
    await act(async () => useChat.setState({
      busy: true, streamingId: "a", messages: [{ id: "a", role: "assistant", at: 1, content: 'Mira:\n```x-action\n{"n":' }],
    }));
    expect(host.textContent).toContain("Mira:");
    expect(host.textContent).not.toContain("x-action");
    expect(host.textContent).not.toContain('"n"');
    expect(button("Detener")).toBeTruthy();
  });
});
