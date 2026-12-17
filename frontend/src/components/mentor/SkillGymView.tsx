/**
 * Adaptive Non-Repeating Skill Gym ("Gimnasio de Habilidades Adaptativo") — 3-Axis Notion Workspace:
 * - Axis 1: Category (Lógica · Frontend · Databases · Backend · Tooling & Git)
 * - Axis 2: Subcategory -> Concrete Skill
 * - Axis 3: Independent Language / Engine / Lab selector ("Practicar con:")
 * - Closed-loop Error-Driven Remediation consuming real StudyErrorManager records.
 * - 2-Screen Flow: Selectable 6-drill Lobby Catalog -> Dedicated 2-column Specialized Exercise Window.
 */

import {
  AlertTriangle,
  ArrowLeft,
  ArrowRight,
  Bot,
  CheckCircle2,
  ChevronRight,
  ClipboardPaste,
  Code2,
  Copy,
  Database,
  Globe,
  KeyRound,
  Layout,
  Lightbulb,
  Loader2,
  PanelLeftClose,
  PanelLeftOpen,
  Play,
  RefreshCw,
  Server,
  Shuffle,
  Sparkles,
  Target,
  Terminal,
  Wrench,
  Zap,
} from "lucide-react";
import { useEffect, useMemo, useState } from "react";
import { api } from "../../lib/bridge";
import { copyText } from "../../lib/clipboard";
import {
  buildAdaptiveDrillBatch,
  buildGymGeneratePrompt,
  buildGymVerifyPrompt,
  computeAdaptiveDifficulty,
  getGymMedium,
  getGymTrack,
  GYM_METHODS,
  GYM_TRACKS,
  loadGymState,
  mapErrorToTrackId,
  parseGymDrillJson,
  parseGymGradeJson,
  pickNextAdaptiveSeed,
  saveGymState,
  type GymChannel,
  type GymDifficulty,
  type GymDrill,
  type GymErrorSignal,
  type GymGradeResult,
  type GymState,
  type GymTrackId,
} from "../../lib/skillGym";
import { useApp } from "../../store/app";
import { useMentorTesting } from "../../store/mentorTesting";
import { SpecializedLabHost } from "../labs/SpecializedLabHost";
import { cn } from "../ui";

function trackIcon(id: GymTrackId) {
  switch (id) {
    case "logic":
      return Code2;
    case "frontend":
      return Layout;
    case "databases":
      return Database;
    case "backend":
      return Server;
    case "tooling":
      return Wrench;
  }
}

