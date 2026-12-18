// @vitest-environment jsdom
import { act } from "react";
import { createRoot } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { AtomicWebPasteModal } from "./AtomicWebPasteModal";

(globalThis as unknown as { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const mockAtomicCreatePhase = vi.fn();
const mockAtomicCreateAtom = vi.fn();
const mockAtomicAddExercise = vi.fn();
const mockToast = vi.fn();

vi.mock("../../store/app", () => ({
  useApp: (selector: (s: { toast: typeof mockToast }) => unknown) => selector({ toast: mockToast }),
}));
vi.mock("../../store/mentorTesting", () => ({
  useMentorTesting: (selector: (s: { enabled: boolean }) => unknown) => selector({ enabled: false }),
}));
vi.mock("../../lib/bridge", () => ({
  api: {
    atomicCreatePhase: (...args: unknown[]) => mockAtomicCreatePhase(...args),
    atomicCreateAtom: (...args: unknown[]) => mockAtomicCreateAtom(...args),
    atomicAddExercise: (...args: unknown[]) => mockAtomicAddExercise(...args),
  },
}));

const TARGET = {
  space: "Programación",
  area: "Databases",
  phaseTitle: "Phase 04 - Relational model",
  phaseOrder: 4,
  title: "6.2.4 Text and string data types",
  atomOrder: 2,
  language: "sql",
  prerequisites: ["6.2.3 Decimal types"],
};

const VALID_PASTE = `
## 1. TEORÍA
### Concepto
TEXT y VARCHAR en PostgreSQL almacenan cadenas de longitud variable sin desperdiciar espacio en disco y con el mismo rendimiento interno.

### Ejemplo
\`\`\`sql
CREATE TABLE users (id INT PRIMARY KEY, email VARCHAR(255) NOT NULL, bio TEXT);
\`\`\`

### Trampa común
Usar CHAR(n) rellena con espacios en blanco innecesarios y complica comparaciones.

## 2. EJERCICIO 1 (Guiado)
### Título
Crear tabla de perfiles
### Enunciado
Crea la tabla profiles con id INT PRIMARY KEY, username VARCHAR(50) NOT NULL UNIQUE y bio TEXT.
### Solución
CREATE TABLE profiles (id INT PRIMARY KEY, username VARCHAR(50) NOT NULL UNIQUE, bio TEXT);

## 3. EJERCICIO 2 (Práctica)
### Título
Normalizar emails con LOWER y TRIM
### Enunciado
Devuelve id y LOWER(TRIM(email)) AS clean_email de la tabla users ordenados por id ASC.
### Solución
SELECT id, LOWER(TRIM(email)) AS clean_email FROM users ORDER BY id ASC;
`.trim();

function setNativeValue(el: HTMLTextAreaElement, value: string) {
  const setter = Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, "value")?.set;
  setter?.call(el, value);
  el.dispatchEvent(new Event("input", { bubbles: true }));
}

describe("AtomicWebPasteModal — Copy/Paste Theory + Exercises & Standard Template Guard", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockAtomicCreatePhase.mockResolvedValue({ folder: "Programación/_atomic/Databases/Phase 04", title: TARGET.phaseTitle, order: 4 });
    mockAtomicCreateAtom.mockResolvedValue({ folder: "Programación/_atomic/Databases/Phase 04/A02", atomFile: "atom.md", atomId: "a02" });
    mockAtomicAddExercise.mockResolvedValue({ rel: "Ejercicios/ej2.md", noteId: "n2" });
  });

  afterEach(() => {
    document.body.innerHTML = "";
  });

  it("blocks saving arbitrary text that does not follow the standard template", async () => {
    const host = document.createElement("div");
    document.body.appendChild(host);
    const root = createRoot(host);
    const onSaved = vi.fn();

    await act(async () => {
      root.render(
        <AtomicWebPasteModal
          title="Generate Atomic Topic"
          space="Programación"
          agentPrompt="agent"
          target={TARGET}
          onClose={vi.fn()}
          onSaved={onSaved}
        />,
      );
    });

    const theoryTa = host.querySelector('[data-testid="atomic-theory-textarea"]') as HTMLTextAreaElement;
    await act(async () => setNativeValue(theoryTa, "Texto cualquiera sin plantilla ni secciones."));

    const saveBtn = host.querySelector('[data-testid="atomic-web-save-btn"]') as HTMLButtonElement;
    await act(async () => saveBtn.click());

    expect(host.querySelector('[data-testid="atomic-template-errors"]')).toBeTruthy();
    expect(mockAtomicCreatePhase).not.toHaveBeenCalled();
    expect(mockAtomicCreateAtom).not.toHaveBeenCalled();
    expect(mockAtomicAddExercise).not.toHaveBeenCalled();
    expect(onSaved).not.toHaveBeenCalled();
  });

  it("auto-fills from a valid Web Chat response and creates theory + all exercises via API", async () => {
    const host = document.createElement("div");
    document.body.appendChild(host);
    const root = createRoot(host);
    const onSaved = vi.fn();
    const onClose = vi.fn();

    await act(async () => {
      root.render(
        <AtomicWebPasteModal
          title="Generate Atomic Topic"
          space="Programación"
          agentPrompt="agent"
          target={TARGET}
          onClose={onClose}
          onSaved={onSaved}
        />,
      );
    });

    const fullTa = host.querySelector('[data-testid="atomic-full-paste-textarea"]') as HTMLTextAreaElement;
    await act(async () => setNativeValue(fullTa, VALID_PASTE));

    const autoFillBtn = host.querySelector('[data-testid="atomic-autofill-btn"]') as HTMLButtonElement;
    await act(async () => autoFillBtn.click());

    expect(host.querySelector('[data-testid="atomic-template-status"]')?.textContent).toContain("Plantilla estándar válida");

    const saveBtn = host.querySelector('[data-testid="atomic-web-save-btn"]') as HTMLButtonElement;
    await act(async () => saveBtn.click());

    expect(mockAtomicCreatePhase).toHaveBeenCalledTimes(1);
    expect(mockAtomicCreateAtom).toHaveBeenCalledTimes(1);
    expect(mockAtomicCreateAtom.mock.calls[0]?.[0]).toMatchObject({
      area: "Databases",
      title: TARGET.title,
      starterExercise: { title: "Crear tabla de perfiles", mode: "guided" },
    });
    expect(mockAtomicAddExercise).toHaveBeenCalledTimes(1);
    expect(mockAtomicAddExercise.mock.calls[0]?.[0]).toMatchObject({
      atomFolder: "Programación/_atomic/Databases/Phase 04/A02",
      title: "Normalizar emails con LOWER y TRIM",
      mode: "practice",
    });
    expect(onSaved).toHaveBeenCalledTimes(1);
    expect(onClose).toHaveBeenCalledTimes(1);
  });
});
