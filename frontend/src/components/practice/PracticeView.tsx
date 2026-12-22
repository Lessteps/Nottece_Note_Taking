import { usePracticeHistory } from "../../store/practiceHistory";
import { nextInPracticeSession, nextInTopic } from "../../lib/practiceNavigation";
// Exercise notes (type: exercise) open here in reading mode: statement,
// answer, hints, timer, AI grading and the attempt history.

import {
  BookOpen, Bug, ClipboardPaste, Eye, FileOutput, Lightbulb, Pause, Pencil, PenTool, Play, RotateCcw, Send, SlidersHorizontal, Sparkles, Timer, X,
} from "lucide-react";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { api } from "../../lib/bridge";
import { copyText, readClipboard } from "../../lib/clipboard";
import { answerAsCode, firstFencedCode, openCodePanel } from "../../lib/codeBridge";
import { display, initialTimer, tick, type TimerState } from "../../lib/practiceTimer";
import { DEFAULT_CODE, useCodePanel } from "../../store/codePanel";
import type { PracticeExercise, PracticeGraded, PracticeWaiting } from "../../lib/types";
import { useApp, type OpenNote } from "../../store/app";
import { useRouteReview } from "../../store/routeReview";
import { cn, confirmAction } from "../ui";
import { useStudyVersion } from "../study/StudyPanel";
import { AudioClip } from "./AudioClip";
import { DrillPanel } from "./DrillPanel";
import { ConceptQuizPanel } from "./ConceptQuizPanel";
import { ProjectStructureLab } from "./ProjectStructureLab";
import { PracticeCodeEditor } from "./PracticeCodeEditor";
import { openInkPad, registerAnswerTarget } from "./inkBridge";
import { beep, md, ResultCard } from "./common";

const SUBJECTS: Record<string, string> = { mathematics: "Mathematics", programming: "Programming", english: "English", general: "General" };
const PLACEHOLDERS: Record<string, string> = {
  prove: "Write the proof step by step, justifying each step.",
  process: "Write the step-by-step solution, justifying each transformation.",
  counterexample: "Give the concrete counterexample and show it satisfies the hypotheses while breaking the conclusion.",
  true_false: "Write \"True\" or \"False\" and justify with a proof or counterexample.",
  find_error: "Point out where the error is, why it is wrong, and how to fix it.",
  explain: "Explain it in your own words, as if teaching a beginner, with your own example.",
  debug: "For each bug: line, root cause, and fix. Start with your hypothesis.",
  refactor: "Write the refactored code and explain what you improved and why.",
  design: "Write your design (schema, types, constraints, or SQL) and justify key decisions.",
  commands: "Write the command sequence, one per line, with a brief comment explaining why.",
  project_structure: "Write the folder/file layout and environment setup commands in order.",
  pg_quiz: "Write your option (A–D) and justify your choice for each question.",
  implement: "Write your code here. Test it with Run Code; when you submit, the AI judge grades your logic and output.",
  writing: "Write your text here.",
  rewrite: "Rewrite each sentence correctly, one per line.",
  translate: "Write your translation here.",
  cloze: "Write the missing words in order, one per line.",
};

const PROMPT_TEMPLATE_MARKERS = [
  "English, 2-5 sentences, teacher voice",
  "English, one concrete action",
  "Spanish, 2-5 sentences, teacher voice",
  "Spanish, one concrete action",
  "short corrected snippet (code, SQL, command, formula or sentence)",
  "exact anchor text from the list",
];

/** The clipboard often still holds the copied prompt (with its JSON example) when the learner pastes. */
function looksLikeGradingPrompt(text: string, prompt?: string): boolean {
  const value = text.trim();
  if (!value) return false;
  const copied = String(prompt ?? "").trim();
  if (copied && value === copied) return true;
  const lower = value.toLowerCase();
  return PROMPT_TEMPLATE_MARKERS.some((marker) => lower.includes(marker.toLowerCase()));
}


