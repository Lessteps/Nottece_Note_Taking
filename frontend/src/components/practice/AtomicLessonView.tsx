/**
 * Interactive Atomic Lesson View (Duolingo-style step-by-step flow upgraded for real programming):
 *   Step 0: Micro-Concept (<= 120 words + Common Pitfall)
 *   Step 1: Worked Example (runnable locally via api.codeRun + Expected Output)
 *   Step 2..N: Practice Exercises (AI grades & records errors; strict 100/100 required to advance!)
 */

import {
  AlertTriangle,
  ArrowLeft,
  ArrowRight,
  BookOpen,
  CheckCircle2,
  ClipboardPaste,
  Copy,
  Lightbulb,
  Lock,
  Play,
  Send,
  Sparkles,
  Trophy,
  X,
} from "lucide-react";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { api } from "../../lib/bridge";
import { copyText, readClipboard } from "../../lib/clipboard";
import type { CodeRun, PracticeExercise, PracticeGraded, PracticeWaiting } from "../../lib/types";
import { ATOMIC_MASTERY_SCORE, type AtomicUnit } from "../../lib/atomicTypes";
import { useApp } from "../../store/app";
import { cn } from "../ui";
import { ConceptQuizPanel } from "./ConceptQuizPanel";
import { PracticeCodeEditor } from "./PracticeCodeEditor";
import { detectSpecializedLab, SpecializedLabHost } from "../labs/SpecializedLabHost";
import { ProjectStructureLab } from "./ProjectStructureLab";
import { md, ResultCard } from "./common";

type LessonStep =
  | { kind: "concept" }
  | { kind: "example" }
  | { kind: "exercise"; index: number };

function stepStorageKey(atomFolder: string): string {
  return `nv.atomic.step:${atomFolder}`;
}

function draftStorageKey(exRel: string): string {
  return `nv.atomic.draft:${exRel}`;
}

function lessonScrollStorageKey(atomFolder: string): string {
  return `nv.atomic.lessonScroll:${atomFolder}`;
}

/**
 * Restore the exact step the learner was on (e.g. after Ctrl+R reload) if it's still
 * valid and unlocked; otherwise if they already mastered earlier exercises in this Atom,
 * resume directly at the first unmastered exercise.
 */
function computeInitialStepIndex(atom: AtomicUnit, reviewMode = false): number {
  const maxStep = 1 + atom.exercises.length;
  if (reviewMode && atom.exercises.length > 0) {
    // Active Review mode: jump directly to the highest-difficulty (last) exercise to test recall fast
    return maxStep;
  }
  const firstUnmastered = atom.exercises.findIndex((ex) => !ex.mastered);
  const maxUnlocked = firstUnmastered === -1 ? maxStep : 2 + firstUnmastered;
  try {
    const raw = localStorage.getItem(stepStorageKey(atom.folder));
    if (raw !== null) {
      const parsed = Number(raw);
      if (Number.isInteger(parsed) && parsed >= 0 && parsed <= maxUnlocked) {
        return parsed;
      }
    }
  } catch {
    // ignore storage errors
  }
  const hasMastered = atom.exercises.some((ex) => ex.mastered);
  if (!hasMastered) return 0;
  return firstUnmastered >= 0 ? 2 + firstUnmastered : 0;
}

