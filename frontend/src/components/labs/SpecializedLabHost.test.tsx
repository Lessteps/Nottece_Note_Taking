// @vitest-environment jsdom
import { act } from "react";
import { createRoot } from "react-dom/client";
import { afterEach, describe, expect, it, vi } from "vitest";
import { FigCraftLab } from "./FigCraftLab";
import { GitBranchLab } from "./GitBranchLab";
import { HttpArchitectureLab } from "./HttpArchitectureLab";
import { LiveUiLab } from "./LiveUiLab";
import { NoSqlDocumentLab } from "./NoSqlDocumentLab";
import { detectSpecializedLab, SpecializedLabHost } from "./SpecializedLabHost";

(globalThis as unknown as { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

afterEach(() => {
  document.body.innerHTML = "";
});

async function renderNode(node: React.ReactElement) {
  const host = document.createElement("div");
  document.body.appendChild(host);
  const root = createRoot(host);
  await act(async () => {
    root.render(node);
  });
  return {
    host,
    unmount: () => {
      act(() => root.unmount());
      host.remove();
    },
  };
}

describe("SpecializedLabHost and lab components", () => {
  it("detects all 6 specialized lab kinds and returns null otherwise", () => {
    expect(detectSpecializedLab("Databases", "SQL", "Joins")).toBe("sql");
    expect(detectSpecializedLab("Databases", "MongoDB", "NoSQL queries")).toBe("nosql");
    expect(detectSpecializedLab("UX/UI Design", "Figma", "Wireframe")).toBe("figcraft");
    expect(detectSpecializedLab("Frontend", "HTML", "Atomic Design")).toBe("live_ui");
    expect(detectSpecializedLab("Backend Fundamentals", "HTTP", "Client Server")).toBe("http_arch");
    expect(detectSpecializedLab("Tooling", "Git", "Branch merge")).toBe("git");
    expect(detectSpecializedLab("Literature", "Essay", "Poetry")).toBeNull();
  });

  it("renders NoSqlDocumentLab and executes a document query", async () => {
    const { host, unmount } = await renderNode(<NoSqlDocumentLab />);
    const runBtn = [...host.querySelectorAll("button")].find((b) => /run|ejecutar/i.test(b.textContent ?? ""));
    expect(runBtn).toBeTruthy();
    await act(async () => runBtn!.click());
    expect(host.textContent?.length).toBeGreaterThan(20);
    unmount();
  });

  it("renders GitBranchLab, HttpArchitectureLab, LiveUiLab, and FigCraftLab", async () => {
    const onUse = vi.fn();

    const git = await renderNode(<GitBranchLab onUseAnswer={onUse} />);
    expect(git.host.textContent?.length).toBeGreaterThan(20);
    git.unmount();

    const http = await renderNode(<HttpArchitectureLab onUseAnswer={onUse} />);
    const simBtn = [...http.host.querySelectorAll("button")].find((b) => /simular|simulate|send/i.test(b.textContent ?? ""));
    if (simBtn) await act(async () => simBtn.click());
    expect(http.host.textContent?.length).toBeGreaterThan(20);
    http.unmount();

    const live = await renderNode(<LiveUiLab onUseAnswer={onUse} />);
    expect(live.host.querySelector('[data-testid="live-ui-lab"]')).toBeTruthy();
    expect(live.host.querySelector("iframe")).toBeTruthy();
    live.unmount();

    const fig = await renderNode(<FigCraftLab onUseAnswer={onUse} />);
    expect(fig.host.textContent?.length).toBeGreaterThan(20);
    fig.unmount();
  });

  it("renders SpecializedLabHost in collapsible mode and expands on click", async () => {
    const { host, unmount } = await renderNode(<SpecializedLabHost lab="git" collapsible />);
    const toggle = host.querySelector("button");
    expect(toggle).toBeTruthy();
    await act(async () => toggle!.click());
    for (let i = 0; i < 100; i += 1) {
      if (!host.textContent?.includes("Cargando")) break;
      await act(async () => {
        await new Promise((r) => setTimeout(r, 10));
      });
    }
    expect(host.textContent?.length).toBeGreaterThan(20);
    unmount();
  });
});
