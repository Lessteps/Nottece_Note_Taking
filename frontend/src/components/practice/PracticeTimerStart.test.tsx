// @vitest-environment jsdom
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { api } from "../../lib/bridge";
import { PracticeView } from "./PracticeView";
(globalThis as any).IS_REACT_ACT_ENVIRONMENT = true;
let container: HTMLDivElement;
let root: Root;
const note = { path:"tema/a.md", modified:0 } as any;
function codeExercise(draft = "") { return { path:note.path,note_id:"a",title:"Ejercicio",subject:"programming",discipline:"Programación",skill:"",mode:{id:"implement",label:"Implementar",answer_kind:"code"},difficulty:1,level:"",assistance:"helper",timer:{kind:"stopwatch",seconds:0,break_seconds:0},statement:"Escribe",code:"print(1)",code_lang:"python",run_language:"python",hints:[],has_solution:false,rubric:[],drill:null,draft,history:[],pending:null }; }
const button = (name: string) => [...container.querySelectorAll("button")].find((b) => b.title === name || b.textContent?.includes(name))!;
const code = () => container.querySelector<HTMLTextAreaElement>('textarea[aria-label="Code editor"]')!;
async function mount(draft = "") {
  vi.spyOn(api, "practiceLoad").mockResolvedValue(codeExercise(draft) as any);
  vi.spyOn(api, "practiceSaveDraft").mockResolvedValue({} as any);
  await act(async () => { root.render(<PracticeView note={note} />); });
  vi.useFakeTimers();
}
function advance(ms: number) { act(() => { vi.advanceTimersByTime(ms); }); }
function input(value: string, inputType: string) {
  act(() => {
    Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype,"value")!.set!.call(code(), value);
    code().dispatchEvent(new InputEvent("input", { bubbles:true, inputType, data:inputType.startsWith("insert") ? value.slice(-1) : null }));
  });
}
beforeEach(() => { container=document.createElement("div"); document.body.appendChild(container); root=createRoot(container); });
afterEach(() => { act(() => root.unmount()); container.remove(); vi.useRealTimers(); vi.restoreAllMocks(); });
it("espera al primer carácter, no empieza al cargar el código y respeta la pausa", async () => {
  await mount();
  advance(3000); expect(container.textContent).toContain("00:00");
  act(() => code().focus()); advance(2000); expect(container.textContent).toContain("00:00");
  act(() => button("Cargar código del enunciado").click()); advance(2000); expect(container.textContent).toContain("00:00");
  input("print(1", "deleteContentBackward"); advance(1000); expect(container.textContent).toContain("00:00");
  input("print(1)", "insertText"); advance(2000); expect(container.textContent).toContain("00:02");
  act(() => button("Pausar").click()); advance(2000); expect(container.textContent).toContain("00:02");
  input("print(1) ", "insertText"); advance(2000); expect(container.textContent).toContain("00:02");
});
it("el primer carácter también inicia con un borrador y al insertar un par automático", async () => {
  await mount("print"); advance(2000); expect(container.textContent).toContain("00:00");
  const editor = code(); editor.setSelectionRange(5,5);
  act(() => editor.dispatchEvent(new KeyboardEvent("keydown", {key:"(",bubbles:true,cancelable:true})));
  advance(1000); expect(container.textContent).toContain("00:01");
});

it("no reinicia automáticamente si se pausa antes del primer segundo", async () => {
  await mount(); input("x", "insertText");
  act(() => button("Pausar").click()); input("xy", "insertText");
  advance(2000); expect(container.textContent).toContain("00:00");
  act(() => button("Iniciar").click()); advance(1000); expect(container.textContent).toContain("00:01");
});