export function SkillGymView({ space = "Programación" }: { space?: string }) {
  const toast = useApp((s) => s.toast);
  const testingMode = useMentorTesting((s) => s.enabled);

  const [state, setState] = useState<GymState>(() => loadGymState());
  const [activeErrors, setActiveErrors] = useState<GymErrorSignal[]>([]);
  const [sidebarOpen, setSidebarOpen] = useState(true);

  // 3-Axis Selection State
  const [trackId, setTrackId] = useState<GymTrackId>("logic");
  const [subcategoryId, setSubcategoryId] = useState<string>("");
  const [selectedSkill, setSelectedSkill] = useState<string>("");
  const [mediumId, setMediumId] = useState<string>(
    () => loadGymState().preferredMediumByTrack.logic || "python",
  );
  const [interleaving, setInterleaving] = useState(false);
  const [diffOverride, setDiffOverride] = useState<GymDifficulty | "auto">("auto");
  const [channel, setChannel] = useState<GymChannel>("api");
  const [batchSeed, setBatchSeed] = useState(0);
  const [showCustomGen, setShowCustomGen] = useState(false);
  const [busy, setBusy] = useState(false);

  // Screen 2: Dedicated Specialized Exercise Window
  const [activeDrill, setActiveDrill] = useState<GymDrill | null>(null);
  const [answer, setAnswer] = useState<string>("");
  const [checkedRubric, setCheckedRubric] = useState<Record<number, boolean>>({});
  const [showHints, setShowHints] = useState(false);
  const [webPasteJson, setWebPasteJson] = useState("");
  const [webGradePaste, setWebGradePaste] = useState("");
  const [grade, setGrade] = useState<GymGradeResult | null>(null);

  // Load real unresolved StudyErrors from StudyErrorManager on mount
  useEffect(() => {
    let alive = true;
    void api
      .skillGymErrors?.()
      ?.then((res) => {
        if (alive && Array.isArray(res?.errors)) setActiveErrors(res.errors);
      })
      .catch(() => {
        /* fallback gracefully when running in isolated tests */
      });
    return () => {
      alive = false;
    };
  }, []);

  const selectedTrack = useMemo(() => getGymTrack(trackId), [trackId]);
  const selectedMedium = useMemo(() => getGymMedium(selectedTrack, mediumId), [selectedTrack, mediumId]);
  const activeSubcategory = useMemo(
    () => selectedTrack.subcategories.find((s) => s.id === subcategoryId) ?? null,
    [selectedTrack, subcategoryId],
  );
  const visibleSkills = useMemo(
    () => (activeSubcategory ? activeSubcategory.skills : selectedTrack.patterns),
    [activeSubcategory, selectedTrack],
  );
  const adaptiveDiff = useMemo(
    () => (diffOverride === "auto" ? computeAdaptiveDifficulty(trackId, state) : diffOverride),
    [diffOverride, trackId, state],
  );

  const errorCountByTrack = useMemo(() => {
    const counts: Record<GymTrackId, number> = { logic: 0, frontend: 0, databases: 0, backend: 0, tooling: 0 };
    for (const err of activeErrors) {
      counts[mapErrorToTrackId(err)] += 1;
    }
    return counts;
  }, [activeErrors]);

  // Catalog of 6 unique drills (Slots 1-2 automatically target unresolved errors in this category!)
  const catalogDrills = useMemo(
    () =>
      buildAdaptiveDrillBatch(trackId, state, {
        count: 6,
        interleaving,
        ...(diffOverride !== "auto" ? { difficultyOverride: diffOverride } : {}),
        ...(subcategoryId ? { subcategoryId } : {}),
        ...(selectedSkill ? { patternOverride: selectedSkill } : {}),
        mediumId: selectedMedium.id,
        activeErrors,
        batchSeed,
      }),
    [trackId, state, interleaving, diffOverride, subcategoryId, selectedSkill, selectedMedium.id, activeErrors, batchSeed],
  );

  const activeTrack = useMemo(
    () => (activeDrill ? getGymTrack(activeDrill.trackId) : selectedTrack),
    [activeDrill, selectedTrack],
  );

  const handleSelectTrack = (nextTrackId: GymTrackId) => {
    const nextTrack = getGymTrack(nextTrackId);
    setTrackId(nextTrackId);
    setSubcategoryId("");
    setSelectedSkill("");
    const savedMed = state.preferredMediumByTrack[nextTrackId] || nextTrack.mediums[0]!.id;
    setMediumId(savedMed);
  };

  const handleSelectSubcategory = (nextSubId: string) => {
    setSubcategoryId(nextSubId);
    setSelectedSkill("");
    const sub = selectedTrack.subcategories.find((s) => s.id === nextSubId);
    if (sub?.defaultMediumId) {
      setMediumId(sub.defaultMediumId);
    }
  };

  const handleSelectMedium = (nextMediumId: string) => {
    setMediumId(nextMediumId);
    const nextState: GymState = {
      ...state,
      preferredMediumByTrack: { ...state.preferredMediumByTrack, [trackId]: nextMediumId },
    };
    setState(nextState);
    saveGymState(nextState, testingMode);
  };

  const registerFingerprint = (nextDrill: GymDrill) => {
    if (state.fingerprints.some((f) => f.key === nextDrill.fingerprintKey)) return;
    const nextState: GymState = {
      ...state,
      fingerprints: [
        ...state.fingerprints,
        {
          key: nextDrill.fingerprintKey,
          trackId: nextDrill.trackId,
          pattern: nextDrill.pattern,
          domain: nextDrill.domain,
          constraint: nextDrill.constraint,
          mediumId: nextDrill.mediumId,
          difficulty: nextDrill.difficulty,
          at: new Date().toISOString(),
        },
      ],
    };
    setState(nextState);
    saveGymState(nextState, testingMode);
  };

  const openExercise = (drill: GymDrill) => {
    setActiveDrill(drill);
    setAnswer(drill.starterCode || "");
    setCheckedRubric({});
    setShowHints(false);
    setGrade(null);
    setWebGradePaste("");
    registerFingerprint(drill);
  };

  const nextSeedFor = (tId: GymTrackId = trackId) => {
    const trackErrors = activeErrors.filter((e) => mapErrorToTrackId(e) === tId);
    return pickNextAdaptiveSeed(tId, state, {
      interleaving,
      ...(diffOverride !== "auto" ? { difficultyOverride: diffOverride } : {}),
      ...(subcategoryId ? { subcategoryId } : {}),
      ...(selectedSkill ? { patternOverride: selectedSkill } : {}),
      mediumId: selectedMedium.id,
      ...(trackErrors[0] && !selectedSkill ? { sourceError: trackErrors[0] } : {}),
    });
  };

  const handleCopyGeneratePrompt = async (ch: "agent" | "web") => {
    const seed = nextSeedFor();
    const prompt = buildGymGeneratePrompt(seed, state.fingerprints, ch);
    const ok = await copyText(prompt);
    toast(
      ok ? "info" : "error",
      ok
        ? `Prompt (${ch === "agent" ? "Agente" : "Chat Web"}) copiado con 0 repeticiones${seed.sourceError ? " + error activo inyectado" : ""}.`
        : "No se pudo copiar.",
    );
  };

  const handleImportWebDrill = () => {
    try {
      const seed = nextSeedFor();
      const imported = parseGymDrillJson(webPasteJson, seed);
      setWebPasteJson("");
      setShowCustomGen(false);
      openExercise(imported);
      toast("info", `Ejercicio «${imported.title}» importado y abierto.`);
    } catch (e) {
      toast("error", (e as Error).message || "JSON de ejercicio inválido.");
    }
  };

  const handleGenerateViaApi = async () => {
    setBusy(true);
    try {
      const seed = nextSeedFor();
      const prompt = buildGymGeneratePrompt(seed, state.fingerprints, "api");
      const res = await api.skillGymGenerate(prompt);
      const imported = parseGymDrillJson(res.raw, seed);
      setShowCustomGen(false);
      openExercise(imported);
      toast("info", `Ejercicio adaptativo generado: ${imported.title}`);
    } catch (e) {
      toast("error", (e as Error).message || "No se pudo generar con API Key.");
    } finally {
      setBusy(false);
    }
  };

  const applyGradeResult = (res: GymGradeResult) => {
    if (!activeDrill) return;
    setGrade(res);
    const nextDiff =
      res.score >= 100
        ? (Math.min(4, activeDrill.difficulty + 1) as GymDifficulty)
        : res.score < 70 && activeDrill.difficulty > 1
          ? ((activeDrill.difficulty - 1) as GymDifficulty)
          : activeDrill.difficulty;

    const nextWeak = { ...state.weakPatternByTrack };
    const nextErrorStreaks = { ...state.errorStreakById };

    if (res.score < 80) {
      nextWeak[activeDrill.trackId] = res.weakPattern || activeDrill.pattern;
      const errMsg = res.errors[0] || res.feedback || `Fallo en ${activeDrill.pattern}`;
      // Record real error into StudyErrorManager (auto-skipped on disk in Testing Mode) + session list
      void api
        .skillGymRecordError?.({
          category: activeDrill.trackId === "logic" ? "logical" : "implementation",
          discipline: activeDrill.trackId,
          skill: activeDrill.pattern,
          topic: `${activeDrill.pattern} (${activeDrill.mediumLabel})`,
          wrongAnswer: answer.slice(0, 400),
          explanation: errMsg,
          fix: activeDrill.constraint,
        })
        ?.catch(() => {});

      setActiveErrors((prev) => {
        const idx = prev.findIndex((e) => e.skill === activeDrill.pattern && mapErrorToTrackId(e) === activeDrill.trackId);
        if (idx >= 0) {
          const copy = [...prev];
          copy[idx] = { ...copy[idx]!, repeat_count: copy[idx]!.repeat_count + 1, explanation: errMsg };
          return copy;
        }
        return [
          {
            id: `session_${Date.now().toString(36)}`,
            category: "logical",
            topic: activeDrill.pattern,
            discipline: activeDrill.trackId,
            skill: activeDrill.pattern,
            explanation: errMsg,
            fix_en: activeDrill.constraint,
            repeat_count: 1,
            last_seen: new Date().toISOString(),
          },
          ...prev,
        ];
      });
    } else if (res.score >= 100) {
      delete nextWeak[activeDrill.trackId];
      if (activeDrill.sourceError) {
        const eid = activeDrill.sourceError.id;
        const streak = (nextErrorStreaks[eid] ?? 0) + 1;
        nextErrorStreaks[eid] = streak;
        if (streak >= 2) {
          void api.skillGymResolveError?.(eid)?.catch(() => {});
          setActiveErrors((prev) => prev.filter((e) => e.id !== eid));
          toast("info", `Error «${activeDrill.sourceError.skill || activeDrill.sourceError.topic}» marcado como resuelto (2/2 aciertos).`);
        }
      }
    }

    const nextState: GymState = {
      ...state,
      difficultyByTrack: { ...state.difficultyByTrack, [activeDrill.trackId]: nextDiff },
      weakPatternByTrack: nextWeak,
      errorStreakById: nextErrorStreaks,
      completed: [
        ...state.completed,
        {
          drillId: activeDrill.id,
          fingerprintKey: activeDrill.fingerprintKey,
          trackId: activeDrill.trackId,
          title: activeDrill.title,
          pattern: activeDrill.pattern,
          mediumId: activeDrill.mediumId,
          difficulty: activeDrill.difficulty,
          score: res.score,
          answer,
          feedback: res.feedback,
          completedAt: new Date().toISOString(),
        },
      ],
    };
    setState(nextState);
    saveGymState(nextState, testingMode);

    if (res.score >= 100 && !testingMode) {
      try {
        if (localStorage.getItem("nv.atomic.autoSyncGithub") === "true") {
          const targetDir = localStorage.getItem("nv.atomic.portfolioRepoDir") || undefined;
          void api.atomicPortfolioSync({ space, push: true, ...(targetDir ? { targetDir } : {}) }).catch(() => {});
        }
      } catch {
        /* ignore */
      }
    }
  };

  const handleCopyVerifyPrompt = async (ch: "agent" | "web") => {
    if (!activeDrill) return;
    const prompt = buildGymVerifyPrompt(activeDrill, answer, ch);
    const ok = await copyText(prompt);
    toast(
      ok ? "info" : "error",
      ok ? `Prompt de verificación (${ch === "agent" ? "Agente" : "Chat Web"}) copiado.` : "No se pudo copiar.",
    );
  };

  const handleImportWebGrade = () => {
    try {
      const res = parseGymGradeJson(webGradePaste);
      applyGradeResult(res);
      setWebGradePaste("");
      toast(res.score >= 100 ? "info" : "error", `Evaluación aplicada: ${res.score}/100`);
    } catch (e) {
      toast("error", (e as Error).message || "JSON de evaluación inválido.");
    }
  };

  const handleVerifyViaApi = async () => {
    if (!activeDrill) return;
    setBusy(true);
    try {
      const prompt = buildGymVerifyPrompt(activeDrill, answer, "api");
      const res = await api.skillGymGrade(prompt);
      const parsed = parseGymGradeJson(res.raw);
      applyGradeResult(parsed);
      toast(parsed.score >= 100 ? "info" : "error", `Evaluado: ${parsed.score}/100`);
    } catch (e) {
      toast("error", (e as Error).message || "No se pudo verificar con API Key.");
    } finally {
      setBusy(false);
    }
  };

  const perfectCount = state.completed.filter((c) => c.score >= 100).length;

  // =========================================================================
  // SCREEN 2: DEDICATED SPECIALIZED EXERCISE WINDOW
  // =========================================================================
  if (activeDrill) {
    const rubricDone = activeDrill.rubric.filter((_, i) => checkedRubric[i]).length;
    const methodMeta = GYM_METHODS[activeDrill.method];

    return (
      <section
        className="flex min-h-[calc(100vh-116px)] w-full flex-col bg-bg"
        data-testid="skill-gym-exercise-window"
      >
        <header className="flex flex-none flex-wrap items-center justify-between gap-2 border-b border-line bg-panel px-4 py-2.5">
          <div className="flex min-w-0 items-center gap-2">
            <button
              type="button"
              data-testid="gym-back-to-catalog-btn"
              onClick={() => setActiveDrill(null)}
              className="inline-flex items-center gap-1.5 rounded-lg border border-line bg-card px-2.5 py-1 text-[12px] font-medium text-text hover:border-line-strong hover:bg-hover"
            >
              <ArrowLeft size={13} /> Volver al catálogo
            </button>
            <span className="text-faint">/</span>
            <span className="truncate text-[12px] text-dim">{activeTrack.shortLabel}</span>
            <ChevronRight size={13} className="flex-none text-faint" />
            <span className="truncate text-[12px] text-dim">{activeDrill.subcategoryLabel}</span>
            <ChevronRight size={13} className="flex-none text-faint" />
            <span className="truncate text-[12.5px] font-semibold text-text">{activeDrill.pattern}</span>
          </div>

          <div className="flex items-center gap-2">
            <span className="rounded-md border border-line bg-card px-2 py-0.5 font-mono text-[11px] text-accent-text">
              {activeDrill.mediumLabel} · D{activeDrill.difficulty}
            </span>
            {testingMode && (
              <span className="rounded-md border border-amber-500/40 bg-amber-500/15 px-2 py-0.5 text-[11px] font-semibold text-amber-300">
                Testing
              </span>
            )}
            <button
              type="button"
              onClick={() => {
                const next = buildAdaptiveDrillBatch(activeDrill.trackId, state, {
                  count: 1,
                  patternOverride: activeDrill.pattern,
                  mediumId: activeDrill.mediumId,
                  difficultyOverride: activeDrill.difficulty,
                  batchSeed: batchSeed + 1,
                })[0];
                setBatchSeed((b) => b + 1);
                if (next) openExercise(next);
              }}
              className="inline-flex items-center gap-1.5 rounded-lg border border-line bg-card px-2.5 py-1 text-[11.5px] font-medium text-text hover:bg-hover"
            >
              <RefreshCw size={12} /> Otra variante inédita
            </button>
          </div>
        </header>

        <div className="mx-auto grid w-full max-w-[1440px] flex-1 grid-cols-1 gap-6 p-5 xl:grid-cols-[minmax(360px,0.9fr)_minmax(480px,1.25fr)]">
          {/* Left Column: Structured Notion Document Spec */}
          <article className="flex flex-col gap-5 rounded-xl border border-line bg-panel p-6">
            <div className="space-y-2 border-b border-line pb-4">
              <div className="flex flex-wrap items-center gap-2">
                {activeDrill.isErrorRemediation && activeDrill.sourceError && (
                  <span className="inline-flex items-center gap-1 rounded-md border border-rose-400/40 bg-rose-500/15 px-2 py-0.5 text-[11px] font-semibold text-rose-200">
                    <AlertTriangle size={11} /> Cura tu error (×{activeDrill.sourceError.repeat_count})
                  </span>
                )}
                <span className="rounded-md bg-accent/15 px-2 py-0.5 font-mono text-[11px] font-semibold text-accent-text">
                  {methodMeta.shortLabel}
                </span>
                <span className="rounded-md border border-line bg-card px-2 py-0.5 text-[11px] text-dim">
                  {activeDrill.mediumLabel}
                </span>
              </div>
              <h1 className="text-[21px] font-bold leading-snug text-text">{activeDrill.title}</h1>
            </div>

            {/* Why this error drill was chosen */}
            {activeDrill.sourceError && (
              <div className="space-y-1 rounded-xl border border-rose-400/35 bg-rose-500/10 p-3.5 text-[12px]">
                <p className="font-semibold text-rose-200">Por qué te toca este reto (Error detectado)</p>
                <p className="text-rose-100/90">{activeDrill.sourceError.explanation || activeDrill.sourceError.topic}</p>
                <p className="text-[11px] text-rose-200/80">
                  Variación isomórfica: mismo punto débil en un dominio nuevo. Aprueba 2 variantes 100/100 para marcarlo resuelto.
                </p>
              </div>
            )}

            {/* Notion-style Property Table */}
            <dl className="grid grid-cols-1 gap-y-2 border-b border-line pb-4 text-[12.5px] sm:grid-cols-[130px_1fr]">
              <dt className="font-medium text-faint">Categoría</dt>
              <dd className="text-text">{activeTrack.shortLabel} · {activeDrill.subcategoryLabel}</dd>

              <dt className="font-medium text-faint">Skill</dt>
              <dd className="font-medium text-accent-text">{activeDrill.pattern}</dd>

              <dt className="font-medium text-faint">Practicar con</dt>
              <dd className="font-mono text-[12px] text-text">{activeDrill.mediumLabel}</dd>

              <dt className="font-medium text-faint">Método</dt>
              <dd className="text-dim">{methodMeta.label}</dd>

              <dt className="font-medium text-faint">Dominio</dt>
              <dd>
                <span className="rounded bg-card px-2 py-0.5 font-mono text-[11.5px] text-text">
                  {activeDrill.domain}
                </span>
              </dd>
            </dl>

            {/* Statement & Variation Theory Constraint */}
            <div className="space-y-3">
              <p className="text-[13.5px] leading-relaxed text-text">{activeDrill.statement}</p>

              <div className="flex items-start gap-3 rounded-xl border border-accent/35 bg-accent/10 p-3.5">
                <Zap size={16} className="mt-0.5 flex-none text-accent-text" />
                <div className="space-y-0.5">
                  <p className="text-[12px] font-semibold text-text">Restricción obligatoria (Variation Theory)</p>
                  <p className="font-mono text-[12.5px] text-accent-text">{activeDrill.constraint}</p>
                </div>
              </div>
            </div>

            {/* Interactive Rubric Checklist */}
            <div className="space-y-2">
              <div className="flex items-center justify-between">
                <h2 className="text-[11.5px] font-semibold uppercase tracking-wider text-faint">
                  Qué debe incluir tu respuesta
                </h2>
                <span className="font-mono text-[11px] text-dim">
                  {rubricDone}/{activeDrill.rubric.length}
                </span>
              </div>
              <div className="space-y-1.5">
                {activeDrill.rubric.map((item, idx) => {
                  const done = Boolean(checkedRubric[idx]);
                  return (
                    <label
                      key={item}
                      className={cn(
                        "flex cursor-pointer items-start gap-2.5 rounded-lg border px-3 py-2 text-[12.5px] transition",
                        done
                          ? "border-emerald-500/40 bg-emerald-500/10 text-emerald-100 line-through decoration-emerald-400/60"
                          : "border-line bg-card text-text hover:border-line-strong",
                      )}
                    >
                      <input
                        type="checkbox"
                        checked={done}
                        onChange={(e) => setCheckedRubric((p) => ({ ...p, [idx]: e.target.checked }))}
                        className="mt-0.5 accent-emerald-500"
                      />
                      <span>{item}</span>
                    </label>
                  );
                })}
              </div>
            </div>

            {activeDrill.hints.length > 0 && (
              <div className="mt-auto border-t border-line pt-3">
                <button
                  type="button"
                  onClick={() => setShowHints((v) => !v)}
                  className="inline-flex items-center gap-1.5 text-[12px] font-medium text-dim hover:text-text"
                >
                  <Lightbulb size={13} className="text-amber-300" />
                  {showHints ? "Ocultar pistas" : `Mostrar pistas progresivas (${activeDrill.hints.length})`}
                </button>
                {showHints && (
                  <ul className="mt-2 space-y-1.5 rounded-lg border border-amber-500/30 bg-amber-500/10 p-3 text-[12px] text-amber-100">
                    {activeDrill.hints.map((h) => (
                      <li key={h}>• {h}</li>
                    ))}
                  </ul>
                )}
              </div>
            )}
          </article>

          {/* Right Column: Specialized Interactive Lab + Solution + 3-Channel Verification */}
          <div className="flex flex-col gap-4">
            {activeDrill.lab !== "code" && (
              <div className="rounded-xl border border-line bg-panel p-4">
                <SpecializedLabHost
                  lab={activeDrill.lab}
                  initialCode={activeDrill.starterCode}
                  sqlSeed={activeDrill.sqlSeed}
                  nosqlSeed={activeDrill.nosqlSeed}
                  onUseAnswer={(labOut) => {
                    setAnswer(labOut);
                    toast("info", "Salida del laboratorio cargada en tu entrega.");
                  }}
                />
              </div>
            )}

            <div className="overflow-hidden rounded-xl border border-line bg-panel">
              <div className="flex items-center justify-between border-b border-line bg-card px-4 py-2">
                <div className="flex items-center gap-2">
                  <span className="font-mono text-[11.5px] font-semibold text-accent-text">
                    {activeDrill.mediumLabel}
                  </span>
                  <span className="text-[11.5px] text-dim">· Tu solución / entrega</span>
                </div>
                <span className="text-[11px] text-faint">{methodMeta.shortLabel}</span>
              </div>
              <textarea
                data-testid="gym-answer-textarea"
                value={answer}
                onChange={(e) => setAnswer(e.target.value)}
                rows={activeDrill.lab === "code" ? 13 : 6}
                placeholder="Escribe tu plan, código, consulta SQL/NoSQL o explicación técnica aquí..."
                className="w-full resize-y bg-transparent p-4 font-mono text-[12.5px] leading-relaxed text-text placeholder:font-sans placeholder:text-faint focus:outline-none"
              />
            </div>

            {/* Unified 3-Channel Verification Card */}
            <div className="space-y-3 rounded-xl border border-line bg-panel p-4">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <h3 className="flex items-center gap-1.5 text-[12px] font-semibold uppercase tracking-wider text-faint">
                  <Sparkles size={13} className="text-accent-text" />
                  Verificar solución
                </h3>
                <div className="grid grid-cols-3 gap-1 rounded-lg border border-line bg-bg p-0.5">
                  <button
                    type="button"
                    onClick={() => setChannel("api")}
                    className={cn(
                      "inline-flex items-center justify-center gap-1 rounded-md px-2.5 py-1 text-[11px] font-semibold transition",
                      channel === "api" ? "bg-accent text-white" : "text-dim hover:text-text",
                    )}
                  >
                    <KeyRound size={11} /> API Key
                  </button>
                  <button
                    type="button"
                    onClick={() => setChannel("web")}
                    className={cn(
                      "inline-flex items-center justify-center gap-1 rounded-md px-2.5 py-1 text-[11px] font-semibold transition",
                      channel === "web" ? "bg-accent text-white" : "text-dim hover:text-text",
                    )}
                  >
                    <Globe size={11} /> Chat Web
                  </button>
                  <button
                    type="button"
                    onClick={() => setChannel("agent")}
                    className={cn(
                      "inline-flex items-center justify-center gap-1 rounded-md px-2.5 py-1 text-[11px] font-semibold transition",
                      channel === "agent" ? "bg-accent text-white" : "text-dim hover:text-text",
                    )}
                  >
                    <Bot size={11} /> Agente
                  </button>
                </div>
              </div>

              {channel === "api" && (
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <p className="text-[11.5px] text-dim">
                    Evalúa al instante con tu API Key configurada (si fallas, registra el error para futuros retos).
                  </p>
                  <button
                    type="button"
                    disabled={busy || !answer.trim()}
                    onClick={() => void handleVerifyViaApi()}
                    className="inline-flex items-center gap-1.5 rounded-lg bg-accent px-4 py-2 text-[12px] font-semibold text-white hover:bg-accent-strong disabled:opacity-50"
                  >
                    {busy ? <Loader2 size={13} className="animate-spin" /> : <CheckCircle2 size={14} />}
                    Verificar · API Key (100/100)
                  </button>
                </div>
              )}

              {channel === "web" && (
                <div className="space-y-2">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <p className="text-[11.5px] text-dim">
                      1) Copia el prompt y pégalo en ChatGPT/Claude/Gemini. 2) Pega aquí su respuesta JSON.
                    </p>
                    <button
                      type="button"
                      onClick={() => void handleCopyVerifyPrompt("web")}
                      className="inline-flex items-center gap-1.5 rounded-lg border border-line bg-card px-3 py-1.5 text-[11.5px] font-medium text-text hover:bg-hover"
                    >
                      <Copy size={12} /> Copiar prompt de verificación
                    </button>
                  </div>
                  <div className="flex gap-2">
                    <input
                      type="text"
                      value={webGradePaste}
                      onChange={(e) => setWebGradePaste(e.target.value)}
                      placeholder="Pega aquí el JSON de evaluación devuelto por el Chat Web..."
                      className="flex-1 rounded-lg border border-line bg-bg px-3 py-1.5 font-mono text-[11.5px] text-text placeholder:font-sans placeholder:text-faint focus:border-accent focus:outline-none"
                    />
                    <button
                      type="button"
                      disabled={!webGradePaste.trim()}
                      onClick={handleImportWebGrade}
                      className="inline-flex items-center gap-1 rounded-lg bg-accent px-3 py-1.5 text-[11.5px] font-semibold text-white hover:bg-accent-strong disabled:opacity-50"
                    >
                      <ClipboardPaste size={12} /> Aplicar
                    </button>
                  </div>
                </div>
              )}

              {channel === "agent" && (
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <p className="text-[11.5px] text-dim">
                    Copia el prompt para que Antigravity o Claude Code revise tu solución y casos borde.
                  </p>
                  <div className="flex items-center gap-2">
                    <button
                      type="button"
                      onClick={() => void handleCopyVerifyPrompt("agent")}
                      className="inline-flex items-center gap-1.5 rounded-lg border border-line bg-card px-3 py-1.5 text-[11.5px] font-medium text-text hover:bg-hover"
                    >
                      <Copy size={12} /> Copiar prompt Agente
                    </button>
                    <button
                      type="button"
                      onClick={() =>
                        applyGradeResult({
                          score: 100,
                          verdict: "correct",
                          rubric: activeDrill.rubric.map(() => true),
                          errors: [],
                          feedback: "Aprobado mediante auditoría de agente local.",
                        })
                      }
                      className="inline-flex items-center gap-1.5 rounded-lg border border-emerald-500/40 bg-emerald-500/15 px-3 py-1.5 text-[11.5px] font-semibold text-emerald-300 hover:bg-emerald-500/25"
                    >
                      <CheckCircle2 size={12} /> Marcar 100/100
                    </button>
                  </div>
                </div>
              )}
            </div>

            {grade && (
              <div
                className={cn(
                  "space-y-2 rounded-xl border p-4 text-[12.5px]",
                  grade.score >= 100
                    ? "border-emerald-500/40 bg-emerald-500/10 text-emerald-100"
                    : "border-amber-500/40 bg-amber-500/10 text-amber-100",
                )}
              >
                <div className="flex items-center justify-between font-semibold">
                  <span>{grade.score >= 100 ? "¡Reto superado! Nivel adaptativo actualizado." : "Error registrado para futuros retos correctivos:"}</span>
                  <span className="font-mono text-[14px]">{grade.score}/100</span>
                </div>
                <p className="leading-relaxed opacity-95">{grade.feedback}</p>
                {grade.errors.length > 0 && (
                  <ul className="space-y-0.5 text-[11.5px] opacity-90">
                    {grade.errors.map((err) => (
                      <li key={err}>• {err}</li>
                    ))}
                  </ul>
                )}
                <div className="flex flex-wrap gap-2 pt-2">
                  <button
                    type="button"
                    onClick={() => setActiveDrill(null)}
                    className="rounded-lg border border-line bg-panel px-3 py-1.5 text-[11.5px] font-medium text-text hover:bg-hover"
                  >
                    Volver al catálogo
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      const next = buildAdaptiveDrillBatch(activeDrill.trackId, state, {
                        count: 1,
                        mediumId: activeDrill.mediumId,
                        activeErrors,
                        batchSeed: batchSeed + 1,
                      })[0];
                      setBatchSeed((b) => b + 1);
                      if (next) openExercise(next);
                    }}
                    className="inline-flex items-center gap-1 rounded-lg bg-accent px-3 py-1.5 text-[11.5px] font-semibold text-white hover:bg-accent-strong"
                  >
                    Siguiente reto adaptado <ArrowRight size={12} />
                  </button>
                </div>
              </div>
            )}
          </div>
        </div>
      </section>
    );
  }

  // =========================================================================
  // SCREEN 1: 3-AXIS NOTION WORKSPACE LOBBY & ERROR-DRIVEN CATALOG
  // =========================================================================
  return (
    <section
      className="flex min-h-[calc(100vh-116px)] w-full flex-col bg-bg lg:flex-row"
      data-testid="skill-gym-view"
    >
      {/* Left Sidebar: 5 Clean Categories */}
      {sidebarOpen && (
        <aside
          data-testid="gym-sidebar"
          className="flex w-full shrink-0 flex-col justify-between gap-5 border-b border-line bg-panel p-4 lg:w-64 lg:border-b-0 lg:border-r"
        >
          <div className="flex flex-col gap-5">
            <div className="flex items-center justify-between gap-2">
              <div className="flex min-w-0 items-center gap-2">
                <span className="inline-flex h-7 w-7 shrink-0 items-center justify-center rounded-lg bg-accent text-white">
                  <Terminal size={14} />
                </span>
                <span className="truncate text-[13.5px] font-bold text-text">Gimnasio Dev</span>
              </div>
              <button
                type="button"
                aria-label="Contraer barra lateral"
                onClick={() => setSidebarOpen(false)}
                className="inline-flex h-7 w-7 items-center justify-center rounded-md text-dim hover:bg-hover hover:text-text"
              >
                <PanelLeftClose size={15} />
              </button>
            </div>

            <nav aria-label="Categorías de práctica" className="flex flex-col gap-1">
              <span className="px-2 pb-1 text-[10.5px] font-semibold uppercase tracking-wider text-faint">
                Categorías
              </span>
              {GYM_TRACKS.map((t) => {
                const Icon = trackIcon(t.id);
                const active = trackId === t.id;
                const errCount = errorCountByTrack[t.id] ?? 0;
                return (
                  <button
                    key={t.id}
                    type="button"
                    data-testid={`gym-track-${t.id}`}
                    aria-current={active ? "page" : undefined}
                    onClick={() => handleSelectTrack(t.id)}
                    className={cn(
                      "flex items-center justify-between gap-2 rounded-lg px-2.5 py-2 text-left text-[12.5px] font-medium transition",
                      active
                        ? "bg-card text-text ring-1 ring-accent/40"
                        : "text-dim hover:bg-card/60 hover:text-text",
                    )}
                  >
                    <span className="flex min-w-0 items-center gap-2">
                      <Icon size={14} className={cn("shrink-0", active ? "text-accent-text" : "text-faint")} />
                      <span className="truncate">{t.shortLabel}</span>
                    </span>
                    {errCount > 0 ? (
                      <span className="rounded bg-rose-500/20 px-1.5 py-0.5 font-mono text-[10px] font-semibold text-rose-300">
                        {errCount} err
                      </span>
                    ) : (
                      <span className="font-mono text-[10px] text-faint">{t.patterns.length}</span>
                    )}
                  </button>
                );
              })}
            </nav>

            <div className="space-y-2 rounded-xl border border-line bg-card p-3.5">
              <div className="flex items-center justify-between">
                <span className="text-[11px] font-medium text-dim">Estado adaptativo</span>
                <span className="rounded bg-accent/20 px-1.5 py-0.5 font-mono text-[11px] font-semibold text-accent-text">
                  D{adaptiveDiff}
                </span>
              </div>
              <p className="text-[12px] leading-snug text-text">
                {activeErrors.length > 0
                  ? `${activeErrors.length} error(es) activos priorizados automáticamente.`
                  : "Combinaciones inéditas · 0 repeticiones"}
              </p>
              <div className="flex items-center justify-between border-t border-line/70 pt-2 font-mono text-[11px] text-dim">
                <span>Vistos: {state.fingerprints.length}</span>
                <span className="text-emerald-300">100/100: {perfectCount}</span>
              </div>
            </div>
          </div>

          {testingMode && (
            <div className="flex items-center gap-2 border-t border-line pt-3 text-[11px] text-amber-300">
              <span className="h-2 w-2 shrink-0 rounded-full bg-amber-400" />
              <span>Modo testing (sin guardado)</span>
            </div>
          )}
        </aside>
      )}

      {/* Main Catalog Area */}
      <div className="flex min-w-0 flex-1 flex-col">
        <header className="flex h-13 flex-none items-center justify-between gap-3 border-b border-line bg-panel/70 px-5">
          <div className="flex min-w-0 items-center gap-2 text-[12.5px]">
            {!sidebarOpen && (
              <button
                type="button"
                aria-label="Expandir barra lateral"
                onClick={() => setSidebarOpen(true)}
                className="inline-flex h-7 w-7 items-center justify-center rounded-md border border-line bg-card text-dim hover:text-text"
              >
                <PanelLeftOpen size={14} />
              </button>
            )}
            <span className="text-dim">Gimnasio</span>
            <ChevronRight size={13} className="text-faint" />
            <span className="truncate font-semibold text-text">{selectedTrack.shortLabel}</span>
            {activeSubcategory && (
              <>
                <ChevronRight size={13} className="text-faint" />
                <span className="truncate text-dim">{activeSubcategory.label}</span>
              </>
            )}
            <ChevronRight size={13} className="text-faint" />
            <span className="truncate font-mono text-[11.5px] text-accent-text">{selectedMedium.shortLabel}</span>
          </div>

          <div className="flex items-center gap-2">
            <button
              type="button"
              data-testid="gym-toggle-custom-gen-btn"
              onClick={() => setShowCustomGen((v) => !v)}
              className={cn(
                "inline-flex items-center gap-1.5 rounded-lg border px-2.5 py-1.5 text-[11.5px] font-medium transition",
                showCustomGen
                  ? "border-accent bg-accent/15 text-accent-text"
                  : "border-line bg-card text-text hover:bg-hover",
              )}
            >
              <Sparkles size={12} /> Generar con IA / Importar
            </button>
            <button
              type="button"
              data-testid="gym-refresh-catalog-btn"
              onClick={() => setBatchSeed((b) => b + 1)}
              className="inline-flex items-center gap-1.5 rounded-lg bg-accent px-3 py-1.5 text-[12px] font-semibold text-white hover:bg-accent-strong"
            >
              <RefreshCw size={12} /> Nuevos retos inéditos
            </button>
          </div>
        </header>

        <main className="mx-auto flex w-full max-w-6xl flex-1 flex-col gap-5 px-6 py-6">
          {/* Category Title + Independent Language/Motor Selector ("Practicar con:") */}
          <div className="flex flex-wrap items-end justify-between gap-4">
            <div className="space-y-1">
              <h1 className="text-[24px] font-bold tracking-tight text-text">{selectedTrack.label}</h1>
              <p className="max-w-2xl text-[13px] leading-relaxed text-dim">{selectedTrack.cognitiveFocus}</p>
            </div>

            {/* Axis 3: Language / Tool / Engine Selector */}
            <div className="flex flex-col gap-1" data-testid="gym-medium-picker">
              <span className="text-[10.5px] font-semibold uppercase tracking-wider text-faint">
                Practicar con (Lenguaje / Motor):
              </span>
              <div className="flex flex-wrap gap-1 rounded-xl border border-line bg-panel p-1">
                {selectedTrack.mediums.map((m) => {
                  const active = selectedMedium.id === m.id;
                  return (
                    <button
                      key={m.id}
                      type="button"
                      data-testid={`gym-medium-${m.id}`}
                      aria-pressed={active}
                      onClick={() => handleSelectMedium(m.id)}
                      className={cn(
                        "rounded-lg px-2.5 py-1 text-[11.5px] font-semibold transition",
                        active ? "bg-accent text-white" : "text-dim hover:bg-card hover:text-text",
                      )}
                    >
                      {m.shortLabel}
                    </button>
                  );
                })}
              </div>
            </div>
          </div>

          {/* Axis 2A: Subcategory Tabs */}
          <nav
            aria-label="Subcategorías"
            data-testid="gym-subcategory-bar"
            className="flex flex-wrap items-center gap-1.5 border-b border-line pb-3"
          >
            <button
              type="button"
              data-testid="gym-subcat-all"
              aria-pressed={!subcategoryId}
              onClick={() => handleSelectSubcategory("")}
              className={cn(
                "rounded-lg border px-3 py-1 text-[12px] font-medium transition",
                !subcategoryId
                  ? "border-accent bg-accent/15 text-accent-text"
                  : "border-line bg-card text-dim hover:text-text",
              )}
            >
              Todas las subcategorías
            </button>
            {selectedTrack.subcategories.map((sub) => {
              const active = subcategoryId === sub.id;
              return (
                <button
                  key={sub.id}
                  type="button"
                  data-testid={`gym-subcat-${sub.id}`}
                  aria-pressed={active}
                  onClick={() => handleSelectSubcategory(sub.id)}
                  className={cn(
                    "rounded-lg border px-3 py-1 text-[12px] font-medium transition",
                    active
                      ? "border-accent bg-accent text-white"
                      : "border-line bg-card text-dim hover:border-line-strong hover:text-text",
                  )}
                >
                  {sub.label}
                </button>
              );
            })}
          </nav>

          {/* Axis 2B: Concrete Skills Chips */}
          <section aria-label="Elegir skill concreta" className="space-y-2">
            <div className="flex items-center justify-between">
              <span className="inline-flex items-center gap-1.5 text-[11px] font-semibold uppercase tracking-wider text-faint">
                <Target size={12} className="text-accent-text" />
                Skills concretas {activeSubcategory ? `(${activeSubcategory.label})` : ""}
              </span>
              {selectedSkill && (
                <button
                  type="button"
                  onClick={() => setSelectedSkill("")}
                  className="text-[11px] text-accent-text hover:underline"
                >
                  Ver todas
                </button>
              )}
            </div>
            <div className="flex flex-wrap gap-1.5" data-testid="gym-skill-picker">
              <button
                type="button"
                data-testid="gym-skill-all"
                aria-pressed={!selectedSkill}
                onClick={() => setSelectedSkill("")}
                className={cn(
                  "rounded-full border px-3 py-1 text-[11.5px] font-medium transition",
                  !selectedSkill
                    ? "border-accent bg-accent text-white"
                    : "border-line bg-card text-dim hover:border-line-strong hover:text-text",
                )}
              >
                Todas ({visibleSkills.length})
              </button>
              {visibleSkills.map((skill) => {
                const active = selectedSkill === skill;
                return (
                  <button
                    key={skill}
                    type="button"
                    data-testid={`gym-skill-${skill}`}
                    aria-pressed={active}
                    onClick={() => setSelectedSkill(active ? "" : skill)}
                    className={cn(
                      "rounded-full border px-3 py-1 text-[11.5px] font-medium transition",
                      active
                        ? "border-accent bg-accent/20 text-accent-text"
                        : "border-line bg-card text-dim hover:border-line-strong hover:text-text",
                    )}
                  >
                    {skill}
                  </button>
                );
              })}
            </div>
          </section>

          {/* Compact Mode & Difficulty Strip */}
          <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-line bg-panel px-4 py-2.5 text-[12px]">
            <div className="flex flex-wrap items-center gap-2">
              <button
                type="button"
                aria-pressed={interleaving}
                onClick={() => setInterleaving((v) => !v)}
                className={cn(
                  "inline-flex items-center gap-1.5 rounded-lg border px-2.5 py-1 text-[11.5px] font-medium transition",
                  interleaving
                    ? "border-cyan-400/60 bg-cyan-500/15 text-cyan-200"
                    : "border-line bg-card text-dim hover:text-text",
                )}
              >
                <Shuffle size={12} /> Interleaving
              </button>
              <select
                aria-label="Dificultad"
                value={diffOverride}
                onChange={(e) =>
                  setDiffOverride(e.target.value === "auto" ? "auto" : (Number(e.target.value) as GymDifficulty))
                }
                className="rounded-lg border border-line bg-card px-2.5 py-1 text-[11.5px] text-text focus:border-accent focus:outline-none"
              >
                <option value="auto">Dificultad: Adaptativa (D{adaptiveDiff})</option>
                <option value="1">D1 · Guiado / Dry Run</option>
                <option value="2">D2 · Design-First / Bug-Hunt</option>
                <option value="3">D3 · Variación / Trade-off</option>
                <option value="4">D4 · Boss Intercalado</option>
              </select>
            </div>
            <span className="text-[11.5px] text-dim">
              Practicando con <strong className="text-text">{selectedMedium.label}</strong> · Elige un reto para abrir su ventana especializada.
            </span>
          </div>

          {/* Collapsible Custom AI Generation / JSON Import Drawer */}
          {showCustomGen && (
            <div className="space-y-3 rounded-xl border border-accent/35 bg-panel p-4">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <p className="text-[12px] font-semibold text-text">
                  Generar ejercicio personalizado ({selectedMedium.shortLabel} · 0 repeticiones + errores activos)
                </p>
                <div className="flex flex-wrap items-center gap-1.5">
                  <button
                    type="button"
                    onClick={() => void handleCopyGeneratePrompt("agent")}
                    className="inline-flex items-center gap-1 rounded-lg border border-line bg-card px-2.5 py-1 text-[11.5px] text-text hover:bg-hover"
                  >
                    <Copy size={11} /> Prompt Agente
                  </button>
                  <button
                    type="button"
                    onClick={() => void handleCopyGeneratePrompt("web")}
                    className="inline-flex items-center gap-1 rounded-lg border border-line bg-card px-2.5 py-1 text-[11.5px] text-text hover:bg-hover"
                  >
                    <Copy size={11} /> Prompt Chat Web
                  </button>
                  <button
                    type="button"
                    disabled={busy}
                    onClick={() => void handleGenerateViaApi()}
                    className="inline-flex items-center gap-1 rounded-lg bg-accent px-3 py-1 text-[11.5px] font-semibold text-white hover:bg-accent-strong disabled:opacity-50"
                  >
                    {busy ? <Loader2 size={11} className="animate-spin" /> : <Sparkles size={11} />}
                    Generar con API Key
                  </button>
                </div>
              </div>
              <div className="flex flex-col gap-2 sm:flex-row">
                <input
                  type="text"
                  value={webPasteJson}
                  onChange={(e) => setWebPasteJson(e.target.value)}
                  placeholder="Pega aquí el JSON del ejercicio generado en tu Chat Web..."
                  className="flex-1 rounded-lg border border-line bg-bg px-3 py-1.5 font-mono text-[11.5px] text-text placeholder:font-sans placeholder:text-faint focus:border-accent focus:outline-none"
                />
                <button
                  type="button"
                  disabled={!webPasteJson.trim()}
                  onClick={handleImportWebDrill}
                  className="rounded-lg border border-line bg-card px-3 py-1.5 text-[11.5px] font-semibold text-text hover:bg-hover disabled:opacity-50"
                >
                  Importar y abrir
                </button>
              </div>
            </div>
          )}

          {/* 6-Card Multi-Exercise Catalog (Error Remediation Slots First!) */}
          <div
            data-testid="gym-catalog-grid"
            className="grid grid-cols-1 gap-4 md:grid-cols-2 xl:grid-cols-3"
          >
            {catalogDrills.map((item) => {
              const methodMeta = GYM_METHODS[item.method];
              return (
                <article
                  key={item.id}
                  data-testid={`gym-drill-card-${item.id}`}
                  data-error-remediation={item.isErrorRemediation ? "true" : "false"}
                  className={cn(
                    "group flex flex-col justify-between gap-4 rounded-xl border bg-panel p-4 transition hover:bg-card/80",
                    item.isErrorRemediation
                      ? "border-rose-400/45 hover:border-rose-400"
                      : "border-line hover:border-accent/60",
                  )}
                >
                  <div className="space-y-3">
                    <div className="flex flex-wrap items-center justify-between gap-1.5">
                      {item.isErrorRemediation && item.sourceError ? (
                        <span className="inline-flex items-center gap-1 rounded-md bg-rose-500/20 px-2 py-0.5 text-[10.5px] font-semibold text-rose-200">
                          <AlertTriangle size={10} /> Cura tu error (×{item.sourceError.repeat_count})
                        </span>
                      ) : (
                        <span className="truncate rounded-md bg-accent/15 px-2 py-0.5 font-mono text-[10.5px] font-semibold text-accent-text">
                          {item.pattern}
                        </span>
                      )}
                      <span className="shrink-0 rounded-md border border-line bg-card px-1.5 py-0.5 font-mono text-[10px] text-dim">
                        {methodMeta.shortLabel} · D{item.difficulty}
                      </span>
                    </div>

                    <div className="space-y-1">
                      <h2 className="text-[14.5px] font-bold leading-snug text-text group-hover:text-accent-text">
                        {item.isErrorRemediation ? item.pattern : item.domain}
                      </h2>
                      <p className="text-[11.5px] text-dim">
                        {item.mediumLabel} · {item.subcategoryLabel}
                      </p>
                    </div>

                    <div className="flex items-start gap-2 rounded-lg border border-line bg-bg/70 px-2.5 py-2">
                      <Zap size={13} className="mt-0.5 shrink-0 text-accent-text" />
                      <p className="font-mono text-[11px] leading-snug text-dim">{item.constraint}</p>
                    </div>
                  </div>

                  <button
                    type="button"
                    data-testid="gym-open-drill-btn"
                    onClick={() => openExercise(item)}
                    className="inline-flex w-full items-center justify-center gap-1.5 rounded-lg border border-line bg-card px-3 py-2 text-[12px] font-semibold text-text transition group-hover:border-accent group-hover:bg-accent group-hover:text-white"
                  >
                    <Play size={12} /> Comenzar ejercicio
                  </button>
                </article>
              );
            })}
          </div>
        </main>
      </div>
    </section>
  );
}