export function AtomicLessonView({
  atom,
  reviewMode = false,
  penalty = null,
  onBack,
  onProgressChanged,
  onAbandonFailed,
  onMasteredPass,
  onNextAtom,
}: {
  atom: AtomicUnit;
  reviewMode?: boolean;
  penalty?: { failedCount: number; requiredPasses: number; passesCompleted: number } | null;
  onBack: () => void;
  onProgressChanged: () => void;
  onAbandonFailed?: (atomFolder: string) => void;
  onMasteredPass?: (atomFolder: string) => void;
  onNextAtom?: () => void;
}) {
  const toast = useApp((s) => s.toast);
  const steps: LessonStep[] = [
    { kind: "concept" },
    { kind: "example" },
    ...atom.exercises.map((_, index): LessonStep => ({ kind: "exercise", index })),
  ];

  const [stepIdx, setStepIdx] = useState(() => computeInitialStepIndex(atom, reviewMode));
  const [peekOpen, setPeekOpen] = useState(false);

  // Local example runner state
  const [exampleRun, setExampleRun] = useState<CodeRun | null>(null);
  const [runningExample, setRunningExample] = useState(false);

  // Active exercise state
  const [exData, setExData] = useState<PracticeExercise | null>(null);
  const [exLoading, setExLoading] = useState(false);
  const [answer, setAnswer] = useState("");
  const [hintsUsed, setHintsUsed] = useState(0);
  const [busy, setBusy] = useState(false);
  const [graded, setGraded] = useState<PracticeGraded | null>(null);
  const [waiting, setWaiting] = useState<PracticeWaiting | null>(null);
  const [pastedJson, setPastedJson] = useState("");
  const [statusMsg, setStatusMsg] = useState("");
  const [localMastered, setLocalMastered] = useState<Record<string, boolean>>(() => {
    const map: Record<string, boolean> = {};
    for (const ex of atom.exercises) map[ex.noteId] = ex.mastered;
    return map;
  });
  const sessionFailedRef = useRef(false);
  const passReportedRef = useRef(false);
  const startedAt = useRef<number>(Date.now());
  const editorAnchorRef = useRef<HTMLDivElement>(null);
  const lessonScrollRef = useRef<HTMLDivElement>(null);
  const scrollSaveTimer = useRef<number | null>(null);
  const draftsByRelRef = useRef<Record<string, string>>({});
  const saveDraftTimerRef = useRef<number | null>(null);

  const retryExercise = () => {
    setGraded(null);
    setStatusMsg("");
    startedAt.current = Date.now();
    editorAnchorRef.current?.scrollIntoView({ behavior: "smooth", block: "start" });
  };

  const currentStep = steps[stepIdx] ?? steps[0]!;
  const activeExMeta = currentStep.kind === "exercise" ? atom.exercises[currentStep.index] : undefined;
  const activeExRel = activeExMeta?.rel ?? null;
  const activeExNoteId = activeExMeta?.noteId ?? null;

  // Reset lesson navigation ONLY when switching to a different Atom folder (never on live progress reloads!)
  // Auto-resume at the first unmastered exercise if the learner already completed earlier exercises.
  useEffect(() => {
    setStepIdx(computeInitialStepIndex(atom, reviewMode));
    setPeekOpen(false);
    setExampleRun(null);
    setGraded(null);
    setWaiting(null);
    setPastedJson("");
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [atom.folder, reviewMode]);

  // Keep mastered status synced when parent reloads after grading, without resetting step or wiping the grade card
  useEffect(() => {
    setLocalMastered((prev) => {
      const next: Record<string, boolean> = { ...prev };
      for (const ex of atom.exercises) {
        if (ex.mastered) next[ex.noteId] = true;
        else if (!(ex.noteId in next)) next[ex.noteId] = false;
      }
      return next;
    });
  }, [atom.exercises]);

  // Persist current step index so Ctrl+R reload keeps the learner on the exact same step
  useEffect(() => {
    try {
      localStorage.setItem(stepStorageKey(atom.folder), String(stepIdx));
    } catch {
      // ignore
    }
  }, [atom.folder, stepIdx]);

  // Lossless draft updater: saves immediately to memory + localStorage, and debounces disk save via api.practiceSaveDraft
  const handleAnswerChange = useCallback(
    (next: string) => {
      setAnswer(next);
      if (!activeExRel) return;
      draftsByRelRef.current[activeExRel] = next;
      try {
        if (next) localStorage.setItem(draftStorageKey(activeExRel), next);
        else localStorage.removeItem(draftStorageKey(activeExRel));
      } catch {
        // ignore storage errors
      }
      if (saveDraftTimerRef.current) window.clearTimeout(saveDraftTimerRef.current);
      const relSnapshot = activeExRel;
      saveDraftTimerRef.current = window.setTimeout(() => {
        if (typeof api.practiceSaveDraft === "function") {
          void api.practiceSaveDraft(relSnapshot, next).catch(() => {});
        }
      }, 500);
    },
    [activeExRel],
  );

  useEffect(() => {
    return () => {
      if (saveDraftTimerRef.current) window.clearTimeout(saveDraftTimerRef.current);
    };
  }, []);

  // Restore & flush lesson scroll position across Ctrl+R reloads
  useEffect(() => {
    if (exLoading) return;
    const key = lessonScrollStorageKey(atom.folder);
    try {
      const saved = Number(localStorage.getItem(key) || "0");
      if (Number.isFinite(saved) && saved > 0) {
        requestAnimationFrame(() => {
          if (lessonScrollRef.current) lessonScrollRef.current.scrollTop = saved;
        });
      }
    } catch {
      // ignore
    }
  }, [atom.folder, stepIdx, exLoading]);

  useEffect(() => {
    const key = lessonScrollStorageKey(atom.folder);
    const flush = () => {
      if (!lessonScrollRef.current) return;
      try {
        localStorage.setItem(key, String(Math.round(lessonScrollRef.current.scrollTop)));
      } catch {
        // ignore
      }
    };
    window.addEventListener("nv:before-relaunch", flush);
    window.addEventListener("beforeunload", flush);
    return () => {
      if (scrollSaveTimer.current !== null) {
        window.clearTimeout(scrollSaveTimer.current);
        scrollSaveTimer.current = null;
      }
      window.removeEventListener("nv:before-relaunch", flush);
      window.removeEventListener("beforeunload", flush);
    };
  }, [atom.folder]);

  const loadExercise = useCallback(async (rel: string, noteId: string) => {
    setExLoading(true);
    setGraded(null);
    setWaiting(null);
    setPastedJson("");
    setStatusMsg("");
    setHintsUsed(0);
    startedAt.current = Date.now();
    try {
      const loaded = await api.practiceLoad(rel);
      setExData(loaded);
      const memDraft = draftsByRelRef.current[rel];
      let lsDraft = "";
      try {
        lsDraft = localStorage.getItem(draftStorageKey(rel)) || "";
      } catch {
        // ignore
      }
      let restoredDraft = memDraft !== undefined ? memDraft : lsDraft || loaded.draft || "";
      // Pre-load buggy/starter code for debug, refactor, and cloze exercises so learners can edit directly
      if (
        !restoredDraft &&
        loaded.code &&
        ["debug", "refactor", "cloze"].includes(loaded.mode?.id || "")
      ) {
        restoredDraft = loaded.code;
      }
      draftsByRelRef.current[rel] = restoredDraft;
      setAnswer(restoredDraft);
      if (loaded.history?.some((h) => Number(h.score) >= ATOMIC_MASTERY_SCORE)) {
        setLocalMastered((prev) => (prev[noteId] ? prev : { ...prev, [noteId]: true }));
      }
    } catch (e) {
      setExData(null);
      setStatusMsg((e as Error).message || "Could not load exercise.");
    } finally {
      setExLoading(false);
    }
  }, []);

  // Load exercise ONLY when navigating to a different exercise file (stable string `activeExRel`),
  // never when `atom.exercises` object references refresh after grading.
  useEffect(() => {
    if (activeExRel && activeExNoteId) {
      void loadExercise(activeExRel, activeExNoteId);
    }
  }, [activeExRel, activeExNoteId, loadExercise]);

  // Poll handoff response file automatically when waiting for external local AI agent grading
  useEffect(() => {
    const reqId = waiting?.request;
    if (!reqId || waiting?.bridge || !activeExRel || !activeExNoteId) return;
    let alive = true;
    const timer = window.setInterval(() => {
      void api
        .practiceReply(activeExRel, reqId, "")
        .then((res) => {
          if (!alive || !res?.graded) return;
          setWaiting(null);
          setGraded(res);
          if (res.result.score >= ATOMIC_MASTERY_SCORE) {
            setLocalMastered((prev) => ({ ...prev, [activeExNoteId]: true }));
            // Defer heavy vault scan until idle so scrolling the grade card stays 60fps smooth
            window.setTimeout(() => onProgressChanged(), 450);
          } else {
            sessionFailedRef.current = true;
          }
        })
        .catch(() => {
          // still waiting
        });
    }, 2200);
    return () => {
      alive = false;
      window.clearInterval(timer);
    };
  }, [waiting, activeExRel, activeExNoteId, onProgressChanged]);

  const runExampleLocally = async () => {
    if (!atom.exampleCode.trim()) return;
    setRunningExample(true);
    try {
      const res = await api.codeRun(atom.exampleLang || atom.language || "python", atom.exampleCode, "");
      setExampleRun(res);
    } catch (e) {
      toast("error", (e as Error).message || "Could not run example.");
    } finally {
      setRunningExample(false);
    }
  };

  const submitForGrade = async (via = "") => {
    if (!activeExMeta || !answer.trim()) {
      setStatusMsg("Write your answer before submitting for grading.");
      return;
    }
    setBusy(true);
    setStatusMsg("");
    try {
      const secs = Math.max(1, Math.round((Date.now() - startedAt.current) / 1000));
      const res = await api.practiceGrade(activeExMeta.rel, answer, hintsUsed, secs, false, via);
      if (res.graded) {
        setGraded(res);
        setWaiting(null);
        delete draftsByRelRef.current[activeExMeta.rel];
        try { localStorage.removeItem(draftStorageKey(activeExMeta.rel)); } catch { /* ignore */ }
        if (res.result.score >= ATOMIC_MASTERY_SCORE) {
          setLocalMastered((prev) => ({ ...prev, [activeExMeta.noteId]: true }));
          window.setTimeout(() => onProgressChanged(), 450);
        } else {
          sessionFailedRef.current = true;
        }
      } else {
        setWaiting(res);
        setPastedJson("");
        if (res.prompt) {
          await copyText(res.prompt);
          toast(
            "info",
            res.bridge
              ? "Prompt copied! Paste it in your Web AI (ChatGPT, Claude, Gemini…) and paste the JSON reply below."
              : "Grading prompt copied to clipboard. Waiting for AI agent grade...",
          );
        }
      }
    } catch (e) {
      setStatusMsg((e as Error).message || "Grading failed.");
    } finally {
      setBusy(false);
    }
  };

  const applyGradeJson = async (rawText: string) => {
    const reqId = waiting?.request;
    if (!reqId || !activeExMeta) return;
    if (!rawText.trim()) {
      setStatusMsg("Paste the JSON grade from your AI first.");
      return;
    }
    setBusy(true);
    setStatusMsg("");
    try {
      const res = await api.practiceReply(activeExMeta.rel, reqId, rawText);
      if (res.graded) {
        setWaiting(null);
        setPastedJson("");
        setGraded(res);
        delete draftsByRelRef.current[activeExMeta.rel];
        try { localStorage.removeItem(draftStorageKey(activeExMeta.rel)); } catch { /* ignore */ }
        if (res.result.score >= ATOMIC_MASTERY_SCORE) {
          setLocalMastered((prev) => ({ ...prev, [activeExMeta.noteId]: true }));
          window.setTimeout(() => onProgressChanged(), 450);
        } else {
          sessionFailedRef.current = true;
        }
      }
    } catch (e) {
      setStatusMsg((e as Error).message || "Could not apply pasted grade.");
    } finally {
      setBusy(false);
    }
  };

  const pasteGrade = async () => {
    try {
      const clip = await readClipboard();
      if (!clip.trim()) {
        setStatusMsg("Clipboard is empty. Copy the JSON grade first, or paste it into the box below.");
        return;
      }
      await applyGradeJson(clip);
    } catch (e) {
      setStatusMsg((e as Error).message || "Could not read clipboard. Paste the JSON into the box below.");
    }
  };

  const discardWaiting = async () => {
    const reqId = waiting?.request;
    setWaiting(null);
    setPastedJson("");
    setStatusMsg("");
    if (reqId && activeExMeta) {
      try {
        await api.practiceDiscard(activeExMeta.rel, reqId);
      } catch {
        // ignore if already closed
      }
    }
  };

  const firstUnmasteredExIdx = atom.exercises.findIndex((ex) => !localMastered[ex.noteId]);
  const maxUnlockedStepIdx =
    firstUnmasteredExIdx === -1 ? steps.length - 1 : 2 + firstUnmasteredExIdx;

  const currentExerciseMastered = activeExMeta ? Boolean(localMastered[activeExMeta.noteId]) : true;
  const allExercisesMastered =
    atom.exercises.length > 0 && atom.exercises.every((ex) => Boolean(localMastered[ex.noteId]));

  useEffect(() => {
    if (allExercisesMastered && !passReportedRef.current) {
      passReportedRef.current = true;
      onMasteredPass?.(atom.folder);
    }
  }, [allExercisesMastered, atom.folder, onMasteredPass]);

  const handleBackClick = () => {
    const isRegularAtom = !atom.isRemediation && !atom.isMasteryChallenge && !reviewMode;
    if (
      isRegularAtom &&
      atom.gate !== "mastered" &&
      !allExercisesMastered &&
      (sessionFailedRef.current || stepIdx >= 2)
    ) {
      onAbandonFailed?.(atom.folder);
    }
    onBack();
  };
  const isLastStep = stepIdx === steps.length - 1;
  const progressPct = Math.round(((stepIdx + 1) / Math.max(1, steps.length)) * 100);

  const canAdvance =
    currentStep.kind === "concept" ||
    currentStep.kind === "example" ||
    currentExerciseMastered;

  const isQuiz = exData?.mode.id === "pg_quiz" || exData?.mode.id === "pg_true_false";
  const isProjectLab = exData?.mode.id === "project_structure" || exData?.mode.id === "commands";
  const isCodeExercise =
    Boolean(exData) &&
    ["implement", "debug", "refactor", "cloze", "test", "port"].includes(exData!.mode.id);

  // Memoize all Markdown + KaTeX + highlight.js renders so typing/scrolling never re-parses Markdown
  const conceptHtml = useMemo(() => md(atom.concept || "No concept explanation yet."), [atom.concept]);
  const pitfallHtml = useMemo(() => (atom.pitfall ? md(atom.pitfall) : null), [atom.pitfall]);
  const exampleExplHtml = useMemo(
    () => (atom.exampleExplanation ? md(atom.exampleExplanation) : null),
    [atom.exampleExplanation],
  );
  const statementHtml = useMemo(() => (exData?.statement ? md(exData.statement) : null), [exData?.statement]);
  const hintHtmls = useMemo(
    () => (exData?.hints ?? []).map((h, i) => md(`**Hint ${i + 1}:** ${h}`)),
    [exData?.hints],
  );

  return (
    <div className="flex min-h-0 flex-1 flex-col bg-surface" data-testid="atomic-lesson-view">
      {/* Top progress header (responsive, never clips off right edge) */}
      <header className="flex flex-none flex-col gap-2 border-b border-line bg-card px-5 py-2.5">
        <div className="flex min-w-0 items-center gap-3">
          <button
            type="button"
            onClick={handleBackClick}
            className="inline-flex shrink-0 items-center gap-1.5 rounded-lg border border-line px-3 py-1.5 text-[12.5px] font-semibold text-dim hover:bg-hover hover:text-text"
          >
            <ArrowLeft size={14} aria-hidden /> Atomic Path
          </button>

          <div className="flex min-w-0 flex-1 items-center justify-between gap-2 text-[12px]">
            <span className="truncate font-semibold text-text">
              {atom.isMasteryChallenge ? (
                <span className="mr-1.5 rounded bg-purple-600/20 px-1.5 py-0.5 font-mono text-[10px] font-bold text-purple-400">
                  ★ PURPLE MASTERY
                </span>
              ) : atom.isRemediation ? (
                <span className="mr-1.5 rounded bg-warn/20 px-1.5 py-0.5 font-mono text-[10px] font-bold text-warn">
                  ERROR FIX
                </span>
              ) : reviewMode ? (
                <span className="mr-1.5 rounded bg-warn/20 px-1.5 py-0.5 font-mono text-[10px] font-bold text-warn">
                  ACTIVE REVIEW
                </span>
              ) : (
                `A${String(atom.order).padStart(2, "0")} · `
              )}
              {atom.title}
            </span>
            <span className="shrink-0 font-mono text-[11px] text-faint">
              Step {stepIdx + 1} / {steps.length} · 100/100 required
            </span>
          </div>

          {currentStep.kind === "exercise" && (
            <button
              type="button"
              onClick={() => setPeekOpen((v) => !v)}
              className={cn(
                "inline-flex shrink-0 items-center gap-1.5 rounded-lg border px-3 py-1.5 text-[12px] font-semibold transition-colors",
                peekOpen ? "border-accent bg-accent-soft text-accent-text" : "border-line text-dim hover:bg-hover hover:text-text",
              )}
            >
              <BookOpen size={14} aria-hidden /> {peekOpen ? "Hide Concept" : "Peek Concept"}
            </button>
          )}
        </div>

        <div className="flex min-w-0 flex-wrap items-center gap-2">
          <div className="h-2 min-w-[120px] flex-1 overflow-hidden rounded-full bg-panel">
            <div
              className="h-full rounded-full bg-accent transition-all duration-300"
              style={{ width: `${progressPct}%` }}
            />
          </div>
          <div className="flex flex-wrap items-center gap-1" role="tablist" aria-label="Lesson steps">
            {steps.map((s, idx) => {
              const locked = idx > maxUnlockedStepIdx;
              const exMeta = s.kind === "exercise" ? atom.exercises[s.index] : undefined;
              const done = s.kind === "exercise" && exMeta ? Boolean(localMastered[exMeta.noteId]) : idx < stepIdx;
              const active = idx === stepIdx;
              const label =
                s.kind === "concept"
                  ? "Concept"
                  : s.kind === "example"
                    ? "Example"
                    : `Ex ${s.index + 1}`;
              return (
                <button
                  key={idx}
                  type="button"
                  disabled={locked}
                  onClick={() => setStepIdx(idx)}
                  data-testid={`atomic-step-pill-${idx}`}
                  title={locked ? "Master previous exercises (100/100) to unlock" : `Jump to ${label}`}
                  className={cn(
                    "inline-flex items-center gap-1 rounded-md border px-2 py-0.5 font-mono text-[10.5px] font-semibold transition-colors",
                    active
                      ? "border-accent bg-accent text-white"
                      : done
                        ? "border-mint/40 bg-mint/15 text-mint hover:bg-mint/25"
                        : locked
                          ? "cursor-not-allowed border-line/60 bg-panel text-faint opacity-50"
                          : "border-line bg-panel text-dim hover:bg-hover hover:text-text",
                  )}
                >
                  {done && s.kind === "exercise" && <CheckCircle2 size={10} aria-hidden />}
                  {label}
                </button>
              );
            })}
          </div>
        </div>
      </header>

      {/* Main step body */}
      <div
        ref={lessonScrollRef}
        style={{ overflowAnchor: "none" }}
        onScroll={(e) => {
          const top = Math.round(e.currentTarget.scrollTop);
          const key = lessonScrollStorageKey(atom.folder);
          if (scrollSaveTimer.current !== null) window.clearTimeout(scrollSaveTimer.current);
          scrollSaveTimer.current = window.setTimeout(() => {
            scrollSaveTimer.current = null;
            try {
              localStorage.setItem(key, String(top));
            } catch {
              // ignore
            }
          }, 300);
        }}
        className="flex min-h-0 flex-1 overflow-y-auto px-5 py-6"
      >
        <div className="mx-auto flex w-full max-w-3xl flex-col gap-5">
          {penalty && (
            <div
              data-testid="atomic-lesson-penalty-banner"
              className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-danger/50 bg-danger/10 px-4 py-2.5 text-[12.5px] text-danger"
            >
              <span className="inline-flex items-center gap-2 font-semibold">
                <AlertTriangle size={15} aria-hidden />
                Red Penalty Active · Streak at risk ({penalty.passesCompleted}/{penalty.requiredPasses} recovery passes)
              </span>
              <span className="font-mono text-[11px] opacity-90">
                Master all exercises ({penalty.requiredPasses}×) or finish Error Practice N.1 to clear
              </span>
            </div>
          )}
          {/* STEP 1: MICRO-CONCEPT */}
          {currentStep.kind === "concept" && (
            <section className="flex flex-col gap-4 rounded-2xl border border-line bg-card p-6 shadow-sm" data-testid="atomic-step-concept">
              <div className="flex items-center gap-2 font-mono text-[11px] font-semibold uppercase tracking-wider text-accent-text">
                <Sparkles size={14} aria-hidden /> Step 1 · Micro-Concept
              </div>
              <h1 className="text-[22px] font-bold text-text">{atom.title}</h1>
              <div
                className="nv-prose text-[15px] leading-relaxed text-text"
                dangerouslySetInnerHTML={conceptHtml}
              />
              {pitfallHtml && (
                <div className="rounded-xl border border-warn/40 bg-warn/10 px-4 py-3 text-[13.5px] text-text">
                  <div className="mb-1 flex items-center gap-1.5 font-mono text-[10.5px] font-bold uppercase tracking-wider text-warn">
                    <AlertTriangle size={13} aria-hidden /> Common Pitfall
                  </div>
                  <div className="nv-prose nv-inline text-[13.5px]" dangerouslySetInnerHTML={pitfallHtml} />
                </div>
              )}
            </section>
          )}

          {/* STEP 2: ONE WORKED EXAMPLE */}
          {currentStep.kind === "example" && (
            <section className="flex flex-col gap-4 rounded-2xl border border-line bg-card p-6 shadow-sm" data-testid="atomic-step-example">
              <div className="flex items-center justify-between gap-2">
                <span className="flex items-center gap-2 font-mono text-[11px] font-semibold uppercase tracking-wider text-mint">
                  <Play size={14} aria-hidden /> Step 2 · Worked Example
                </span>
                {atom.exampleCode && (
                  <button
                    type="button"
                    disabled={runningExample}
                    onClick={() => void runExampleLocally()}
                    className="inline-flex items-center gap-1.5 rounded-lg bg-accent px-3 py-1.5 text-[12px] font-semibold text-white hover:bg-accent-strong disabled:opacity-50"
                  >
                    <Play size={13} aria-hidden /> {runningExample ? "Running..." : "Run Locally"}
                  </button>
                )}
              </div>

              <h2 className="text-[19px] font-bold text-text">See how {atom.title} works</h2>

              <pre className="overflow-x-auto rounded-xl border border-line bg-panel p-4 font-mono text-[13.5px] text-text">
                {atom.exampleCode || "# No example code yet"}
              </pre>

              {exampleExplHtml && (
                <div className="nv-prose text-[14.5px] text-dim" dangerouslySetInnerHTML={exampleExplHtml} />
              )}

              <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                <div className="rounded-xl border border-line bg-panel p-3.5">
                  <p className="mb-1 font-mono text-[10.5px] uppercase tracking-wider text-faint">Expected Output</p>
                  <pre className="whitespace-pre-wrap font-mono text-[13px] text-mint">
                    {atom.exampleOutput || "(no output)"}
                  </pre>
                </div>
                {exampleRun && (
                  <div className="rounded-xl border border-line bg-panel p-3.5">
                    <p className="mb-1 font-mono text-[10.5px] uppercase tracking-wider text-faint">
                      Live Local Run (exit {exampleRun.exit_code})
                    </p>
                    <pre className="whitespace-pre-wrap font-mono text-[13px] text-text">
                      {exampleRun.stdout || exampleRun.stderr || "(empty output)"}
                    </pre>
                  </div>
                )}
              </div>
            </section>
          )}

          {/* STEP 3..N: PRACTICE EXERCISES */}
          {currentStep.kind === "exercise" && activeExMeta && (
            <>
              {peekOpen && (
                <aside className="rounded-xl border border-accent/30 bg-accent-soft/40 p-4 text-[13.5px]">
                  <p className="mb-1 font-mono text-[10.5px] font-semibold uppercase tracking-wider text-accent-text">
                    Quick Reference · {atom.title}
                  </p>
                  <div className="nv-prose nv-inline text-[13.5px]" dangerouslySetInnerHTML={conceptHtml} />
                  {atom.exampleCode && (
                    <pre className="mt-2 overflow-x-auto rounded-lg bg-panel p-2.5 font-mono text-[12px] text-text">
                      {atom.exampleCode}
                    </pre>
                  )}
                </aside>
              )}

              <section className="flex flex-col gap-4 rounded-2xl border border-line bg-card p-6 shadow-sm" data-testid="atomic-step-exercise">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div>
                    <span className="font-mono text-[10.5px] font-semibold uppercase tracking-wider text-faint">
                      Practice {currentStep.index + 1} of {atom.exercises.length} · {activeExMeta.mode}
                    </span>
                    <h2 className="mt-0.5 text-[19px] font-bold text-text">{activeExMeta.title}</h2>
                  </div>
                  {currentExerciseMastered ? (
                    <span className="inline-flex items-center gap-1.5 rounded-full border border-mint/40 bg-mint/15 px-3 py-1 font-mono text-[11px] font-bold text-mint">
                      <CheckCircle2 size={13} aria-hidden /> Mastered 100/100
                    </span>
                  ) : (
                    <span className="inline-flex items-center gap-1.5 rounded-full border border-warn/40 bg-warn/10 px-3 py-1 font-mono text-[11px] font-semibold text-warn">
                      <Lock size={12} aria-hidden /> 100/100 Required
                    </span>
                  )}
                </div>

                {exLoading && <p className="text-[13.5px] text-dim">Loading exercise...</p>}

                {!exLoading && exData && (
                  <>
                    {statementHtml && (
                      <div
                        className="nv-prose rounded-xl border border-line bg-panel px-4 py-3.5 text-[14.5px]"
                        dangerouslySetInnerHTML={statementHtml}
                      />
                    )}

                    {/* Transparent Grading Checklist for non-quiz exercises so expectations are never hidden */}
                    {!isQuiz && exData.rubric.length > 0 && (
                      <details className="rounded-xl border border-line/80 bg-panel/60 px-4 py-2.5 text-[12.5px]">
                        <summary className="cursor-pointer select-none font-mono text-[11px] font-semibold uppercase tracking-wider text-dim hover:text-text">
                          What gets checked ({exData.rubric.length} criteria for 100/100)
                        </summary>
                        <ul className="mt-2 flex flex-col gap-1 text-dim">
                          {exData.rubric.map((item, idx) => (
                            <li key={idx} className="flex items-start gap-2">
                              <span className="font-mono text-[11px] text-accent-text">{idx + 1}.</span>
                              <span>{item}</span>
                            </li>
                          ))}
                        </ul>
                      </details>
                    )}

                    {/* Progressive Hints */}
                    {exData.hints.length > 0 && (
                      <div className="flex flex-col gap-2">
                        {hintsUsed > 0 && (
                          <ul className="flex flex-col gap-1.5 rounded-xl border border-line bg-panel px-4 py-3 text-[13px] text-dim">
                            {hintHtmls.slice(0, hintsUsed).map((html, i) => (
                              <li key={i} className="nv-prose nv-inline" dangerouslySetInnerHTML={html} />
                            ))}
                          </ul>
                        )}
                        {hintsUsed < exData.hints.length && (
                          <div>
                            <button
                              type="button"
                              onClick={() => setHintsUsed((n) => n + 1)}
                              className="inline-flex items-center gap-1.5 rounded-lg border border-line px-2.5 py-1 text-[12px] text-dim hover:bg-hover hover:text-text"
                            >
                              <Lightbulb size={13} aria-hidden /> Show Hint ({hintsUsed}/{exData.hints.length})
                            </button>
                          </div>
                        )}
                      </div>
                    )}

                    {/* Already-mastered banner so the learner knows they do NOT have to redo it */}
                    {currentExerciseMastered && !graded && (
                      <div
                        data-testid="atomic-already-mastered-banner"
                        className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-mint/40 bg-mint/10 px-4 py-2.5 text-[12.5px] text-mint"
                      >
                        <span className="inline-flex items-center gap-1.5 font-semibold">
                          <CheckCircle2 size={15} aria-hidden />
                          Already mastered (100/100) — you don&apos;t need to redo this exercise to progress.
                        </span>
                        {!isLastStep && (
                          <button
                            type="button"
                            onClick={() => setStepIdx((i) => Math.min(steps.length - 1, i + 1))}
                            className="inline-flex items-center gap-1 rounded-lg bg-mint px-3 py-1 text-[12px] font-bold text-bg hover:opacity-90"
                          >
                            Next Exercise <ArrowRight size={13} aria-hidden />
                          </button>
                        )}
                      </div>
                    )}

                    {/* Answer input */}
                    <div ref={editorAnchorRef} />
                    {isQuiz ? (
                      <ConceptQuizPanel
                        statement={exData.statement}
                        mode={exData.mode.id}
                        value={answer}
                        disabled={busy || Boolean(waiting)}
                        onChange={handleAnswerChange}
                      />
                    ) : isProjectLab ? (
                      <ProjectStructureLab
                        statement={exData.statement}
                        discipline={exData.discipline}
                        value={answer}
                        disabled={busy || Boolean(waiting)}
                        onChange={handleAnswerChange}
                      />
                    ) : isCodeExercise ? (
                      <PracticeCodeEditor
                        value={answer}
                        onChange={handleAnswerChange}
                        language={exData.run_language || exData.code_lang || atom.language || "python"}
                        disabled={busy || Boolean(waiting)}
                        placeholder={
                          exData.local_grade
                            ? "Write your code here and click Check Answer for instant grading..."
                            : "Write your code here and test it locally before submitting for AI grading..."
                        }
                        mode={exData.mode.id}
                      />
                    ) : (
                      <textarea
                        value={answer}
                        onChange={(e) => handleAnswerChange(e.target.value)}
                        disabled={busy || Boolean(waiting)}
                        rows={6}
                        placeholder="Write your answer in English..."
                        className="w-full rounded-xl border border-line bg-panel px-4 py-3 font-mono text-[13.5px] text-text focus:border-accent focus:outline-none"
                      />
                    )}

                    {(() => {
                      const specLab = detectSpecializedLab(atom.area, atom.language, atom.title);
                      return specLab ? (
                        <SpecializedLabHost
                          lab={specLab}
                          initialCode={answer || undefined}
                          collapsible
                          onUseAnswer={(val) => handleAnswerChange(val)}
                        />
                      ) : null;
                    })()}

                    {/* Submit actions: show instant Check Answer when locally gradable; show AI Grade ONLY when AI is required */}
                    <div className="flex flex-wrap items-center gap-2">
                      {exData.local_grade ? (
                        <button
                          type="button"
                          data-testid="atomic-check-local-btn"
                          disabled={busy || !answer.trim()}
                          onClick={() => void submitForGrade("")}
                          className="inline-flex items-center gap-1.5 rounded-xl bg-accent px-4 py-2 text-[13px] font-semibold text-white hover:bg-accent-strong disabled:cursor-not-allowed disabled:opacity-50"
                        >
                          <CheckCircle2 size={14} aria-hidden /> {busy ? "Checking..." : "Check Answer"}
                        </button>
                      ) : (
                        <>
                          <button
                            type="button"
                            data-testid="atomic-submit-ai-btn"
                            disabled={busy || Boolean(waiting) || !answer.trim()}
                            onClick={() => void submitForGrade("")}
                            className="inline-flex items-center gap-1.5 rounded-xl bg-accent px-4 py-2 text-[13px] font-semibold text-white hover:bg-accent-strong disabled:cursor-not-allowed disabled:opacity-50"
                          >
                            <Send size={14} aria-hidden /> {busy ? "Grading..." : "Submit for AI Grade"}
                          </button>
                          <button
                            type="button"
                            data-testid="atomic-web-ai-btn"
                            disabled={busy || Boolean(waiting) || !answer.trim()}
                            onClick={() => void submitForGrade("bridge")}
                            title="Copy the grading prompt to paste into any Web AI (ChatGPT, Claude, Gemini…), then paste the JSON reply back here"
                            className="inline-flex items-center gap-1.5 rounded-xl border border-accent/40 bg-accent-soft/40 px-3.5 py-2 text-[12.5px] font-semibold text-accent-text hover:bg-accent-soft disabled:cursor-not-allowed disabled:opacity-50"
                          >
                            <Sparkles size={13} aria-hidden /> Web AI (Copy / Paste)
                          </button>
                          <button
                            type="button"
                            data-testid="atomic-agent-handoff-btn"
                            disabled={busy || Boolean(waiting) || !answer.trim()}
                            onClick={() => void submitForGrade("agent")}
                            className="inline-flex items-center gap-1.5 rounded-xl border border-line px-3.5 py-2 text-[12.5px] font-semibold text-dim hover:bg-hover hover:text-text disabled:cursor-not-allowed disabled:opacity-50"
                          >
                            <Copy size={13} aria-hidden /> Grade via Agent Handoff
                          </button>
                        </>
                      )}
                    </div>

                    {waiting && (
                      <div
                        data-testid="atomic-waiting-panel"
                        className="flex flex-col gap-3 rounded-xl border border-accent/40 bg-accent-soft/60 px-4 py-3.5 text-[13px] text-text"
                      >
                        <div className="flex flex-wrap items-center justify-between gap-2">
                          <span className="font-medium text-accent-text">
                            {waiting.bridge
                              ? "Prompt copied! Paste it into your Web AI (ChatGPT, Claude, Gemini…), then paste the JSON reply below."
                              : "Waiting for AI agent grade... (auto-detects response file, or paste the JSON reply below)"}
                          </span>
                          <div className="flex flex-wrap items-center gap-1.5">
                            {waiting.prompt && (
                              <button
                                type="button"
                                onClick={() =>
                                  void copyText(waiting.prompt!).then((ok) =>
                                    toast(ok ? "info" : "error", ok ? "Prompt copied again." : "Could not copy prompt."),
                                  )
                                }
                                className="inline-flex items-center gap-1 rounded-lg border border-accent/40 bg-card px-2.5 py-1 text-[11.5px] font-semibold text-accent-text hover:bg-hover"
                              >
                                <Copy size={12} aria-hidden /> Copy Prompt
                              </button>
                            )}
                            <button
                              type="button"
                              disabled={busy}
                              onClick={() => void pasteGrade()}
                              className="inline-flex items-center gap-1 rounded-lg bg-accent px-2.5 py-1 text-[11.5px] font-semibold text-white hover:bg-accent-strong disabled:opacity-50"
                            >
                              <ClipboardPaste size={12} aria-hidden /> Paste from Clipboard
                            </button>
                            <button
                              type="button"
                              disabled={busy}
                              onClick={() => void discardWaiting()}
                              className="inline-flex items-center gap-1 rounded-lg border border-line bg-card px-2 py-1 text-[11.5px] font-semibold text-dim hover:bg-hover hover:text-text disabled:opacity-50"
                            >
                              <X size={12} aria-hidden /> Cancel
                            </button>
                          </div>
                        </div>

                        <div className="flex flex-col gap-2">
                          <textarea
                            data-testid="atomic-paste-json-input"
                            value={pastedJson}
                            onChange={(e) => setPastedJson(e.target.value)}
                            disabled={busy}
                            rows={4}
                            placeholder='Paste the JSON grade from your Web AI here (e.g. { "score": 100, "verdict": "correct", ... })'
                            className="w-full rounded-lg border border-line bg-card px-3 py-2 font-mono text-[12px] text-text focus:border-accent focus:outline-none"
                          />
                          <div className="flex items-center justify-end">
                            <button
                              type="button"
                              data-testid="atomic-apply-json-btn"
                              disabled={busy || !pastedJson.trim()}
                              onClick={() => void applyGradeJson(pastedJson)}
                              className="inline-flex items-center gap-1.5 rounded-lg bg-accent px-3.5 py-1.5 text-[12px] font-semibold text-white hover:bg-accent-strong disabled:cursor-not-allowed disabled:opacity-50"
                            >
                              <CheckCircle2 size={13} aria-hidden /> {busy ? "Applying..." : "Apply Pasted Grade"}
                            </button>
                          </div>
                        </div>
                      </div>
                    )}

                    {statusMsg && (
                      <p className="rounded-lg border border-danger/40 bg-danger/10 px-3 py-2 text-[12.5px] text-danger">
                        {statusMsg}
                      </p>
                    )}

                    {graded && (
                      <ResultCard
                        result={graded.result}
                        quality={graded.quality}
                        rubric={exData.rubric}
                        onRetry={retryExercise}
                        banner={
                          graded.result.score < ATOMIC_MASTERY_SCORE ? (
                            <p className="rounded-lg border border-warn/40 bg-warn/10 px-3 py-2 text-[12.5px] font-semibold text-warn">
                              100/100 required to unlock the next step. Review the errors above (saved to your Error Log) and try again.
                            </p>
                          ) : (
                            <p className="rounded-lg border border-mint/40 bg-mint/15 px-3 py-2 text-[12.5px] font-semibold text-mint">
                              Perfect 100/100! Exercise mastered — you can advance now.
                            </p>
                          )
                        }
                      />
                    )}
                  </>
                )}
              </section>
            </>
          )}

          {/* Celebration banner when entire Atom hits 100/100 */}
          {allExercisesMastered && isLastStep && (
            <section className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-mint/40 bg-mint/10 px-5 py-4">
              <div className="flex items-center gap-3">
                <Trophy size={24} className="text-mint" aria-hidden />
                <div>
                  <h3 className="text-[15px] font-bold text-text">Atom Mastered (100/100)</h3>
                  <p className="text-[12.5px] text-dim">All exercises passed at 100/100. The next Atom or Phase is now unlocked.</p>
                </div>
              </div>
              {onNextAtom ? (
                <button
                  type="button"
                  onClick={onNextAtom}
                  className="inline-flex items-center gap-1.5 rounded-xl bg-mint px-4 py-2 text-[13px] font-bold text-bg hover:opacity-90"
                >
                  Next Atom <ArrowRight size={14} aria-hidden />
                </button>
              ) : (
                <button
                  type="button"
                  onClick={onBack}
                  className="inline-flex items-center gap-1.5 rounded-xl bg-mint px-4 py-2 text-[13px] font-bold text-bg hover:opacity-90"
                >
                  Back to Atomic Path
                </button>
              )}
            </section>
          )}
        </div>
      </div>

      {/* Bottom step navigation footer */}
      <footer className="flex flex-none items-center justify-between border-t border-line bg-card px-5 py-3">
        <button
          type="button"
          disabled={stepIdx === 0}
          onClick={() => setStepIdx((i) => Math.max(0, i - 1))}
          className="inline-flex items-center gap-1.5 rounded-xl border border-line px-3.5 py-2 text-[13px] font-semibold text-dim hover:bg-hover hover:text-text disabled:cursor-not-allowed disabled:opacity-40"
        >
          <ArrowLeft size={14} aria-hidden /> Previous
        </button>

        <div className="flex items-center gap-2">
          {currentStep.kind === "exercise" && graded && (
            <button
              type="button"
              onClick={retryExercise}
              className="inline-flex items-center gap-1.5 rounded-xl border border-accent/50 bg-accent-soft px-3.5 py-2 text-[13px] font-semibold text-accent-text hover:bg-accent hover:text-white transition-colors"
            >
              {graded.result.score < ATOMIC_MASTERY_SCORE ? "Fix & Try Again" : "Repeat Exercise"}
            </button>
          )}
          {!isLastStep ? (
            <button
              type="button"
              disabled={!canAdvance}
              title={!canAdvance ? "Achieve 100/100 on this exercise to unlock the next step" : undefined}
              onClick={() => setStepIdx((i) => Math.min(steps.length - 1, i + 1))}
              className="inline-flex items-center gap-1.5 rounded-xl bg-accent px-4 py-2 text-[13px] font-semibold text-white hover:bg-accent-strong disabled:cursor-not-allowed disabled:opacity-40"
            >
              {currentStep.kind === "concept"
                ? "Continue to Example"
                : currentStep.kind === "example"
                  ? "Start Practice"
                  : "Next Exercise"}{" "}
              <ArrowRight size={14} aria-hidden />
            </button>
          ) : (
            <button
              type="button"
              disabled={!allExercisesMastered}
              onClick={onNextAtom ?? onBack}
              className="inline-flex items-center gap-1.5 rounded-xl bg-mint px-4 py-2 text-[13px] font-bold text-bg hover:opacity-90 disabled:cursor-not-allowed disabled:opacity-40"
            >
              {allExercisesMastered ? (onNextAtom ? "Continue to Next Atom" : "Finish Atom") : "100/100 Required to Finish"}
            </button>
          )}
        </div>
      </footer>
    </div>
  );
}
