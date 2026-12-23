// @vitest-environment jsdom
//
// El Mentor vive en el riel de iconos del lado derecho, no dentro del asistente: el panel del
// asistente ya no trae ningún acceso a él (ni en la cabecera ni en el mensaje de bienvenida).

(globalThis as unknown as { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
(window as unknown as { nv: unknown }).nv = { invoke: async () => ({}) };

import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { useAssistant } from "../../store/assistant";
import { useApp } from "../../store/app";
import { useAssistantChoice } from "../../store/assistantChoice";
import { AssistantPanel } from "./AssistantPanel";

let host: HTMLDivElement;
let root: Root;

beforeEach(() => {
  host = document.createElement("div");
  document.body.appendChild(host);
  root = createRoot(host);
  useAssistant.setState({ open: true });
  useApp.setState({ module: "notas" });
});
afterEach(() => {
  act(() => root.unmount());
  host.remove();
});

describe("AssistantPanel", () => {
  it("no contiene accesos al Mentor", async () => {
    await act(async () => {
      root.render(<AssistantPanel />);
    });
    expect(host.textContent).toContain("Pregunta sobre la nota abierta");
    expect(host.textContent).not.toMatch(/Mentor/);
    expect(host.querySelector('[title*="Mentor"]')).toBeNull();
  });

  it("despacha a ExerciseCoachAssistant cuando el módulo activo es 'ejercicio'", async () => {
    useApp.setState({ module: "ejercicio" });
    await act(async () => {
      root.render(<AssistantPanel />);
    });
    await vi.waitFor(() => expect(host.textContent).toContain("Coach de Entrenamiento"));
    expect(host.textContent).not.toContain("Pregunta sobre la nota abierta");
  });

  it("despacha a FinanceCoachAssistant cuando el módulo activo es 'finanzas'", async () => {
    useApp.setState({ module: "finanzas" });
    await act(async () => {
      root.render(<AssistantPanel />);
    });
    await vi.waitFor(() => expect(host.textContent).toContain("Asesor Financiero"));
    expect(host.textContent).not.toContain("Pregunta sobre la nota abierta");
  });

  it("despacha a NutritionCoachAssistant cuando el módulo activo es 'alimentacion'", async () => {
    useApp.setState({ module: "alimentacion" });
    await act(async () => {
      root.render(<AssistantPanel />);
    });
    await vi.waitFor(() => expect(host.textContent).toContain("Asesor Nutricional"));
    expect(host.textContent).not.toContain("Pregunta sobre la nota abierta");
  });

  it("sin asistente propio dice que es el general, sin aparentar que conoce el módulo", async () => {
    useApp.setState({ module: "tareas" });
    await act(async () => {
      root.render(<AssistantPanel />);
    });
    expect(host.querySelector("[data-testid=assistant-name]")!.textContent).toBe("Asistente general");
    expect(host.textContent).toContain("no los datos de esta sección");
    expect(host.querySelector("textarea")!.placeholder).toBe("Pregunta lo que quieras…");
  });

  it("deja elegir otro asistente sin salir del módulo", async () => {
    useApp.setState({ module: "tareas" });
    await act(async () => {
      root.render(<AssistantPanel />);
    });
    await act(async () => useAssistantChoice.getState().pick("finanzas"));
    await vi.waitFor(() => expect(host.textContent).toContain("Asesor Financiero"));
    expect(useApp.getState().module).toBe("tareas");
  });
});
