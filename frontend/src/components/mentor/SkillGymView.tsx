/**
 * Adaptive Non-Repeating Skill Gym ("Gimnasio de Habilidades Adaptativo")
 * Notion-inspired 2-screen workspace:
 * 1) Lobby / Catalog: Collapsible Tracks sidebar, specific Skill/Pattern selector,
 *    difficulty/interleaving filters, and a grid of multiple unique non-repeating drills to choose from.
 * 2) Dedicated Exercise Window: Distraction-free 2-column specialized workspace with
 *    Notion-style property table, Variation Theory constraint callout, interactive rubric checklist,
 *    embedded specialized interactive lab (FigCraft / PGlite PostgreSQL / Live HTML-CSS / HTTP Map / Code),
 *    and unified 3-channel verification (API Key | Chat Web | Agente).
 */

import {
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
  Palette,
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
import { useMemo, useState } from "react";
import { api } from "../../lib/bridge";
import { copyText } from "../../lib/clipboard";
import {
  buildAdaptiveDrillBatch,
  buildGymGeneratePrompt,
  buildGymVerifyPrompt,
  computeAdaptiveDifficulty,
  getGymTrack,
  GYM_TRACKS,
  loadGymState,
  parseGymDrillJson,
  parseGymGradeJson,
  pickNextAdaptiveSeed,
  saveGymState,
  type GymChannel,
  type GymDifficulty,
  type GymDrill,
  type GymGradeResult,
  type GymLabKind,
  type GymState,
  type GymTrackId,
} from "../../lib/skillGym";
import { useApp } from "../../store/app";
import { useMentorTesting } from "../../store/mentorTesting";
import { SpecializedLabHost } from "../labs/SpecializedLabHost";
import { cn } from "../ui";

function trackIcon(id: GymTrackId) {
  switch (id) {
    case "python-logic":
      return Code2;
    case "frontend-ui":
      return Layout;
    case "ux-ui-figma":
      return Palette;
    case "databases-sql":
      return Database;
    case "backend-http":
      return Server;
    case "tooling-ops":
      return Wrench;
  }
}

function labLabel(lab: GymLabKind): string {
  switch (lab) {
    case "figcraft":
      return "FigCraft Lab";
    case "sql":
      return "PostgreSQL (PGlite)";
    case "live_ui":
      return "Live HTML/CSS";
    case "http_arch":
      return "HTTP Map Lab";
    default:
      return "Code Lab";
  }
}

export function SkillGymView({ space = "Programación" }: { space?: string }) {
  const toast = useApp((s) => s.toast);
  const testingMode = useMentorTesting((s) => s.enabled);

  const [state, setState] = useState<GymState>(() => loadGymState());
  const [sidebarOpen, setSidebarOpen] = useState(true);
  const [trackId, setTrackId] = useState<GymTrackId>("python-logic");
  const [selectedSkill, setSelectedSkill] = useState<string>("");
  const [interleaving, setInterleaving] = useState(false);
  const [diffOverride, setDiffOverride] = useState<GymDifficulty | "auto">("auto");
  const [channel, setChannel] = useState<GymChannel>("api");
  const [batchSeed, setBatchSeed] = useState(0);
  const [showCustomGen, setShowCustomGen] = useState(false);
  const [busy, setBusy] = useState(false);

  // Screen 2: Dedicated Exercise Window state (null = Lobby Catalog, non-null = Specialized Exercise Window)
  const [activeDrill, setActiveDrill] = useState<GymDrill | null>(null);
  const [answer, setAnswer] = useState<string>("");
  const [checkedRubric, setCheckedRubric] = useState<Record<number, boolean>>({});
  const [showHints, setShowHints] = useState(false);
  const [webPasteJson, setWebPasteJson] = useState("");
  const [webGradePaste, setWebGradePaste] = useState("");
  const [grade, setGrade] = useState<GymGradeResult | null>(null);

  const selectedTrack = useMemo(() => getGymTrack(trackId), [trackId]);
  const adaptiveDiff = useMemo(
    () => (diffOverride === "auto" ? computeAdaptiveDifficulty(trackId, state) : diffOverride),
    [diffOverride, trackId, state],
  );

  // Catalog of 6 unique, non-repeating drills filtered by track + specific skill + difficulty
  const catalogDrills = useMemo(
    () =>
      buildAdaptiveDrillBatch(trackId, state, {
        count: 6,
        interleaving,
        ...(diffOverride !== "auto" ? { difficultyOverride: diffOverride } : {}),
        ...(selectedSkill ? { patternOverride: selectedSkill } : {}),
        batchSeed,
      }),
    [trackId, state, interleaving, diffOverride, selectedSkill, batchSeed],
  );

  const activeTrack = useMemo(
    () => (activeDrill ? getGymTrack(activeDrill.trackId) : selectedTrack),
    [activeDrill, selectedTrack],
  );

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

  const nextSeedFor = (tId: GymTrackId = trackId) =>
    pickNextAdaptiveSeed(tId, state, {
      interleaving,
      ...(diffOverride !== "auto" ? { difficultyOverride: diffOverride } : {}),
      ...(selectedSkill ? { patternOverride: selectedSkill } : {}),
    });

  const handleCopyGeneratePrompt = async (ch: "agent" | "web") => {
    const seed = nextSeedFor();
    const prompt = buildGymGeneratePrompt(seed, state.fingerprints, ch);
    const ok = await copyText(prompt);
    toast(
      ok ? "info" : "error",
      ok
        ? `Prompt de generación (${ch === "agent" ? "Agente" : "Chat Web"}) copiado con 0 repeticiones.`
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
    if (res.score < 100) nextWeak[activeDrill.trackId] = res.weakPattern || activeDrill.pattern;
    else delete nextWeak[activeDrill.trackId];

    const nextState: GymState = {
      ...state,
      difficultyByTrack: { ...state.difficultyByTrack, [activeDrill.trackId]: nextDiff },
      weakPatternByTrack: nextWeak,
      completed: [
        ...state.completed,
        {
          drillId: activeDrill.id,
          fingerprintKey: activeDrill.fingerprintKey,
          trackId: activeDrill.trackId,
          title: activeDrill.title,
          pattern: activeDrill.pattern,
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
    return (
      <section
        className="flex min-h-[calc(100vh-116px)] w-full flex-col bg-bg"
        data-testid="skill-gym-exercise-window"
      >
        {/* Top Breadcrumb & Navigation Bar */}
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
            <span className="truncate text-[12.5px] font-semibold text-text">{activeDrill.pattern}</span>
          </div>

          <div className="flex items-center gap-2">
            <span className="rounded-md border border-line bg-card px-2 py-0.5 font-mono text-[11px] text-accent-text">
              D{activeDrill.difficulty} · {labLabel(activeDrill.lab)}
            </span>
            {testingMode && (
              <span className="rounded-md border border-amber-500/40 bg-amber-500/15 px-2 py-0.5 text-[11px] font-semibold text-amber-300">
                Testing
              </span>
            )}
            <button
              type="button"
              onClick={() => {
                const nextBatch = buildAdaptiveDrillBatch(activeDrill.trackId, state, {
                  count: 1,
                  patternOverride: activeDrill.pattern,
                  difficultyOverride: activeDrill.difficulty,
                  batchSeed: batchSeed + 1,
                });
                setBatchSeed((b) => b + 1);
                if (nextBatch[0]) openExercise(nextBatch[0]);
              }}
              className="inline-flex items-center gap-1.5 rounded-lg border border-line bg-card px-2.5 py-1 text-[11.5px] font-medium text-text hover:bg-hover"
            >
              <RefreshCw size={12} /> Otra variante inédita
            </button>
          </div>
        </header>

        {/* Specialized 2-Column Exercise Workspace */}
        <div className="mx-auto grid w-full max-w-[1440px] flex-1 grid-cols-1 gap-6 p-5 xl:grid-cols-[minmax(360px,0.9fr)_minmax(480px,1.25fr)]">
          {/* Left Column: Notion-Style Clean Structured Spec */}
          <article className="flex flex-col gap-5 rounded-xl border border-line bg-panel p-6">
            <div className="space-y-2 border-b border-line pb-4">
              <div className="flex flex-wrap items-center gap-2">
                <span className="rounded-md bg-accent/15 px-2 py-0.5 font-mono text-[11px] font-semibold text-accent-text">
                  {activeDrill.pattern}
                </span>
                <span className="rounded-md border border-line bg-card px-2 py-0.5 text-[11px] text-dim">
                  {activeDrill.domain}
                </span>
                {activeDrill.interleaved && (
                  <span className="rounded-md border border-cyan-400/40 bg-cyan-500/10 px-2 py-0.5 text-[10.5px] font-semibold text-cyan-300">
                    Interleaving
                  </span>
                )}
              </div>
              <h1 className="text-[22px] font-bold leading-snug text-text">{activeDrill.title}</h1>
            </div>

            {/* Notion-style Database Property Table */}
            <dl className="grid grid-cols-1 gap-y-2.5 border-b border-line pb-4 text-[12.5px] sm:grid-cols-[120px_1fr]">
              <dt className="font-medium text-faint">Track</dt>
              <dd className="text-text">{activeTrack.label}</dd>

              <dt className="font-medium text-faint">Enfoque</dt>
              <dd className="text-dim">{activeTrack.cognitiveFocus}</dd>

              <dt className="font-medium text-faint">Dominio</dt>
              <dd>
                <span className="rounded bg-card px-2 py-0.5 font-mono text-[11.5px] text-text">
                  {activeDrill.domain}
                </span>
              </dd>

              <dt className="font-medium text-faint">Dificultad</dt>
              <dd>
                <span className="rounded bg-accent/20 px-2 py-0.5 font-mono text-[11.5px] font-semibold text-accent-text">
                  D{activeDrill.difficulty}
                </span>
              </dd>
            </dl>

            {/* Clear Problem Statement */}
            <div className="space-y-3">
              <p className="text-[14px] leading-relaxed text-text">
                Diseña e implementa <strong className="text-accent-text">{activeDrill.pattern}</strong> para un escenario real de{" "}
                <strong>{activeDrill.domain}</strong>.
              </p>

              {/* Variation Theory Callout Block */}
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

            {/* Progressive Hints (Fading Scaffolding) */}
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

          {/* Right Column: Specialized Interactive Lab + Solution Editor + 3-Channel Verification */}
          <div className="flex flex-col gap-4">
            {/* Embedded Specialized Interactive Lab when applicable (FigCraft / PGlite SQL / Live UI / HTTP Map) */}
            {activeDrill.lab !== "code" && (
              <div className="rounded-xl border border-line bg-panel p-4">
                <SpecializedLabHost
                  lab={activeDrill.lab}
                  initialCode={activeDrill.starterCode}
                  onUseAnswer={(labOut) => {
                    setAnswer(labOut);
                    toast("info", "Salida del laboratorio cargada en tu entrega.");
                  }}
                />
              </div>
            )}

            {/* Notion-Style Code / Solution Block */}
            <div className="overflow-hidden rounded-xl border border-line bg-panel">
              <div className="flex items-center justify-between border-b border-line bg-card px-4 py-2">
                <div className="flex items-center gap-2">
                  <span className="font-mono text-[11.5px] font-semibold text-accent-text">
                    {activeDrill.language}
                  </span>
                  <span className="text-[11.5px] text-dim">· Tu solución / entrega</span>
                </div>
                <span className="text-[11px] text-faint">Planifica antes de codificar</span>
              </div>
              <textarea
                data-testid="gym-answer-textarea"
                value={answer}
                onChange={(e) => setAnswer(e.target.value)}
                rows={activeDrill.lab === "code" ? 13 : 6}
                placeholder="Escribe tu plan, código, consulta SQL o explicación técnica aquí..."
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
                    Evalúa tu solución al instante con la API Key configurada en Nottece.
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

            {/* Grade Result Card */}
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
                  <span>{grade.score >= 100 ? "¡Reto superado! Nivel adaptativo actualizado." : "Revisión lista — revisa los ajustes:"}</span>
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
  // SCREEN 1: NOTION-STYLE GYM LOBBY & MULTI-EXERCISE CATALOG
  // =========================================================================
  return (
    <section
      className="flex min-h-[calc(100vh-116px)] w-full flex-col bg-bg lg:flex-row"
      data-testid="skill-gym-view"
    >
      {/* Notion Workspace Left Sidebar */}
      {sidebarOpen && (
        <aside
          data-testid="gym-sidebar"
          className="flex w-full shrink-0 flex-col justify-between gap-5 border-b border-line bg-panel p-4 lg:w-64 lg:border-b-0 lg:border-r"
        >
          <div className="flex flex-col gap-5">
            {/* Workspace Header */}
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

            {/* Tracks Navigation */}
            <nav aria-label="Tracks de práctica" className="flex flex-col gap-1">
              <span className="px-2 pb-1 text-[10.5px] font-semibold uppercase tracking-wider text-faint">
                Tracks de práctica
              </span>
              {GYM_TRACKS.map((t) => {
                const Icon = trackIcon(t.id);
                const active = trackId === t.id;
                return (
                  <button
                    key={t.id}
                    type="button"
                    data-testid={`gym-track-${t.id}`}
                    aria-current={active ? "page" : undefined}
                    onClick={() => {
                      setTrackId(t.id);
                      setSelectedSkill("");
                    }}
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
                    <span className="font-mono text-[10px] text-faint">{t.patterns.length}</span>
                  </button>
                );
              })}
            </nav>

            {/* Adaptive Status Card */}
            <div className="space-y-2 rounded-xl border border-line bg-card p-3.5">
              <div className="flex items-center justify-between">
                <span className="text-[11px] font-medium text-dim">Estado adaptativo</span>
                <span className="rounded bg-accent/20 px-1.5 py-0.5 font-mono text-[11px] font-semibold text-accent-text">
                  D{adaptiveDiff}
                </span>
              </div>
              <p className="text-[12px] leading-snug text-text">
                Combinaciones inéditas · 0 repeticiones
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

      {/* Main Catalog Document Area */}
      <div className="flex min-w-0 flex-1 flex-col">
        {/* Top Breadcrumb & Primary Action Header */}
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
            {selectedSkill && (
              <>
                <ChevronRight size={13} className="text-faint" />
                <span className="truncate text-accent-text">{selectedSkill}</span>
              </>
            )}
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

        {/* Scrollable Catalog Canvas */}
        <main className="mx-auto flex w-full max-w-6xl flex-1 flex-col gap-6 px-6 py-6">
          {/* Title & Pedagogical Focus */}
          <div className="space-y-1.5">
            <div className="flex flex-wrap items-center gap-2.5">
              <h1 className="text-[24px] font-bold tracking-tight text-text">
                {selectedTrack.label}
              </h1>
              <span className="rounded-md border border-line bg-card px-2 py-0.5 font-mono text-[11px] text-accent-text">
                {labLabel(selectedTrack.lab)}
              </span>
            </div>
            <p className="max-w-3xl text-[13.5px] leading-relaxed text-dim">
              {selectedTrack.cognitiveFocus}
            </p>
          </div>

          {/* Specific Skill / Pattern Picker (User Request #2!) */}
          <section aria-label="Elegir skill concreta" className="space-y-2">
            <div className="flex items-center justify-between">
              <span className="inline-flex items-center gap-1.5 text-[11px] font-semibold uppercase tracking-wider text-faint">
                <Target size={12} className="text-accent-text" />
                Elige la skill concreta que quieres entrenar
              </span>
              {selectedSkill && (
                <button
                  type="button"
                  onClick={() => setSelectedSkill("")}
                  className="text-[11px] text-accent-text hover:underline"
                >
                  Mostrar todas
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
                Todas ({selectedTrack.patterns.length})
              </button>
              {selectedTrack.patterns.map((pattern) => {
                const active = selectedSkill === pattern;
                return (
                  <button
                    key={pattern}
                    type="button"
                    data-testid={`gym-skill-${pattern}`}
                    aria-pressed={active}
                    onClick={() => setSelectedSkill(active ? "" : pattern)}
                    className={cn(
                      "rounded-full border px-3 py-1 text-[11.5px] font-medium transition",
                      active
                        ? "border-accent bg-accent/20 text-accent-text"
                        : "border-line bg-card text-dim hover:border-line-strong hover:text-text",
                    )}
                  >
                    {pattern}
                  </button>
                );
              })}
            </div>
          </section>

          {/* Compact Filter & Mode Strip */}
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
                <option value="1">D1 · Fundamentos guiados</option>
                <option value="2">D2 · Implementación independiente</option>
                <option value="3">D3 · Variación & Edge Cases</option>
                <option value="4">D4 · Boss Arquitectura abierta</option>
              </select>
            </div>
            <span className="text-[11.5px] text-dim">
              Elige cualquiera de los <strong className="text-text">{catalogDrills.length} retos inéditos</strong> para abrir su ventana especializada.
            </span>
          </div>

          {/* Collapsible Custom AI Generation / JSON Import Drawer */}
          {showCustomGen && (
            <div className="space-y-3 rounded-xl border border-accent/35 bg-panel p-4">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <p className="text-[12px] font-semibold text-text">
                  Generar un ejercicio personalizado con IA (3 Canales · 0 repeticiones)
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

          {/* Multi-Exercise Selectable Catalog Grid (User Request #1!) */}
          <div
            data-testid="gym-catalog-grid"
            className="grid grid-cols-1 gap-4 md:grid-cols-2 xl:grid-cols-3"
          >
            {catalogDrills.map((item) => {
              const itemTrack = getGymTrack(item.trackId);
              return (
                <article
                  key={item.id}
                  data-testid={`gym-drill-card-${item.id}`}
                  className="group flex flex-col justify-between gap-4 rounded-xl border border-line bg-panel p-4 transition hover:border-accent/60 hover:bg-card/80"
                >
                  <div className="space-y-3">
                    <div className="flex items-center justify-between gap-2">
                      <span className="truncate rounded-md bg-accent/15 px-2 py-0.5 font-mono text-[10.5px] font-semibold text-accent-text">
                        {item.pattern}
                      </span>
                      <span className="shrink-0 rounded-md border border-line bg-card px-1.5 py-0.5 font-mono text-[10.5px] text-dim">
                        D{item.difficulty}
                      </span>
                    </div>

                    <div className="space-y-1">
                      <h2 className="text-[14.5px] font-bold leading-snug text-text group-hover:text-accent-text">
                        {item.domain}
                      </h2>
                      <p className="text-[11.5px] text-dim">
                        {itemTrack.shortLabel} · {labLabel(item.lab)}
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
