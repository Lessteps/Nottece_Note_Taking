// @vitest-environment jsdom
//
// La tira de lanzadores del borde derecho. Sus botones son las caras del mismo
// panel: el asistente, las paginas del navegador (dentro del panel, nunca en una
// columna aparte) y el esquema de la nota, que solo tiene sentido con una nota
// abierta. Y una puerta que solo existe en Ejercicio: el esquema muscular.

(globalThis as unknown as { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

import { beforeEach, describe, expect, it } from "vitest";
import { act } from "react";
import { createRoot } from "react-dom/client";
import { useApp } from "../../store/app";
import { useAssistant } from "../../store/assistant";
import { useWebPages } from "../../store/webPages";
import { PanelLaunchers } from "./PanelLaunchers";

let container: HTMLDivElement;

function mount(module = "notas") {
  container = document.createElement("div");
  document.body.appendChild(container);
  act(() => {
    createRoot(container).render(<PanelLaunchers module={module} />);
  });
}

const byLabel = (label: string) => container.querySelector<HTMLButtonElement>(`button[aria-label="${label}"]`)!;

beforeEach(() => {
  localStorage.clear();
  useWebPages.setState({ pages: [{ id: "a", url: "https://a.test", title: "A" }], activeId: "a", open: false });
  useApp.setState({ module: "notas", inspectorOpen: false, active: null, info: null });
  useAssistant.setState({ open: false });
});

describe("PanelLaunchers", () => {
  it("las tres caras del panel son excluyentes", () => {
    mount("web");
    // El asistente abierto: el globo lo cierra y trae las páginas al panel.
    act(() => {
      useAssistant.setState({ open: true });
    });
    act(() => {
      byLabel("Navegador Web").click();
    });
    expect(useAssistant.getState().open).toBe(false);
    expect(useWebPages.getState().open).toBe(true);

    // El esquema de la nota cierra las páginas.
    act(() => {
      useApp.setState({ active: "Matemáticas/nota.md" });
    });
    act(() => {
      byLabel("Esquema de la nota").click();
    });
    expect(useWebPages.getState().open).toBe(false);
    expect(useApp.getState().inspectorOpen).toBe(true);
  });

  it("opens the browser from any module, leaving the panel as it was", () => {
    useApp.setState({ openTabs: [], activeTabId: null });
    useAssistant.setState({ open: true });
    mount();
    expect(byLabel("Navegador Web").getAttribute("aria-current")).toBeNull();
    act(() => byLabel("Navegador Web").click());
    expect(useApp.getState().activeTabId).toBe("module:web");
    expect(useAssistant.getState().open).toBe(true);
    expect(useWebPages.getState().open).toBe(false);
  });

  it("has no globe without the browser", () => {
    useApp.setState({ info: { web_available: false } as never });
    mount();
    expect(byLabel("Navegador Web")).toBeNull();
    expect(byLabel("Tienda")).not.toBeNull();
  });

  it("shows and hides the list of pages once in the browser", () => {
    mount("web");
    expect(byLabel("Navegador Web").getAttribute("aria-current")).toBe("page");
    expect(byLabel("Navegador Web").getAttribute("aria-pressed")).toBe("false");
    act(() => byLabel("Navegador Web").click());
    expect(useWebPages.getState().open).toBe(true);
    expect(byLabel("Navegador Web").getAttribute("aria-pressed")).toBe("true");
    act(() => byLabel("Navegador Web").click());
    expect(useWebPages.getState().open).toBe(false);
  });

  it("says how many pages the panel holds", () => {
    mount();
    expect(byLabel("Navegador Web").textContent).toContain("1");
  });

  it("keeps the outline button for notes that exist", () => {
    mount();
    const outline = byLabel("Esquema de la nota");
    expect(outline.disabled).toBe(true);
    expect(outline.title).toContain("abre una nota primero");

    act(() => {
      useApp.setState({ active: "Matemáticas/1 Aritmética/1.1 Números.md" });
    });
    const enabled = byLabel("Esquema de la nota");
    expect(enabled.disabled).toBe(false);

    act(() => {
      enabled.click();
    });
    expect(useApp.getState().inspectorOpen).toBe(true);
  });

  it("opens the assistant on its own button", () => {
    mount();
    act(() => {
      byLabel("Asistente IA").click();
    });
    expect(useAssistant.getState().open).toBe(true);
  });

  it("el esquema muscular es de Ejercicio, y cierra las otras caras", () => {
    mount("finanzas");
    expect(container.querySelector('button[aria-label="Esquema muscular"]')).toBeNull();

    mount("ejercicio");
    act(() => {
      useAssistant.setState({ open: true });
    });
    act(() => {
      byLabel("Esquema muscular").click();
    });
    expect(useApp.getState().muscleOpen).toBe(true);
    expect(useAssistant.getState().open).toBe(false);

    // Y al revés: otra cara se lleva el panel.
    act(() => {
      byLabel("Asistente IA").click();
    });
    expect(useApp.getState().muscleOpen).toBe(false);
  });
});

describe("PanelLaunchers: Calendario", () => {
  it.each(["notas", "home", "ejercicio", "mentor", "calendario"])("opens the calendar from %s", (module) => {
    useApp.setState({ openTabs: [], activeTabId: null });
    mount(module);
    expect(byLabel("Calendario").getAttribute("aria-current")).toBe(module === "calendario" ? "page" : null);
    act(() => byLabel("Calendario").click());
    expect(useApp.getState().activeTabId).toBe("module:calendario");
  });

  it("is there too for whoever had already ordered the buttons", () => {
    localStorage.setItem("nv.launcherOrder", JSON.stringify(["pages", "assistant"]));
    mount();
    expect(byLabel("Calendario")).not.toBeNull();
  });
});

describe("PanelLaunchers: Tienda", () => {
  it.each(["notas", "home", "ejercicio", "mentor", "tienda"])("opens the store from %s, in the eighth place", (module) => {
    useApp.setState({ openTabs: [], activeTabId: null });
    mount(module);
    const labels = [...container.querySelectorAll("aside button")].map((b) => b.getAttribute("aria-label"));
    // Or the last one, where there are fewer buttons.
    expect(labels.indexOf("Tienda")).toBe(Math.min(7, labels.length - 1));
    expect(byLabel("Tienda").getAttribute("aria-current")).toBe(module === "tienda" ? "page" : null);
    act(() => byLabel("Tienda").click());
    expect(useApp.getState().activeTabId).toBe("module:tienda");
  });

  it("stays where the person drags it", () => {
    localStorage.setItem("nv.launcherOrder", JSON.stringify(["store", "assistant"]));
    mount();
    expect(container.querySelector("aside button")?.getAttribute("aria-label")).toBe("Tienda");
  });
});

describe("PanelLaunchers: what is not here", () => {
  it.each(["notas", "home", "mentor"])("has no Mentor nor screenshot button in %s, not even in an order saved with them", (module) => {
    localStorage.setItem("nv.launcherOrder", JSON.stringify(["mentor", "capture", "assistant"]));
    mount(module);
    const labels = [...container.querySelectorAll("aside button")].map((b) => b.getAttribute("aria-label"));
    expect(labels[0]).toBe("Asistente IA");
    // The Mentor opens from the left bar, and the instructions for the AI are in Settings.
    for (const gone of ["Mentor", "Captura de pantalla", "Skills"]) expect(labels).not.toContain(gone);
  });
});
