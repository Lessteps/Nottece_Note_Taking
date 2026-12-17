// @vitest-environment jsdom
import { act } from "react";
import { createRoot } from "react-dom/client";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { api } from "../../lib/bridge";
import { rememberPracticeSession } from "../../lib/practiceNavigation";
import { useApp } from "../../store/app";
import { PracticeView } from "./PracticeView";
(globalThis as any).IS_REACT_ACT_ENVIRONMENT = true;
let container: HTMLDivElement;
let root: ReturnType<typeof createRoot>;
const flush = async () => { await act(async () => { await new Promise((resolve) => setTimeout(resolve, 0)); }); };
const button = (text: string) => [...container.querySelectorAll("button")].find((b) => b.textContent?.includes(text))!;
beforeEach(() => {
  sessionStorage.clear();
  Element.prototype.scrollIntoView = vi.fn();
  useApp.setState({ vault: "test-vault" });
  vi.spyOn(api, "practiceLoad").mockResolvedValue({ path:"topic/a.md", note_id:"a", title:"Ejercicio", subject:"general", discipline:"General", skill:"", mode:{id:"solve",label:"Resolver",answer_kind:"text"}, difficulty:1,level:"",assistance:"helper",timer:{kind:"off",seconds:0,break_seconds:0},statement:"Responde",code:"",code_lang:"",run_language:"",hints:[],has_solution:false,rubric:[],drill:null,draft:"mi respuesta",history:[],pending:null } as any);
  vi.spyOn(api, "practiceGrade").mockResolvedValue({graded:true,result:{score:80,verdict:"partial",rubric:[],errors:[],feedback:"Bien",next_step:"Sigue",example:""},quality:null,history:[]} as any);
  vi.spyOn(api, "studyTopicGet").mockResolvedValue({is_topic:true,folder:"topic",exercises:[{path:"topic/a.md",skill_id:"solve",difficulty:1},{path:"topic/b.md",skill_id:"solve",difficulty:1}]} as any);
  vi.spyOn(api, "studyViewEnsure").mockResolvedValue({ok:true,kind:"practica",path:"topic/topic.practica.md",created:[]} as any);
  vi.spyOn(useApp.getState(), "openNote").mockResolvedValue(undefined);
  container=document.createElement("div"); document.body.appendChild(container); root=createRoot(container);
});
afterEach(() => { act(() => root.unmount()); container.remove(); vi.restoreAllMocks(); });
it("tras calificar abre el siguiente de la sesión y el menú del tema", async () => {
  rememberPracticeSession("test-vault", [{path:"topic/a.md"},{path:"topic/c.md"}]);
  await act(async () => { root.render(<PracticeView note={{path:"topic/a.md",modified:0} as any} />); });
  expect(button("Ir al siguiente ejercicio")).toBeUndefined();
  await act(async () => { button("Entregar para corrección").click(); });
  await flush();
  expect(button("Ir al siguiente ejercicio").disabled).toBe(false);
  await act(async () => { button("Ir al siguiente ejercicio").click(); });
  expect(useApp.getState().openNote).toHaveBeenCalledWith("topic/c.md");
  await act(async () => { button("Ir al menú de práctica").click(); });
  expect(useApp.getState().openNote).toHaveBeenCalledWith("topic/topic.practica.md");
});
it("al terminar la sesión desactiva siguiente sin saltar a otro ejercicio", async () => {
  rememberPracticeSession("test-vault", [{path:"topic/a.md"}]);
  await act(async () => { root.render(<PracticeView note={{path:"topic/a.md",modified:0} as any} />); });
  await act(async () => { button("Entregar para corrección").click(); }); await flush();
  expect(button("Ir al siguiente ejercicio").disabled).toBe(true);
  expect(container.textContent).toContain("No hay otro ejercicio en esta selección");
});

it("usa el orden de la carpeta y muestra su lista si no hay menú de tema", async () => {
  vi.mocked(api.studyTopicGet).mockResolvedValue({is_topic:false,folder:""} as any);
  const next = vi.fn(), menu = vi.fn();
  await act(async () => { root.render(<PracticeView note={{path:"topic/a.md",modified:0} as any} inExerciseFolder onNextExercise={next} onPracticeMenu={menu} />); });
  await act(async () => { button("Entregar para corrección").click(); }); await flush();
  await act(async () => { button("Ir al siguiente ejercicio").click(); button("Ver lista de ejercicios").click(); });
  expect(next).toHaveBeenCalledOnce(); expect(menu).toHaveBeenCalledOnce();
});
it("si el ejercicio se abrió directamente sigue la misma competencia", async () => {
  await act(async () => { root.render(<PracticeView note={{path:"topic/a.md",modified:0} as any} />); });
  await act(async () => { button("Entregar para corrección").click(); }); await flush();
  await act(async () => { button("Ir al siguiente ejercicio").click(); });
  expect(useApp.getState().openNote).toHaveBeenCalledWith("topic/b.md");
});
