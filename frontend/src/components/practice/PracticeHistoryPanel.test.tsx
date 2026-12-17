// @vitest-environment jsdom
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { api } from "../../lib/bridge";
import { usePracticeHistory } from "../../store/practiceHistory";
import { useStudyVersion } from "../../store/studyVersion";
import { PracticeHistoryPanel } from "./PracticeHistoryPanel";
(globalThis as any).IS_REACT_ACT_ENVIRONMENT = true;
let container: HTMLDivElement; let root: Root;
const settle = async () => { await act(async () => { await Promise.resolve(); }); };
beforeEach(() => { container = document.createElement("div"); document.body.appendChild(container); root = createRoot(container); usePracticeHistory.setState({open:true}); });
afterEach(() => { act(() => root.unmount()); container.remove(); vi.restoreAllMocks(); });
it("muestra el historial completo con resultados y detalles y se actualiza tras calificar", async () => {
  const history = {title:"Sumas",rubric:["Calcula bien"],attempts:[
    {at:"2026-12-10T11:00:00",score:20,verdict:"incorrect",answer:"2+2=5",feedback:"Revisa la suma",errors:[{category:"calculation",description:"Suma incorrecta",fix:"Suma otra vez"}],rubric:[false],counted:false,no_count_reason:"Usó ayuda"},
    {at:"2026-12-11T11:00:00",score:95,verdict:"correct",answer:"2+2=4",feedback:"Correcto",errors:[],rubric:[true]}]};
  const fetch = vi.spyOn(api,"practiceHistory").mockResolvedValue(history as any);
  await act(async () => { root.render(<PracticeHistoryPanel path="a.md" />); }); await settle();
  expect(container.textContent).toContain("Intento 1 · No aprobado");
  expect(container.textContent).toContain("Intento 2 · Aprobado");
  expect(container.textContent).toContain("2+2=5");
  expect(container.textContent).toContain("Usó ayuda");
  act(() => useStudyVersion.getState().bump()); await settle();
  expect(fetch).toHaveBeenCalledTimes(2);
  act(() => container.querySelector<HTMLButtonElement>('button[aria-label="Cerrar historial"]')!.click());
  expect(usePracticeHistory.getState().open).toBe(false);
});
it("indica si no hay intentos", async () => {
  vi.spyOn(api,"practiceHistory").mockResolvedValue({title:"Vacío",rubric:[],attempts:[]} as any);
  await act(async () => { root.render(<PracticeHistoryPanel path="a.md" />); }); await settle();
  expect(container.textContent).toContain("Todavía no hay intentos calificados");
});

it("al cambiar de ejercicio consulta su propio historial", async () => {
  const load = vi.spyOn(api,"practiceHistory").mockImplementation(async (path) => ({ title:path, rubric:[], attempts:[] }));
  await act(async () => { root.render(<PracticeHistoryPanel path="primero.md" />); }); await settle();
  expect(container.textContent).toContain("primero.md");
  await act(async () => { root.render(<PracticeHistoryPanel path="segundo.md" />); }); await settle();
  expect(container.textContent).toContain("segundo.md");
  expect(load).toHaveBeenLastCalledWith("segundo.md");
});