export function PracticeView({ note, onNextExercise, onPracticeMenu, inExerciseFolder = false }: { note: OpenNote; onNextExercise?: () => void; onPracticeMenu?: () => void; inExerciseFolder?: boolean }) {
  const toast = useApp((s) => s.toast);
  const reviewMode = useRouteReview((s) => s.enabled);
  const [ex, setEx] = useState<PracticeExercise | null>(null);
  const [error, setError] = useState("");
  const [answer, setAnswer] = useState("");
  const [hints, setHints] = useState(0);
  const [solution, setSolution] = useState<string | null>(null);
  const [solutionSeen, setSolutionSeen] = useState(false);
  const [showSolution, setShowSolution] = useState(false);
  const [result, setResult] = useState<PracticeGraded | null>(null);
  const [navigation, setNavigation] = useState<{ next: string; menu: string; ready: boolean }>({ next: "", menu: "", ready: false });
  const [pending, setPending] = useState<PracticeWaiting | null>(null);
  const [busy, setBusy] = useState(false);
  const [status, setStatus] = useState<{ text: string; error?: boolean } | null>(null);
  const [timer, setTimer] = useState<TimerState>(initialTimer);
  const [running, setRunning] = useState(false);
  const timerStarted = useRef(false);
  const [interactiveMode, setInteractiveMode] = useState(true);
  const [showTheory, setShowTheory] = useState(false);
  const [theoryText, setTheoryText] = useState<string | null>(null);
  const [theoryLoading, setTheoryLoading] = useState(false);
  const secondsOverride = useRef<number | null>(null);
  const draftTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const rel = note.path;
  const helperChoice = sessionStorage.getItem(`nv.practice.helper:${rel}`);
  useEffect(() => {
    const context = { path: rel, owner: useApp.getState().active };
    usePracticeHistory.getState().setContext(context);
    return () => { if (usePracticeHistory.getState().context === context) usePracticeHistory.getState().setContext(null); };
  }, [rel]);

  const toggleTheory = async () => {
    if (showTheory) {
      setShowTheory(false);
      return;
    }
    setShowTheory(true);
    if (!theoryText) {
      setTheoryLoading(true);
      try {
        const topicFolder = rel.replace(/\/Ejercicios\/.*$/, "");
        const topicName = topicFolder.split("/").pop() || "";
        const theoryPath = `${topicFolder}/${topicName}.md`;
        const data = await api.readNote(theoryPath);
        setTheoryText(data?.raw || "No se encontró el archivo de teoría.");
      } catch {
        setTheoryText("No se pudo cargar la nota de teoría.");
      } finally {
        setTheoryLoading(false);
      }
    }
  };

  const load = useCallback(async () => {
    try {
      const data = await api.practiceLoad(rel);
      setEx(data);
      setError("");
      setAnswer(data.pending?.answer ?? data.draft);
      setHints(data.pending?.hints_used ?? 0);
      setSolutionSeen(data.pending?.solution_seen ?? false);
      secondsOverride.current = data.pending ? data.pending.seconds : null;
      setResult(null);
      setSolution(null);
      setShowSolution(false);
      setTimer(initialTimer());
      timerStarted.current = false;
      setRunning(false);
      if (data.pending) {
        setPending({ graded: false, request: data.pending.id, prompt: data.pending.prompt });
        setStatus({ text: `Tienes una corrección pendiente (${data.pending.id}). Aparecerá aquí sola cuando la IA escriba la respuesta; también puedes pegarla o descartar la solicitud.` });
      } else {
        setPending(null);
        setStatus(null);
      }
    } catch (e) {
      setError((e as Error).message);
    }
    // The note's text is the source: reload when it changes.
  }, [rel]);

  useEffect(() => {
    void load();
  }, [load, note.modified]);

  // Clock.
  useEffect(() => {
    if (!running || !ex) return;
    const id = setInterval(() => {
      setTimer((s) => {
        const r = tick(ex.timer, s);
        if (r.alarm) {
          beep();
          setStatus({ text: "Se acabó el tiempo previsto. Puedes seguir: el tiempo extra también se registra." });
        }
        return r.state;
      });
    }, 1000);
    return () => clearInterval(id);
  }, [running, ex]);

  const finish = (r: PracticeGraded) => {
    useStudyVersion.getState().bump();
    setResult(r);
    setPending(null);
    setRunning(false);
    secondsOverride.current = null;
    if (r.solution !== undefined) {
      setSolution(r.solution);
      setShowSolution(true);
    }
    setEx((cur) => (cur ? { ...cur, history: r.history, pending: null } : cur));
    setStatus(r.submissionError ? { text: `La entrega se calificó, pero no se pudo guardar su carpeta: ${r.submissionError}`, error: true } : { text: r.submissionPath ? `Corregido. Entrega guardada en ${r.submissionPath}.` : "Corregido y guardado en tu historial de práctica." });
  };

  const handle = (r: PracticeGraded | PracticeWaiting) => {
    if (r.graded) finish(r);
    else if (!r.waiting) setPending(r);
  };

  // A handoff/agent request: wait for the agent's response file.
  useEffect(() => {
    const req = pending?.request;
    if (!req) return;
    let inFlight = false;
    let active = true;
    const check = () => {
      if (inFlight || !active) return;
      inFlight = true;
      api.practiceReply(rel, req).then((reply) => { if (active) handle(reply); }).catch((e: Error) => {
        if (!active) return;
        setStatus({ text: e.message, error: true });
        // Keep waiting while the request is still pending: a malformed or echoed
        // response can be rewritten by the agent. Only stop on a stale request.
        if (/ya no está pendiente|Solicitud inválida/i.test(e.message)) {
          setPending(null);
        }
      }).finally(() => { inFlight = false; });
    };
    check();
    const id = setInterval(check, 3000);
    // The learner pastes the prompt, switches to the agent, then comes back: check
    // as soon as the window is focused again instead of waiting for the next tick.
    const onFocus = () => check();
    window.addEventListener("focus", onFocus);
    document.addEventListener("visibilitychange", onFocus);
    return () => {
      active = false;
      clearInterval(id);
      window.removeEventListener("focus", onFocus);
      document.removeEventListener("visibilitychange", onFocus);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [pending?.request, rel]);

  useEffect(() => {
    if (!result) return;
    let active = true;
    setNavigation({ next: "", menu: "", ready: false });
    void (async () => {
      const sessionNext = nextInPracticeSession(useApp.getState().vault, rel);
      let next = inExerciseFolder ? "" : sessionNext ?? "";
      let menu = "";
      try {
        const topic = await api.studyTopicGet(rel);
        if (topic.is_topic && topic.folder) {
          if (!inExerciseFolder && sessionNext === null) next = nextInTopic(topic.exercises ?? [], rel);
          const view = await api.studyViewEnsure(topic.folder);
          if (view.ok && view.kind === "practica") menu = view.path;
        }
      } catch { /* Some standalone exercises do not belong to a practice topic. */ }
      if (active) setNavigation({ next, menu, ready: true });
    })();
    return () => { active = false; };
  }, [result, rel, inExerciseFolder]);

  const seconds = () => secondsOverride.current ?? timer.workElapsed;

  const onAnswer = (text: string, inserted = true) => {
    setAnswer(text);
    if (inserted && text.length > 0 && !timerStarted.current) {
      timerStarted.current = true;
      setRunning(true);
    }
    if (draftTimer.current) clearTimeout(draftTimer.current);
    draftTimer.current = setTimeout(() => void api.practiceSaveDraft(rel, text).catch(() => undefined), 800);
  };

  // The drawing pad (a split view) writes recognised maths into this answer.
  const answerRef = useRef({ answer, onAnswer });
  answerRef.current = { answer, onAnswer };
  useEffect(() => {
    registerAnswerTarget((latex, display) => {
      const { answer: current, onAnswer: write } = answerRef.current;
      const piece = display ? `$$${latex}$$` : `$${latex}$`;
      write(current.trim() ? `${current.trimEnd()}\n${piece}` : piece);
    });
    return () => registerAnswerTarget(null);
  }, []);

  // The debugger panel of the right column writes the code it was working on back into this answer.
  const codeSink = useCallback((code: string) => answerRef.current.onAnswer(code, false), []);
  useEffect(() => () => useCodePanel.getState().clearSink(codeSink), [codeSink]);

  const debugCode = () => {
    if (!ex) return;
    const fromStatement = ex.code.trim() ? ex.code : firstFencedCode(ex.statement);
    // Reading exercises start from the code they give you; writing ones from what you have already typed.
    const readsCode = ["debug", "find_error", "review", "trace", "analyze"].includes(ex.mode.id);
    const mine = answer.trim() ? answerAsCode(answer) : "";
    const seed = (readsCode ? fromStatement || mine : mine || fromStatement) || DEFAULT_CODE[ex.run_language] || "";
    openCodePanel({ code: seed, language: ex.run_language, label: ex.title, sink: codeSink });
  };

  const submit = async (via = "") => {
    if (!ex || busy) return;
    if (!answer.trim()) {
      setStatus({ text: "Escribe una respuesta antes de entregarla.", error: true });
      return;
    }
    setBusy(true);
    setStatus({
      text:
        via === "agent" || via === "handoff"
          ? "Escribiendo la solicitud…"
          : via === "bridge" || via === "prompt"
            ? "Generando prompt de corrección…"
            : "Corrigiendo…",
    });
    try {
      const r = await api.practiceGrade(rel, answer, hints, seconds(), solutionSeen, via);
      if (r.graded) finish(r);
      else {
        setPending(r);
        if (r.agent && r.prompt) {
          const copied = await copyText(r.prompt);
          setStatus({ text: copied ? "Prompt copiado. Pégalo en Codex, Claude Code u otro agente con acceso a este equipo: la corrección aparecerá aquí automáticamente." : "No se pudo copiar el prompt. Selecciónalo y cópialo desde el recuadro de abajo.", error: !copied });
        } else if (r.bridge && r.prompt) {
          await copyText(r.prompt);
          setStatus({ text: "Prompt de corrección copiado al portapapeles. Pégalo en tu asistente, copia la respuesta y pulsa «Pegar corrección»." });
        } else {
          const invocation = `Corrige la solicitud de práctica de NoteVault que está en ${r.request_path}: sigue sus instrucciones y escribe solo el JSON de la corrección en ${r.response_file}.`;
          await copyText(invocation);
          setStatus({ text: "Solicitud escrita y una instrucción lista para pegar copiada al portapapeles. Pégala en tu IA de editor (Claude Code, Antigravity…); la corrección aparecerá aquí sola cuando escriba el archivo." });
        }
        if (r.submissionError) setStatus({ text: `La solicitud está lista, pero ${r.submissionError}`, error: true });
      }
    } catch (e) {
      setStatus({
        text: `${(e as Error).message} Si no tienes IA configurada, usa «Corregir con un agente» (copia el prompt y el agente escribe la corrección él mismo).`,
        error: true,
      });
    } finally {
      setBusy(false);
    }
  };

  const paste = async () => {
    if (!pending?.request) return;
    const text = (await readClipboard().catch(() => "")).trim();
    if (!text) {
      setStatus({ text: "El portapapeles está vacío: copia primero la respuesta del asistente.", error: true });
      return;
    }
    if (looksLikeGradingPrompt(text, pending.prompt)) {
      setStatus({
        text: "Eso es el prompt de corrección, no la respuesta de la IA. Copia la respuesta completa del asistente y vuelve a pulsar «Pegar corrección».",
        error: true,
      });
      return;
    }
    try {
      handle(await api.practiceReply(rel, pending.request, text));
    } catch (e) {
      setStatus({ text: (e as Error).message, error: true });
    }
  };

  const discard = async () => {
    if (!pending?.request) return;
    await api.practiceDiscard(rel, pending.request).catch(() => undefined);
    setPending(null);
    secondsOverride.current = null;
    setStatus({ text: "Solicitud descartada. Puedes volver a entregar tu respuesta." });
  };

  const hint = async () => {
    if (!ex || hints >= ex.hints.length) return;
    if (helperChoice === "0") { setStatus({ text: "El modo sin ayuda está activo para esta práctica.", error: true }); return; }
    if (helperChoice !== "1" && ex.assistance === "nohelp" && hints === 0
      && !(await confirmAction("Ejercicio sin ayuda", "Este ejercicio está pensado para hacerse sin pistas. ¿Ver la primera igualmente?", "Ver pista"))) return;
    setHints(hints + 1);
  };

  const seeSolution = async () => {
    if (!ex) return;
    if (showSolution) {
      setShowSolution(false);
      return;
    }
    if (!result) {
      if (!(await confirmAction("Ver solución", "Ver la solución antes de entregar cuenta como intento con ayuda: el ejercicio volverá pronto a tu repaso. ¿Continuar?", "Ver solución"))) return;
      setSolutionSeen(true);
      if (!answer.trim()) {
        try {
          finish(await api.practiceGiveUp(rel, seconds(), hints));
        } catch (e) {
          toast("error", (e as Error).message);
        }
        return;
      }
    }
    try {
      setSolution((await api.practiceSolution(rel)).solution);
      setShowSolution(true);
    } catch (e) {
      toast("error", (e as Error).message);
    }
  };

  const retry = () => {
    setResult(null);
    setHints(0);
    setAnswer("");
    setSolutionSeen(false);
    setShowSolution(false);
    setTimer(initialTimer());
    timerStarted.current = false;
    setRunning(false);
    setStatus(null);
  };

  const statement = useMemo(() => {
    if (!ex) return "";
    let s = ex.statement.trim();
    if (ex.code.trim()) s += `\n\n\`\`\`${ex.code_lang}\n${ex.code.trimEnd()}\n\`\`\`\n`;
    return s;
  }, [ex]);

  const renderedStatement = useMemo(() => (statement ? md(statement) : null), [statement]);

  const hintsMd = useMemo(() => {
    if (!ex || hints <= 0) return "";
    return ex.hints.slice(0, hints).map((h, i) => `**Pista ${i + 1}.** ${h.trim()}`).join("\n\n");
  }, [ex, hints]);

  const renderedHints = useMemo(() => (hintsMd ? md(hintsMd) : null), [hintsMd]);

  const renderedSolution = useMemo(() => {
    if (solution === null) return null;
    return md(solution.trim() || "_(La nota no trae solución modelo.)_");
  }, [solution]);

  if (error) {
    return <div className="p-8 text-[13px] text-danger">No se pudo leer el ejercicio: {error}</div>;
  }
  if (!ex) return <div className="p-8 text-[13px] text-faint">Cargando ejercicio…</div>;

  const graded = !!result;
  const code = ex.mode.answer_kind === "code";
  const canRun = !!ex.run_language && !["explain", "decompose", "commands"].includes(ex.mode.id) && (ex.mode.id !== "design" || ex.run_language === "sql");
  const clock = display(ex.timer, timer);
  const best = ex.history.length ? Math.max(...ex.history.map((h) => h.score)) : null;
  const isProjectLab = ex.mode.id === "project_structure" || ex.mode.id === "commands";
  const isCodeExercise =
    code ||
    ["implement", "refactor", "debug", "test", "review", "port", "optimize", "cloze", "pp_kata"].includes(ex.mode.id) ||
    (ex.subject === "programming" && canRun);
  const isWideLayout = isProjectLab || isCodeExercise;
  const starterCode = ex.code.trim() ? ex.code : firstFencedCode(ex.statement);

  return (
    <div className="h-full overflow-y-auto nv-practice-view">
      <div className={cn("mx-auto flex min-w-0 flex-col gap-4 py-4 w-full", isWideLayout ? "max-w-7xl px-3 sm:px-6 lg:px-8" : "max-w-[860px] px-3 sm:px-6")}>
        {reviewMode && <p role="status" className="rounded-xl border border-warn/40 bg-warn/10 px-4 py-3 text-[13px] text-text">Modo editor activo: abrir este ejercicio no cambia el avance. Las respuestas, entregas y calificaciones sí se guardan.</p>}
        <header className="flex flex-wrap items-start gap-4">
          <div className="min-w-0 flex-1">
            <h1 className="break-words text-[22px] font-bold tracking-tight text-text">{ex.title}</h1>
            <div className="mt-1.5 flex flex-wrap items-center gap-x-2 gap-y-1 text-[12px] text-dim">
              <span>{SUBJECTS[ex.subject] ?? ex.subject}</span>·
              <span>{ex.discipline}{ex.skill && ` · ${ex.skill}`}</span>·
              <span className="font-semibold text-accent-text">{ex.mode.label}</span>·
              <span className="text-warn">{"★".repeat(ex.difficulty)}</span>
              {ex.level && <>· <span>Nivel {ex.level}</span></>}
              {ex.assistance === "nohelp" && <>· <span>Sin ayuda</span></>}
            </div>
            <div className="mt-1 text-[11.5px] text-faint">
              {ex.history.length
                ? `${ex.history.length} intento${ex.history.length === 1 ? "" : "s"} · mejor ${best}/100 · último ${ex.history[ex.history.length - 1]!.at.slice(0, 10)}`
                : "Primer intento de este ejercicio."}
            </div>
          </div>
          {ex.timer.kind !== "off" && (
            <div className="flex flex-none items-center gap-2 rounded-xl border border-line bg-card px-3 py-2">
              <Timer size={15} className="text-faint" />
              <div className="text-right">
                <div className={cn("font-mono text-[19px] font-semibold", clock.over ? "text-danger" : timer.phase === "break" ? "text-mint" : "text-text")}>
                  {clock.text}
                </div>
                <div className="text-[10.5px] text-faint">{clock.label}{!running && timer.workElapsed > 0 ? " · en pausa" : ""}</div>
              </div>
              <button type="button" title={running ? "Pausar" : "Iniciar"} onClick={() => { if (!running) timerStarted.current = true; setRunning(!running); }}
                className="grid h-7 w-7 place-items-center rounded-md text-dim hover:bg-hover hover:text-text">
                {running ? <Pause size={14} /> : <Play size={14} />}
              </button>
              <button type="button" title="Reiniciar" onClick={() => {
                setTimer(initialTimer());
                timerStarted.current = false;
                setRunning(false);
              }} className="grid h-7 w-7 place-items-center rounded-md text-dim hover:bg-hover hover:text-text">
                <RotateCcw size={13} />
              </button>
            </div>
          )}
          <button type="button" title="Editar la nota del ejercicio" onClick={() => useApp.getState().setMode("edit")}
            className="flex flex-none items-center gap-1.5 rounded-lg border border-line px-2.5 py-1.5 text-[12px] text-dim hover:bg-hover hover:text-text">
            <Pencil size={13} /> Editar
          </button>
        </header>

        {showTheory && (
          <section className="rounded-xl border border-line bg-panel p-4 shadow-sm animate-fadeIn">
            <div className="flex items-center justify-between border-b border-line pb-2 mb-3">
              <div className="flex items-center gap-2">
                <BookOpen size={15} className="text-accent-text" />
                <span className="font-semibold text-[13px] text-text">Referencia Teórica del Tema</span>
              </div>
              <button
                type="button"
                onClick={() => setShowTheory(false)}
                className="grid h-6 w-6 place-items-center rounded text-faint hover:bg-hover hover:text-text"
              >
                <X size={14} />
              </button>
            </div>
            {theoryLoading ? (
              <p className="text-[12.5px] text-faint">Cargando teoría…</p>
            ) : (
              <div
                className="nv-prose max-h-[350px] overflow-y-auto pr-2 text-[13.5px] leading-relaxed"
                dangerouslySetInnerHTML={{ __html: md(theoryText?.replace(/^---[\s\S]*?---\s*/, "") || "") }}
              />
            )}
          </section>
        )}

        {renderedStatement && (
          <section>
            <h2 className="mb-1.5 font-mono text-[10.5px] uppercase tracking-wider text-faint">Statement</h2>
            <div className="nv-prose rounded-xl border border-line bg-card px-5 py-4 text-[15px]" dangerouslySetInnerHTML={renderedStatement} />
          </section>
        )}

        {ex.audio_text && <AudioClip text={ex.audio_text} media={ex.media ?? null} revealed={graded} />}

        {ex.drill ? (
          <DrillPanel
            rel={rel}
            drill={ex.drill}
            difficulty={ex.difficulty}
            onStart={() => {
              setResult(null);
              setTimer(initialTimer());
              setRunning(true);
            }}
            seconds={() => timer.workElapsed}
            onFinish={finish}
          />
        ) : (() => {
          const isQuiz = ex.mode.id === "pg_quiz" || ex.mode.id === "pg_true_false";
          const isProjectLab = ex.mode.id === "project_structure" || ex.mode.id === "commands";
          const hasInteractiveView = isQuiz || isProjectLab || isCodeExercise;

          return (
            <section className="flex flex-col gap-2">
              <div className="flex items-center justify-between">
                <h2 className="font-mono text-[10.5px] uppercase tracking-wider text-faint">
                  {isCodeExercise ? "Your code solution" : "Your answer"}
                </h2>
                <div className="flex items-center gap-1.5">
                  <button
                    type="button"
                    onClick={() => void toggleTheory()}
                    title="Open the topic's theory note to review concepts and syntax"
                    className={cn(
                      "flex items-center gap-1 rounded-lg border px-2.5 py-1 text-[11.5px] font-semibold transition-colors",
                      showTheory ? "border-accent bg-accent-soft text-accent-text" : "border-line bg-card text-dim hover:border-accent hover:text-text",
                    )}
                  >
                    <BookOpen size={12} /> {showTheory ? "Hide theory" : "View theory"}
                  </button>
                  {hasInteractiveView && (
                    <button
                      type="button"
                      onClick={() => setInteractiveMode(!interactiveMode)}
                      title={interactiveMode ? "Switch to plain text editor" : "Switch to interactive view"}
                      className="flex items-center gap-1 rounded-lg border border-line bg-card px-2.5 py-1 text-[11.5px] font-semibold text-dim transition-colors hover:border-accent hover:text-text"
                    >
                      <SlidersHorizontal size={12} /> {interactiveMode ? "Plain text" : isCodeExercise ? "Code editor" : "Interactive mode"}
                    </button>
                  )}
                  {canRun && !isCodeExercise && (
                    <button
                      type="button"
                      onClick={debugCode}
                      title="Open the debugger on the right panel with this exercise's code"
                      className="flex items-center gap-1 rounded-lg border border-line bg-card px-2.5 py-1 text-[11.5px] font-semibold text-dim transition-colors hover:border-accent hover:text-text"
                    >
                      <Bug size={12} /> Debug code
                    </button>
                  )}
                  {(ex.subject === "mathematics" || ["prove", "solve", "process", "counterexample", "true_false", "find_error", "drill", "explain"].includes(ex.mode.id)) && !graded && (
                    <button
                      type="button"
                      onClick={() => void openInkPad()}
                      title="Open an infinite canvas in split view for handwriting"
                      className="flex items-center gap-1 rounded-lg border border-line bg-card px-2.5 py-1 text-[11.5px] font-semibold text-dim transition-colors hover:border-accent hover:text-text"
                    >
                      <PenTool size={12} /> Draw (LaTeX)
                    </button>
                  )}
                </div>
              </div>

              {hasInteractiveView && interactiveMode ? (
                isQuiz ? (
                  <ConceptQuizPanel
                    statement={ex.statement}
                    mode={ex.mode.id}
                    value={answer}
                    disabled={graded || !!pending}
                    onChange={onAnswer}
                  />
                ) : isProjectLab ? (
                  <ProjectStructureLab
                    statement={ex.statement}
                    discipline={ex.discipline}
                    value={answer}
                    disabled={graded || !!pending}
                    onChange={onAnswer}
                  />
                ) : (
                  <PracticeCodeEditor
                    value={answer}
                    onChange={onAnswer}
                    language={ex.run_language || ex.code_lang || "python"}
                    disabled={graded || !!pending}
                    starterCode={starterCode}
                    placeholder={PLACEHOLDERS[ex.mode.id] ?? "Escribe tu solución de código aquí..."}
                    mode={ex.mode.id}
                    onImportFile={async () => {
                      const file = await api.practicePickCodeFile();
                      if (!file?.text) return;
                      const block = file.text;
                      const next = answer.trim() ? `${answer.replace(/\s*$/, "")}\n\n${block}` : block;
                      onAnswer(next, false);
                    }}
                  />
                )
              ) : (
                <textarea
                  aria-label="Tu respuesta"
                  value={answer}
                  readOnly={graded || !!pending}
                  onChange={(e) => {
                    const inputType = (e.nativeEvent as InputEvent).inputType ?? "";
                    onAnswer(e.target.value, isCodeExercise ? (inputType ? inputType.startsWith("insert") : e.target.value.length > answer.length) : true);
                  }}
                  placeholder={PLACEHOLDERS[ex.mode.id] ?? "Escribe tu respuesta."}
                  spellCheck={!code}
                  className={cn(
                    "min-h-[220px] resize-y rounded-xl border border-line bg-panel p-4 text-[14px] leading-relaxed text-text outline-none placeholder:text-faint focus:border-accent",
                    code && "font-mono text-[13px]",
                  )}
                />
              )}
              {renderedHints && (
                <div className="nv-prose rounded-xl border border-warn/40 bg-warn-soft px-4 py-3 text-[14px]"
                  dangerouslySetInnerHTML={renderedHints} />
              )}
              <div className="flex flex-wrap items-center gap-2">
              {!pending && !graded && (
                <button type="button" disabled={busy} onClick={() => void submit("agent")}
                  title="Copia el prompt completo para pegarlo en un agente (OpenCode, Antigravity, Codex, Claude Code…). El agente escribe la corrección y la app la aplica sola."
                  className="flex items-center gap-1.5 rounded-lg bg-accent px-3.5 py-2 text-[13px] font-semibold text-white hover:bg-accent-strong disabled:opacity-50">
                  <Sparkles size={14} /> Corregir con un agente
                </button>
              )}
              {!pending && !graded && (
                <button type="button" disabled={busy} onClick={() => void submit()}
                  title="Corrige automáticamente con el proveedor de IA configurado en Ajustes"
                  className="flex items-center gap-1.5 rounded-lg border border-accent/40 bg-accent-soft/40 px-3.5 py-2 text-[13px] font-semibold text-accent-text hover:bg-accent-soft hover:border-accent disabled:opacity-50">
                  <Send size={14} /> Entregar para corrección
                </button>
              )}
              {!pending && !graded && (
                <button
                  type="button"
                  disabled={busy}
                  onClick={() => void submit("bridge")}
                  title="Copia el prompt completo con rúbrica, solución y contexto listo para pegar en una IA web (ChatGPT, Claude, Gemini); copia su respuesta y pégala tú mismo"
                  className="flex items-center gap-1.5 rounded-lg border border-line px-3 py-2 text-[12.5px] text-dim hover:bg-hover hover:text-text disabled:opacity-50"
                >
                  <Sparkles size={14} /> IA web (copiar/pegar)
                </button>
              )}
              {!pending && !graded && (
                <button type="button" disabled={busy} onClick={() => void submit("handoff")} title="Deja la solicitud en un archivo para que la corrija otra IA (Claude Code, Antigravity…)"
                  className="flex items-center gap-1.5 rounded-lg border border-line px-3 py-2 text-[12.5px] text-dim hover:bg-hover hover:text-text disabled:opacity-50">
                  <FileOutput size={14} /> Archivo de intercambio
                </button>
              )}
              {pending && (
                <>
                  {pending.prompt && <button type="button" onClick={() => void copyText(pending.prompt!).then((ok) => setStatus({ text: ok ? "Prompt copiado. Pégalo en tu agente." : "No se pudo copiar. Selecciona el prompt de abajo y cópialo manualmente.", error: !ok }))} className="flex items-center gap-1.5 rounded-lg border border-accent px-3 py-2 text-[12.5px] text-accent-text hover:bg-hover">Copiar prompt de nuevo</button>}
                  <button type="button" onClick={() => void paste()}
                    className="flex items-center gap-1.5 rounded-lg bg-accent px-3.5 py-2 text-[13px] font-semibold text-white hover:bg-accent-strong">
                    <ClipboardPaste size={14} /> Pegar corrección
                  </button>
                  <button type="button" onClick={() => void discard()}
                    className="flex items-center gap-1.5 rounded-lg border border-line px-3 py-2 text-[12.5px] text-dim hover:bg-hover hover:text-text">
                    <X size={14} /> Descartar solicitud
                  </button>
                </>
              )}
              {ex.hints.length > 0 && !graded && helperChoice !== "0" && (
                <button type="button" disabled={hints >= ex.hints.length} onClick={() => void hint()}
                  className="flex items-center gap-1.5 rounded-lg border border-line px-3 py-2 text-[12.5px] text-dim hover:bg-hover hover:text-text disabled:opacity-50">
                  <Lightbulb size={14} /> {hints >= ex.hints.length ? "No hay más pistas" : `Ver pista ${hints + 1} de ${ex.hints.length}`}
                </button>
              )}
              {ex.has_solution && (
                <button type="button" onClick={() => void seeSolution()}
                  className="ml-auto flex items-center gap-1.5 rounded-lg px-3 py-2 text-[12.5px] text-faint hover:bg-hover hover:text-text">
                  <Eye size={14} /> {showSolution ? "Ocultar solución" : graded ? "Ver solución modelo" : "Rendirme y ver la solución"}
                </button>
              )}
            </div>
          </section>
        );
      })()}

        {pending?.prompt && <details className="rounded-lg border border-line bg-panel px-4 py-3 text-sm"><summary className="cursor-pointer font-semibold">Ver prompt para el agente</summary><p className="mt-2 text-xs text-dim">Si no puedes copiarlo con el botón, selecciónalo aquí y cópialo. Si el agente no puede acceder al archivo, usa «Pegar corrección» con su respuesta JSON.</p><textarea aria-label="Prompt para corregir el ejercicio" readOnly value={pending.prompt} rows={8} className="mt-2 w-full rounded border border-line bg-card p-3 font-mono text-xs text-text" /></details>}
        {status && (
          <p role="status" className={cn("text-[12.5px] leading-relaxed", status.error ? "text-danger" : "text-dim")}>{status.text}</p>
        )}

        {result?.submissionPath && <button type="button" onClick={() => void api.revealPath(result.submissionPath!).catch((e: Error) => toast("error", e.message))} className="self-start rounded-lg border border-line px-3 py-1.5 text-[12.5px] text-accent-text hover:bg-hover" data-testid="practice-open-submission">Abrir carpeta de entrega</button>}

        {result && <ResultCard result={result.result} quality={result.quality} rubric={ex.rubric} onRetry={retry} />}
        {result && <div role="group" aria-label="Continuar practicando" className="flex flex-wrap items-center gap-3 pb-4">
          <button type="button" disabled={!onNextExercise && !navigation.next} className="rounded-lg bg-accent px-4 py-2 text-sm font-semibold text-white hover:bg-accent-strong disabled:cursor-not-allowed disabled:opacity-50" onClick={() => { if (onNextExercise) onNextExercise(); else void useApp.getState().openNote(navigation.next); }}>Ir al siguiente ejercicio →</button>
          <button type="button" disabled={!navigation.ready || (!navigation.menu && !onPracticeMenu)} className="rounded-lg border border-line px-4 py-2 text-sm font-semibold text-text hover:bg-hover disabled:cursor-not-allowed disabled:opacity-50" onClick={() => { if (navigation.menu) void useApp.getState().openNote(navigation.menu); else onPracticeMenu?.(); }}>{!navigation.menu && onPracticeMenu ? "Ver lista de ejercicios" : "Ir al menú de práctica"}</button>
          {navigation.ready && !onNextExercise && !navigation.next && <span className="text-sm text-dim">No hay otro ejercicio en esta selección.</span>}
          {navigation.ready && !navigation.menu && !onPracticeMenu && <span className="text-sm text-dim">Este ejercicio no tiene un menú de práctica disponible.</span>}
        </div>}

        {showSolution && renderedSolution && (
          <section>
            <h2 className="mb-1.5 font-mono text-[10.5px] uppercase tracking-wider text-faint">Solución modelo</h2>
            <div className="nv-prose rounded-xl border border-line bg-card px-5 py-4 text-[15px]"
              dangerouslySetInnerHTML={renderedSolution} />
          </section>
        )}
      </div>
    </div>
  );
}
