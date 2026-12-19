/**
 * Skill Gym v3.1 — Vertical Slice (Databases / SQL R0–R2) + 3-Axis Cascading Selectors:
 * - Strict Cascading Dropdowns: Category -> Subcategory -> Skill (locked visible with 🔒) -> Engine (Skill × Engine matrix).
 * - Deterministic Verification First (PGlite >= 2 datasets: visible + hidden) -> Deterministic XP (anti-farming) -> Append-only JSONL log.
 * - AI feedback is strictly optional/qualitative and NEVER grants XP or creates blocking errors.
 * - Built-in Adaptive Placement Exam (~12 questions, starts at R2) + Phase Exam (0 hints, >=80%, cross-skill, no-timer reinforcement on fail).
 * - Unified Daily Streak with Atomic Learning breakdown + Progress Bars (Skill, Subcategory, Category, Rank).
 */

import {
  AlertTriangle,
  ArrowLeft,
  Award,
  Check,
  CheckCircle2,
  ChevronDown,
  ChevronRight,
  Clock,
  Code2,
  Copy,
  Database,
  Flame,
  GraduationCap,
  Layout,
  Lightbulb,
  Loader2,
  Lock,
  PanelLeftClose,
  PanelLeftOpen,
  Play,
  RefreshCw,
  Server,
  ShieldCheck,
  Sparkles,
  Terminal,
  Wrench,
  XCircle,
} from "lucide-react";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { api } from "../../lib/bridge";
import {
  computeCategoryProgress,
  computeDeterministicXp,
  computePlacementAssignments,
  computeSkillDecay,
  computeUnifiedStreak,
  defaultSkillMastery,
  getCompatibleEnginesForFilter,
  getRankSpec,
  GYM_CATEGORIES,
  GYM_ENGINES,
  GYM_SKILLS,
  GYM_SUBCATEGORIES,
  isSkillUnlocked,
  projectGymEvents,
  RANK_ORDER,
  type ApprovedGymExercise,
  type GymCategoryId,
  type GymEngineId,
  type GymEvent,
  type GymRankId,
} from "../../lib/skillGymV3";
import {
  getPhaseExamExercisesForSql,
  getPlacementExercisesForSql,
  SQL_VERTICAL_SLICE_BANK,
} from "../../lib/sqlGymBank";
import { ALL_AREAS_STARTER_BANK } from "../../lib/allAreasGymBank";
import {
  buildV3NonSqlGeneratePrompt,
  parseCustomNonSqlExerciseJson,
  runPatternContentGate,
  runPatternExerciseDeterministic,
} from "../../lib/allAreasGymRunner";
import { LOGIC_R0_BANK } from "../../lib/logicGymBank";
import { runLogicContentGate, runLogicExerciseDeterministic } from "../../lib/logicGymRunner";
import {
  buildV3SqlGeneratePrompt,
  parseCustomSqlExerciseJson,
  runSqlContentGate,
  runSqlExerciseDeterministic,
  type DeterministicRunResult,
} from "../../lib/sqlGymRunner";
import { todayIso as localTodayIso } from "../../lib/tasks";
import { useApp } from "../../store/app";
import { useMentorTesting } from "../../store/mentorTesting";
import { cn } from "../ui";

function catIcon(id: GymCategoryId) {
  switch (id) {
    case "databases":
      return Database;
    case "logic":
      return Code2;
    case "frontend":
      return Layout;
    case "backend":
      return Server;
    case "tooling":
      return Wrench;
  }
}

function scaffoldingLabel(k: ApprovedGymExercise["scaffoldingKind"]): string {
  switch (k) {
    case "parsons":
      return "Parsons";
    case "fill_blanks":
      return "Huecos";
    case "bug_hunt":
      return "Bug-Hunt";
    case "open_rubric":
      return "Rúbrica abierta";
    default:
      return "Desde cero";
  }
}

function rankToLvl(rank: GymRankId): string {
  return `LVL ${RANK_ORDER[rank]}`;
}

interface GymDropdownOption {
  value: string;
  label: string;
  disabled?: boolean;
  levelBadge?: string;
  highlightLevel?: boolean;
  metaText?: string;
}

function GymCascadeDropdown({
  testId,
  value,
  options,
  onChange,
}: {
  testId: string;
  value: string;
  options: GymDropdownOption[];
  onChange: (val: string) => void;
}) {
  const [open, setOpen] = useState(false);
  const rootRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!open) return;
    const onDown = (e: MouseEvent) => {
      if (rootRef.current && !rootRef.current.contains(e.target as Node)) setOpen(false);
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") setOpen(false);
    };
    window.addEventListener("mousedown", onDown);
    window.addEventListener("keydown", onKey);
    return () => {
      window.removeEventListener("mousedown", onDown);
      window.removeEventListener("keydown", onKey);
    };
  }, [open]);

  const selected = options.find((o) => o.value === value) ?? options[0];

  return (
    <div ref={rootRef} className="relative">
      <button
        type="button"
        data-testid={testId}
        aria-expanded={open}
        onClick={() => setOpen((o) => !o)}
        className={cn(
          "flex w-full items-center justify-between gap-2 rounded-xl border px-3 py-2 text-left text-[12.5px] font-medium normal-case transition-all",
          open
            ? "border-accent bg-panel text-text ring-2 ring-accent/25"
            : "border-line bg-card text-text hover:border-line-strong hover:bg-panel",
        )}
      >
        <span className="min-w-0 flex-1 truncate">{selected?.label ?? "Seleccionar"}</span>
        <ChevronDown size={14} className={cn("shrink-0 text-dim transition-transform", open && "rotate-180 text-accent-text")} />
      </button>

      {open && (
        <div
          role="listbox"
          data-testid={`${testId}-menu`}
          className="absolute left-0 right-0 z-40 mt-1.5 max-h-72 overflow-y-auto rounded-xl border border-line-strong bg-[#151821] p-1.5 shadow-2xl"
        >
          {options.map((opt) => {
            const isSelected = opt.value === value;
            return (
              <button
                key={opt.value || "__all__"}
                type="button"
                role="option"
                aria-selected={isSelected}
                disabled={opt.disabled}
                data-value={opt.value}
                onClick={() => {
                  if (opt.disabled) return;
                  onChange(opt.value);
                  setOpen(false);
                }}
                className={cn(
                  "flex w-full items-center justify-between gap-2 rounded-lg px-2.5 py-2 text-left text-[12px] normal-case transition-colors",
                  opt.disabled
                    ? "cursor-not-allowed text-zinc-500/75 opacity-70"
                    : isSelected
                      ? "bg-accent/20 font-semibold text-white"
                      : "text-zinc-200 hover:bg-white/5 hover:text-white",
                )}
              >
                <span className="flex min-w-0 flex-1 items-center gap-2">
                  <span className="w-3.5 shrink-0">
                    {isSelected && !opt.disabled ? <Check size={13} className="text-accent-text" /> : null}
                  </span>
                  <span className="truncate">{opt.label}</span>
                </span>
                <span className="flex shrink-0 items-center gap-1.5">
                  {opt.metaText && (
                    <span className="font-mono text-[10px] text-amber-300">{opt.metaText}</span>
                  )}
                  {opt.levelBadge && (
                    <span
                      className={cn(
                        "rounded-md px-1.5 py-0.5 font-mono text-[10px] font-bold tracking-wide",
                        opt.highlightLevel
                          ? "border border-amber-400/50 bg-amber-400/20 text-amber-200 shadow-xs"
                          : "border border-white/10 bg-white/5 text-zinc-400",
                      )}
                    >
                      {opt.levelBadge}
                    </span>
                  )}
                </span>
              </button>
            );
          })}
        </div>
      )}
    </div>
  );
}

type GymScreenMode = "lobby" | "exercise" | "placement" | "phase_exam";

export function SkillGymView({ space: _space = "Programación" }: { space?: string }) {
  const toast = useApp((s) => s.toast);
  const testingMode = useMentorTesting((s) => s.enabled);
  const todayIso = useMemo(() => localTodayIso(), []);

  // Append-only JSONL event state & persistent custom bank
  const [events, setEvents] = useState<GymEvent[]>([]);
  const [customExercises, setCustomExercises] = useState<ApprovedGymExercise[]>([]);
  const [sidebarOpen, setSidebarOpen] = useState(true);
  const [screen, setScreen] = useState<GymScreenMode>("lobby");

  // 3-Channel AI Generator + PGlite Content Gate drawer state
  const [genOpen, setGenOpen] = useState(false);
  const [genJson, setGenJson] = useState("");
  const [genBusy, setGenBusy] = useState(false);
  const [genStatus, setGenStatus] = useState<{ ok: boolean; text: string } | null>(null);
  const [isReviewDrill, setIsReviewDrill] = useState(false);

  // Strict 3-level cascade state (Rank is NEVER manually chosen — strictly driven by continuous progression!)
  const [categoryId, setCategoryId] = useState<GymCategoryId>("databases");
  const [subcategoryId, setSubcategoryId] = useState<string>("");
  const [skillId, setSkillId] = useState<string>("");
  const [engineId, setEngineId] = useState<GymEngineId>("pglite");

  // Active exercise state
  const [activeExercise, setActiveExercise] = useState<ApprovedGymExercise | null>(null);
  const [code, setCode] = useState("");
  const [hintsRevealed, setHintsRevealed] = useState(0);
  const [running, setRunning] = useState(false);
  const [runResult, setRunResult] = useState<DeterministicRunResult | null>(null);
  const [aiFeedback, setAiFeedback] = useState("");
  const [aiBusy, setAiBusy] = useState(false);
  const startedAtRef = useRef<number>(Date.now());

  // Placement & Phase Exam session state
  const [examQueue, setExamQueue] = useState<ApprovedGymExercise[]>([]);
  const [examIdx, setExamIdx] = useState(0);
  const [examAnswers, setExamAnswers] = useState<Array<{ exerciseId: string; skillId: string; rank: GymRankId; passed: boolean }>>([]);
  const [examTargetRank, setExamTargetRank] = useState<GymRankId>("R0");
  const [examSummary, setExamSummary] = useState<{ passed: boolean; scorePct: number; message: string } | null>(null);

  // Hydrate JSONL events & custom bank from `.notevault/estudio/` on mount
  useEffect(() => {
    let alive = true;
    void api
      .skillGymEventsRead?.()
      ?.then((res) => {
        if (alive && Array.isArray(res?.events)) setEvents(res.events);
      })
      .catch(() => {});
    void api
      .skillGymCustomBankRead?.()
      ?.then((res) => {
        if (alive && Array.isArray(res?.exercises)) setCustomExercises(res.exercises);
      })
      .catch(() => {});
    return () => {
      alive = false;
    };
  }, []);

  const appendEvent = useCallback(
    (type: GymEvent["type"], payload: Record<string, unknown>) => {
      const ev: GymEvent = {
        id: `ev_${Date.now().toString(36)}_${Math.random().toString(16).slice(2, 6)}`,
        type,
        at: new Date().toISOString(),
        payload,
      };
      setEvents((prev) => [...prev, ev]);
      void api.skillGymEventAppend?.(ev)?.catch(() => {});
      return ev;
    },
    [],
  );

  const projected = useMemo(() => projectGymEvents(events), [events]);
  const categoryProg = useMemo(
    () => computeCategoryProgress(categoryId, projected, todayIso),
    [categoryId, projected, todayIso],
  );
  const streak = useMemo(
    () =>
      computeUnifiedStreak({
        gymActiveDates: projected.activeDates,
        gymDailyXpByDate: projected.dailyXpByDate,
        todayIso,
      }),
    [projected.activeDates, projected.dailyXpByDate, todayIso],
  );

  // Cascading options
  const activeCategory = useMemo(
    () => GYM_CATEGORIES.find((c) => c.id === categoryId) ?? GYM_CATEGORIES[0]!,
    [categoryId],
  );
  const subcatOptions = useMemo(
    () => GYM_SUBCATEGORIES.filter((s) => s.categoryId === categoryId),
    [categoryId],
  );
  const skillOptions = useMemo(
    () =>
      GYM_SKILLS.filter(
        (s) => s.categoryId === categoryId && (!subcategoryId || s.subcategoryId === subcategoryId),
      ),
    [categoryId, subcategoryId],
  );
  const compatibleEngines = useMemo(
    () => getCompatibleEnginesForFilter(categoryId, subcategoryId, skillId),
    [categoryId, subcategoryId, skillId],
  );

  const handleCategoryChange = (nextCat: GymCategoryId) => {
    setCategoryId(nextCat);
    setSubcategoryId("");
    setSkillId("");
    const engines = getCompatibleEnginesForFilter(nextCat, "", "");
    if (engines[0]) setEngineId(engines[0]);
  };

  const handleSubcategoryChange = (nextSub: string) => {
    setSubcategoryId(nextSub);
    setSkillId("");
    const engines = getCompatibleEnginesForFilter(categoryId, nextSub, "");
    if (engines.length > 0 && !engines.includes(engineId)) {
      setEngineId(engines[0]!);
    }
  };

  const handleSkillChange = (nextSkill: string) => {
    setSkillId(nextSkill);
    const engines = getCompatibleEnginesForFilter(categoryId, subcategoryId, nextSkill);
    if (engines.length > 0 && !engines.includes(engineId)) {
      setEngineId(engines[0]!);
    }
  };

  const allBankExercises = useMemo(
    () => [...SQL_VERTICAL_SLICE_BANK, ...LOGIC_R0_BANK, ...ALL_AREAS_STARTER_BANK, ...customExercises],
    [customExercises],
  );

  // Strictly filtered approved bank exercises following MANDATORY continuous progression:
  // Only shows exercises at the user's current unlocked Rank & Sublevel (never allows skipping ahead!)
  const filteredExercises = useMemo(() => {
    return allBankExercises.filter((ex) => {
      if (ex.categoryId !== categoryId) return false;
      if (subcategoryId && ex.subcategoryId !== subcategoryId) return false;
      if (skillId && !ex.skillIds.includes(skillId)) return false;
      if (categoryId === "databases" && ex.engine !== engineId) return false;
      if (categoryId === "logic" && engineId !== "javascript" && engineId !== "typescript") return false;
      const primarySkill = ex.skillIds[0]!;
      const m = projected.masteryBySkill[primarySkill] ?? defaultSkillMastery(primarySkill);
      const maxAllowedOrder = Math.max(RANK_ORDER[categoryProg.currentRank], RANK_ORDER[m.rank]);
      if (RANK_ORDER[ex.rank] > maxAllowedOrder) return false;
      if (ex.rank === m.rank && ex.sublevel > m.sublevel) return false;
      return true;
    });
  }, [allBankExercises, categoryId, subcategoryId, skillId, engineId, projected.masteryBySkill, categoryProg.currentRank]);

  // Spaced-repetition review queue (3 / 7 / 21 days) for active category
  const dueReviewSkills = useMemo(() => {
    return GYM_SKILLS.filter((s) => s.categoryId === categoryId)
      .map((s) => {
        const m = projected.masteryBySkill[s.id];
        if (!m) return null;
        const decay = computeSkillDecay(m, todayIso);
        if (!decay.review || (decay.review.status !== "due_soon" && decay.review.status !== "overdue")) return null;
        return { skill: s, mastery: m, decay };
      })
      .filter((x): x is NonNullable<typeof x> => x !== null);
  }, [categoryId, projected.masteryBySkill, todayIso]);

  const openExercise = (ex: ApprovedGymExercise, reviewMode = false) => {
    const primarySkill = ex.skillIds[0]!;
    const lockInfo = isSkillUnlocked(primarySkill, projected.masteryBySkill, todayIso);
    if (!lockInfo.unlocked && !reviewMode) {
      toast("error", `Skill bloqueada. Requiere: ${[...lockInfo.missingPrerequisites, ...lockInfo.decayedPrerequisites].join(", ")}`);
      return;
    }
    setActiveExercise(ex);
    setIsReviewDrill(reviewMode);
    setCode(ex.starterCode);
    setHintsRevealed(0);
    setRunResult(null);
    setAiFeedback("");
    startedAtRef.current = Date.now();
    setScreen("exercise");
  };

  const startReviewDrill = (targetSkillId: string) => {
    const candidate = allBankExercises.find((e) => e.skillIds.includes(targetSkillId));
    if (!candidate) {
      toast("error", "No hay un reto determinista disponible para repasar esta skill.");
      return;
    }
    openExercise(candidate, true);
  };

  const targetGenSkill = useMemo(() => {
    if (skillId) return GYM_SKILLS.find((s) => s.id === skillId) ?? skillOptions[0];
    return skillOptions[0];
  }, [skillId, skillOptions]);

  const buildPromptForActiveCategory = (channel: "agent" | "web" | "api") => {
    if (!targetGenSkill) return "";
    const m = projected.masteryBySkill[targetGenSkill.id] ?? defaultSkillMastery(targetGenSkill.id);
    const existingTitles = allBankExercises
      .filter((e) => e.skillIds.includes(targetGenSkill.id))
      .map((e) => e.title);
    if (categoryId === "databases") {
      return buildV3SqlGeneratePrompt({
        skillId: targetGenSkill.id,
        skillName: targetGenSkill.label,
        subcategoryId: targetGenSkill.subcategoryId,
        rank: m.rank,
        sublevel: m.sublevel,
        existingTitles,
        channel,
      });
    }
    return buildV3NonSqlGeneratePrompt({
      categoryId,
      skillId: targetGenSkill.id,
      skillName: targetGenSkill.label,
      subcategoryId: targetGenSkill.subcategoryId,
      engine: engineId,
      rank: m.rank,
      sublevel: m.sublevel,
      existingTitles,
      channel,
    });
  };

  const handleCopyGenPrompt = async (channel: "agent" | "web") => {
    if (!targetGenSkill) return;
    const promptText = buildPromptForActiveCategory(channel);
    try {
      await navigator.clipboard.writeText(promptText);
      toast("info", `Prompt (${channel === "agent" ? "Agente" : "Chat Web"}) copiado para ${targetGenSkill.label}. Pega el JSON abajo para validarlo.`);
    } catch {
      setGenStatus({ ok: false, text: "No se pudo copiar al portapapeles." });
    }
  };

  const validateAndAcceptCustomJson = async (rawJson: string) => {
    if (!targetGenSkill) return;
    setGenBusy(true);
    setGenStatus(null);
    try {
      const m = projected.masteryBySkill[targetGenSkill.id] ?? defaultSkillMastery(targetGenSkill.id);
      const parsed =
        categoryId === "databases"
          ? parseCustomSqlExerciseJson({
              raw: rawJson,
              skillId: targetGenSkill.id,
              subcategoryId: targetGenSkill.subcategoryId,
              rank: m.rank,
              sublevel: m.sublevel,
            })
          : parseCustomNonSqlExerciseJson({
              raw: rawJson,
              categoryId,
              skillId: targetGenSkill.id,
              subcategoryId: targetGenSkill.subcategoryId,
              engine: engineId,
              rank: m.rank,
              sublevel: m.sublevel,
            });
      if (!parsed.exercise) {
        setGenStatus({ ok: false, text: parsed.error ?? "JSON inválido." });
        return;
      }
      const gate =
        categoryId === "databases"
          ? await runSqlContentGate(parsed.exercise)
          : categoryId === "logic"
            ? await runLogicContentGate(parsed.exercise)
            : await runPatternContentGate(parsed.exercise);
      if (!gate.passed) {
        setGenStatus({
          ok: false,
          text: `Rechazado por Compuerta determinista: ${gate.errorLog ?? "falló referencia, buggyVariant o anti-hardcoding."}`,
        });
        return;
      }
      const approved: ApprovedGymExercise = { ...parsed.exercise, gateReport: gate };
      setCustomExercises((prev) => [approved, ...prev]);
      void api.skillGymCustomBankAdd?.(approved)?.catch(() => {});
      setGenJson("");
      setGenStatus({ ok: true, text: `✓ Aprobado por Compuerta (${gate.datasetsChecked} datasets) y añadido al banco.` });
      toast("info", `Reto "${approved.title}" aprobado.`);
      openExercise(approved, false);
    } finally {
      setGenBusy(false);
    }
  };

  const handleGenerateViaApi = async () => {
    if (!targetGenSkill) return;
    setGenBusy(true);
    setGenStatus(null);
    try {
      const promptText = buildPromptForActiveCategory("api");
      const res = await api.skillGymGenerate?.(promptText);
      const raw = res?.raw ?? "";
      if (!raw) {
        setGenStatus({ ok: false, text: "La API Key no devolvió contenido. Configura tu API Key o usa Prompt Agente / Chat Web." });
        return;
      }
      await validateAndAcceptCustomJson(raw);
    } catch (err) {
      setGenStatus({ ok: false, text: err instanceof Error ? err.message : String(err) });
    } finally {
      setGenBusy(false);
    }
  };

  const startPlacementExam = () => {
    const pool = getPlacementExercisesForSql();
    setExamQueue(pool);
    setExamIdx(0);
    setExamAnswers([]);
    setExamSummary(null);
    setCode(pool[0]?.starterCode ?? "");
    setRunResult(null);
    setScreen("placement");
  };

  const startPhaseExam = () => {
    const pool = getPhaseExamExercisesForSql(categoryProg.currentRank);
    setExamTargetRank(categoryProg.currentRank);
    setExamQueue(pool);
    setExamIdx(0);
    setExamAnswers([]);
    setExamSummary(null);
    setCode(pool[0]?.starterCode ?? "");
    setRunResult(null);
    setScreen("phase_exam");
  };

  const handleRunDeterministic = async () => {
    if (!activeExercise) return;
    setRunning(true);
    try {
      const res =
        activeExercise.categoryId === "databases"
          ? await runSqlExerciseDeterministic(activeExercise, code)
          : activeExercise.categoryId === "logic"
            ? await runLogicExerciseDeterministic(activeExercise, code)
            : await runPatternExerciseDeterministic(activeExercise, code);
      setRunResult(res);
      const seconds = Math.max(1, Math.round((Date.now() - startedAtRef.current) / 1000));
      const primarySkill = activeExercise.skillIds[0]!;
      const curMastery = projected.masteryBySkill[primarySkill] ?? defaultSkillMastery(primarySkill);

      if (res.passed) {
        const weeklyRepeats = curMastery.solvedExerciseIds.includes(activeExercise.id) ? 1 : 0;
        const xpAwarded = computeDeterministicXp({
          exerciseRank: activeExercise.rank,
          userSkillRank: curMastery.rank,
          hintsUsed: hintsRevealed,
          weeklyRepeatsOfPattern: weeklyRepeats,
        });
        appendEvent("attempt_recorded", {
          skillId: primarySkill,
          exerciseId: activeExercise.id,
          deterministicPassed: true,
          seconds,
          hintsUsed: hintsRevealed,
          xpAwarded,
        });
        if (isReviewDrill) {
          appendEvent("review_completed", { skillId: primarySkill, exerciseId: activeExercise.id });
          setIsReviewDrill(false);
        }
        // Resolve any open deterministic error on this skill upon passing
        for (const eid of curMastery.openErrorIds) {
          appendEvent("error_resolved", { skillId: primarySkill, errorId: eid });
          void api.skillGymResolveError?.(eid)?.catch(() => {});
        }
        toast("info", `✓ Verificación determinista aprobada (${res.passedCount}/${res.totalCount} datasets · +${xpAwarded} XP).`);
      } else {
        const errId = `err_det_${primarySkill}_${Date.now().toString(36)}`;
        const firstFail = res.datasetResults.find((d) => !d.passed);
        appendEvent("attempt_recorded", {
          skillId: primarySkill,
          exerciseId: activeExercise.id,
          deterministicPassed: false,
          seconds,
          hintsUsed: hintsRevealed,
          xpAwarded: 0,
        });
        appendEvent("error_opened", { skillId: primarySkill, errorId: errId });
        void api
          .skillGymRecordError?.({
            category: "implementation",
            discipline: "databases",
            skill: primarySkill,
            topic: activeExercise.title,
            wrongAnswer: code.slice(0, 400),
            explanation: firstFail?.error || "Fallo en dataset determinista.",
            fix: activeExercise.hints[0] || "",
          })
          ?.catch(() => {});
        toast("error", `Falló verificación determinista (${res.passedCount}/${res.totalCount} datasets).`);
      }
    } finally {
      setRunning(false);
    }
  };

  const handleRequestQualitativeAiFeedback = async () => {
    if (!activeExercise || !code.trim()) return;
    setAiBusy(true);
    try {
      const prompt = `Reto SQL (${activeExercise.rank}): ${activeExercise.title}\nEnunciado: ${activeExercise.statement}\nSolución del estudiante:\n${code}\nResultado determinista: ${runResult?.passed ? "APROBADO" : "PENDIENTE/FALLADO"}.\nDa 3 puntos breves de retroalimentación cualitativa de estilo y claridad en español (no asignes nota ni promoción).`;
      const res = await api.skillGymGrade(prompt);
      setAiFeedback(res.raw.trim());
    } catch (e) {
      toast("error", (e as Error).message || "No se pudo obtener feedback IA.");
    } finally {
      setAiBusy(false);
    }
  };

  const handleSubmitExamStep = async () => {
    const current = examQueue[examIdx];
    if (!current) return;
    setRunning(true);
    try {
      const res = await runSqlExerciseDeterministic(current, code);
      setRunResult(res);
      const nextAnswers = [
        ...examAnswers,
        { exerciseId: current.id, skillId: current.skillIds[0]!, rank: current.rank, passed: res.passed },
      ];
      setExamAnswers(nextAnswers);

      if (examIdx + 1 < examQueue.length) {
        const nextEx = examQueue[examIdx + 1]!;
        setExamIdx(examIdx + 1);
        setCode(nextEx.starterCode);
        setRunResult(null);
        return;
      }

      // Exam finished
      const passedCount = nextAnswers.filter((a) => a.passed).length;
      const scorePct = Math.round((passedCount / Math.max(1, nextAnswers.length)) * 100);

      if (screen === "placement") {
        const assigned = computePlacementAssignments("databases", nextAnswers);
        appendEvent("placement_completed", { categoryId: "databases", assignedRankBySkill: assigned });
        setExamSummary({
          passed: true,
          scorePct,
          message: `Ubicación completada (${passedCount}/${nextAnswers.length}). Se asignaron rangos iniciales conservadores por skill.`,
        });
      } else {
        const passed = scorePct >= 80;
        const failedSkillIds = [...new Set(nextAnswers.filter((a) => !a.passed).map((a) => a.skillId))];
        const promotedRank = passed ? (getRankSpec(examTargetRank).order < 3 ? (["R1", "R2", "R3"][getRankSpec(examTargetRank).order] as GymRankId) : examTargetRank) : undefined;
        appendEvent("phase_exam_completed", {
          targetId: `databases:${examTargetRank}`,
          categoryId: "databases",
          targetRank: examTargetRank,
          promotedRank,
          passed,
          scorePct,
          failedSkillIds,
        });
        if (passed) {
          const rankName = getRankSpec(examTargetRank).name;
          appendEvent("certification_issued", {
            label: `Databases · ${rankName} (${examTargetRank})`,
            categoryId: "databases",
            rankOrPhase: examTargetRank,
            examSessionId: `exam_${Date.now().toString(36)}`,
          });
        }
        setExamSummary({
          passed,
          scorePct,
          message: passed
            ? `¡Examen de Fase aprobado (${scorePct}%)! Certificación emitida y siguiente rango desbloqueado.`
            : `No aprobado (${scorePct}% < 80%). Sin espera de reloj: aprueba 2 retos isomórficos de refuerzo en las skills falladas para reintentar.`,
        });
      }
    } finally {
      setRunning(false);
    }
  };

  // =========================================================================
  // SCREEN: PLACEMENT EXAM OR PHASE EXAM (NO HINTS, DETERMINISTIC)
  // =========================================================================
  if (screen === "placement" || screen === "phase_exam") {
    const current = examQueue[examIdx];
    const isPlacement = screen === "placement";
    return (
      <section className="mx-auto flex min-h-[calc(100vh-116px)] w-full max-w-5xl flex-col gap-4 p-5" data-testid={`gym-${screen}-view`}>
        <header className="flex flex-wrap items-center justify-between gap-2 border-b border-line pb-3">
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() => setScreen("lobby")}
              className="inline-flex items-center gap-1 rounded-lg border border-line bg-card px-2.5 py-1 text-[12px] text-text hover:bg-hover"
            >
              <ArrowLeft size={13} /> Salir
            </button>
            <h1 className="text-[17px] font-bold text-text">
              {isPlacement ? "Examen de Ubicación Adaptativo · Databases / SQL" : `Examen de Fase · Databases (${examTargetRank})`}
            </h1>
          </div>
          <span className="rounded-md border border-amber-500/40 bg-amber-500/15 px-2.5 py-1 font-mono text-[11px] font-semibold text-amber-200">
            Sin pistas · Determinista · {examIdx + 1}/{examQueue.length}
          </span>
        </header>

        {examSummary ? (
          <div className={cn("space-y-3 rounded-xl border p-6", examSummary.passed ? "border-emerald-500/40 bg-emerald-500/10" : "border-amber-500/40 bg-amber-500/10")}>
            <div className="flex items-center justify-between">
              <h2 className="text-[18px] font-bold text-text">{examSummary.passed ? "Resultado certificado" : "Refuerzo requerido"}</h2>
              <span className="font-mono text-[18px] font-bold text-text">{examSummary.scorePct}%</span>
            </div>
            <p className="text-[13px] text-text">{examSummary.message}</p>
            <button
              type="button"
              onClick={() => setScreen("lobby")}
              className="rounded-lg bg-accent px-4 py-2 text-[12.5px] font-semibold text-white hover:bg-accent-strong"
            >
              Volver al Gimnasio
            </button>
          </div>
        ) : current ? (
          <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
            <article className="space-y-3 rounded-xl border border-line bg-panel p-5">
              <div className="flex items-center justify-between">
                <span className="rounded bg-accent/15 px-2 py-0.5 font-mono text-[11px] font-semibold text-accent-text">
                  {current.rank} · {current.skillIds.length > 1 ? "Cross-Skill" : current.skillIds[0]}
                </span>
                <span className="font-mono text-[11px] text-dim">Dificultad {current.difficultyTotal}/25</span>
              </div>
              <h2 className="text-[18px] font-bold text-text">{current.title}</h2>
              <p className="text-[13.5px] leading-relaxed text-text">{current.statement}</p>
              <div className="space-y-1">
                <span className="text-[10.5px] font-semibold uppercase tracking-wider text-faint">Dataset visible</span>
                <pre className="max-h-44 overflow-auto rounded-lg border border-line bg-bg p-2.5 font-mono text-[11px] text-dim">
                  {current.datasets.find((d) => d.visibility === "visible")?.seedSql}
                </pre>
              </div>
            </article>

            <div className="flex flex-col gap-3">
              <textarea
                value={code}
                onChange={(e) => setCode(e.target.value)}
                rows={12}
                className="w-full rounded-xl border border-line bg-panel p-4 font-mono text-[12.5px] text-text focus:border-accent focus:outline-none"
              />
              <button
                type="button"
                disabled={running}
                onClick={() => void handleSubmitExamStep()}
                className="inline-flex items-center justify-center gap-2 rounded-xl bg-accent px-4 py-2.5 text-[13px] font-semibold text-white hover:bg-accent-strong disabled:opacity-50"
              >
                {running ? <Loader2 size={14} className="animate-spin" /> : <ShieldCheck size={15} />}
                {examIdx + 1 < examQueue.length ? "Evaluar en PGlite y siguiente pregunta" : "Evaluar y finalizar examen"}
              </button>
            </div>
          </div>
        ) : null}
      </section>
    );
  }

  // =========================================================================
  // SCREEN: DEDICATED DETERMINISTIC EXERCISE WINDOW
  // =========================================================================
  if (screen === "exercise" && activeExercise) {
    const primarySkill = activeExercise.skillIds[0]!;
    const skillNode = GYM_SKILLS.find((s) => s.id === primarySkill);
    const visibleDs = activeExercise.datasets.find((d) => d.visibility === "visible");

    return (
      <section className="flex min-h-[calc(100vh-116px)] w-full flex-col bg-bg" data-testid="skill-gym-exercise-window">
        <header className="flex flex-none flex-wrap items-center justify-between gap-2 border-b border-line bg-panel px-4 py-2.5">
          <div className="flex min-w-0 items-center gap-2">
            <button
              type="button"
              data-testid="gym-back-to-catalog-btn"
              onClick={() => setScreen("lobby")}
              className="inline-flex items-center gap-1.5 rounded-lg border border-line bg-card px-2.5 py-1 text-[12px] font-medium text-text hover:bg-hover"
            >
              <ArrowLeft size={13} /> Volver al catálogo
            </button>
            <span className="text-faint">/</span>
            <span className="truncate text-[12px] text-dim">{skillNode?.label ?? primarySkill}</span>
          </div>
          <span className="rounded-md border border-line bg-card px-2.5 py-0.5 font-mono text-[11px] text-accent-text">
            {activeExercise.rank}·S{activeExercise.sublevel} · Puntaje {activeExercise.difficultyTotal}/25 · {scaffoldingLabel(activeExercise.scaffoldingKind)}
          </span>
        </header>

        <div className="mx-auto grid w-full max-w-[1440px] flex-1 grid-cols-1 gap-5 p-5 xl:grid-cols-[0.95fr_1.2fr]">
          {/* Left: Problem Statement + Visible Dataset + Progressive Hints */}
          <article className="flex flex-col gap-4 rounded-xl border border-line bg-panel p-5">
            <div className="space-y-1.5 border-b border-line pb-3">
              <h1 className="text-[20px] font-bold text-text">{activeExercise.title}</h1>
              <p className="text-[13.5px] leading-relaxed text-text">{activeExercise.statement}</p>
            </div>

            {visibleDs && (
              <div className="space-y-2">
                <span className="text-[10.5px] font-semibold uppercase tracking-wider text-faint">
                  Dataset Visible (además se evalúa contra {activeExercise.datasets.length - 1} dataset oculto anti-hardcoding)
                </span>
                <pre className="max-h-40 overflow-auto rounded-lg border border-line bg-bg p-3 font-mono text-[11px] text-dim">
                  {visibleDs.seedSql}
                </pre>
                {visibleDs.expectedRows && (
                  <div className="space-y-1">
                    <span className="text-[10.5px] font-semibold uppercase tracking-wider text-emerald-300">
                      Salida esperada (dataset visible):
                    </span>
                    <pre className="max-h-32 overflow-auto rounded-lg border border-emerald-500/30 bg-bg p-2.5 font-mono text-[11px] text-emerald-100">
                      {JSON.stringify(visibleDs.expectedRows, null, 2)}
                    </pre>
                  </div>
                )}
              </div>
            )}

            {/* Progressive Hints (penalize XP cleanly) */}
            {activeExercise.hints.length > 0 && (
              <div className="mt-auto border-t border-line pt-3">
                <div className="flex items-center justify-between">
                  <button
                    type="button"
                    disabled={hintsRevealed >= activeExercise.hints.length}
                    onClick={() => setHintsRevealed((h) => Math.min(activeExercise.hints.length, h + 1))}
                    className="inline-flex items-center gap-1.5 text-[12px] font-medium text-amber-300 hover:underline disabled:opacity-40"
                  >
                    <Lightbulb size={13} />
                    {hintsRevealed === 0 ? "Pedir 1 pista (-25% XP)" : `Pedir otra pista (${hintsRevealed}/${activeExercise.hints.length})`}
                  </button>
                  <span className="font-mono text-[10.5px] text-faint">Pistas usadas: {hintsRevealed}</span>
                </div>
                {hintsRevealed > 0 && (
                  <ul className="mt-2 space-y-1 rounded-lg border border-amber-500/30 bg-amber-500/10 p-3 text-[12px] text-amber-100">
                    {activeExercise.hints.slice(0, hintsRevealed).map((h) => (
                      <li key={h}>• {h}</li>
                    ))}
                  </ul>
                )}
              </div>
            )}
          </article>

          {/* Right: SQL Editor + Deterministic PGlite Verification + Optional Qualitative AI Feedback */}
          <div className="flex flex-col gap-4">
            <div className="overflow-hidden rounded-xl border border-line bg-panel">
              <div className="flex items-center justify-between border-b border-line bg-card px-4 py-2">
                <span className="font-mono text-[11.5px] font-semibold text-accent-text">
                  {activeExercise.categoryId === "databases"
                    ? "PostgreSQL (PGlite real)"
                    : activeExercise.categoryId === "logic"
                      ? "JavaScript / TypeScript (Runner determinista)"
                      : `${activeExercise.engine} (Verificador determinista)`}
                </span>
                <span className="text-[11px] text-dim">Verificación determinista obligatoria</span>
              </div>
              <textarea
                data-testid="gym-answer-textarea"
                value={code}
                onChange={(e) => setCode(e.target.value)}
                rows={11}
                className="w-full resize-y bg-transparent p-4 font-mono text-[12.5px] leading-relaxed text-text focus:outline-none"
              />
              <div className="flex flex-wrap items-center justify-between gap-2 border-t border-line bg-card/70 px-4 py-2.5">
                <button
                  type="button"
                  disabled={aiBusy || !code.trim()}
                  onClick={() => void handleRequestQualitativeAiFeedback()}
                  className="inline-flex items-center gap-1.5 rounded-lg border border-line bg-panel px-3 py-1.5 text-[11.5px] text-dim hover:text-text disabled:opacity-40"
                >
                  {aiBusy ? <Loader2 size={12} className="animate-spin" /> : <Sparkles size={12} />}
                  Feedback cualitativo IA (sin XP)
                </button>
                <button
                  type="button"
                  data-testid="gym-run-deterministic-btn"
                  disabled={running}
                  onClick={() => void handleRunDeterministic()}
                  className="inline-flex items-center gap-1.5 rounded-lg bg-emerald-600 px-4 py-2 text-[12.5px] font-semibold text-white hover:bg-emerald-500 disabled:opacity-50"
                >
                  {running ? <Loader2 size={13} className="animate-spin" /> : <ShieldCheck size={14} />}
                  Ejecutar y Verificar ({activeExercise.datasets.length} datasets)
                </button>
              </div>
            </div>

            {/* Deterministic Run Results */}
            {runResult && (
              <div
                data-testid="gym-deterministic-result"
                className={cn(
                  "space-y-2 rounded-xl border p-4 text-[12px]",
                  runResult.passed
                    ? "border-emerald-500/40 bg-emerald-500/10 text-emerald-100"
                    : "border-rose-500/40 bg-rose-500/10 text-rose-100",
                )}
              >
                <div className="flex items-center justify-between font-semibold">
                  <span className="inline-flex items-center gap-1.5">
                    {runResult.passed ? <CheckCircle2 size={15} /> : <XCircle size={15} />}
                    {runResult.passed ? "Aprobado por verificación determinista" : "Falló verificación determinista"}
                  </span>
                  <span className="font-mono">
                    {runResult.passedCount}/{runResult.totalCount} datasets · {runResult.ms}ms
                  </span>
                </div>
                <div className="space-y-1.5">
                  {runResult.datasetResults.map((ds) => (
                    <div key={ds.id} className="rounded-lg border border-white/10 bg-bg/60 px-3 py-2">
                      <div className="flex items-center justify-between font-mono text-[11px]">
                        <span>{ds.label} ({ds.visibility === "hidden" ? "Oculto" : "Visible"})</span>
                        <span className={ds.passed ? "text-emerald-300" : "text-rose-300"}>{ds.passed ? "PASS" : "FAIL"}</span>
                      </div>
                      {ds.error && <p className="mt-1 text-[11px] opacity-90">{ds.error}</p>}
                    </div>
                  ))}
                </div>
              </div>
            )}

            {aiFeedback && (
              <div className="space-y-1 rounded-xl border border-line bg-panel p-4 text-[12px]">
                <p className="text-[11px] font-semibold uppercase tracking-wider text-faint">
                  Retroalimentación cualitativa IA (no afecta XP ni promoción)
                </p>
                <p className="whitespace-pre-wrap leading-relaxed text-dim">{aiFeedback}</p>
              </div>
            )}
          </div>
        </div>
      </section>
    );
  }

  // =========================================================================
  // SCREEN: LOBBY WITH STRICT CASCADING DROPDOWNS, UNIFIED STREAK & PROGRESS BARS
  // =========================================================================
  const selectedSkillMastery = skillId ? (projected.masteryBySkill[skillId] ?? defaultSkillMastery(skillId)) : null;
  const selectedSkillDecay = selectedSkillMastery ? computeSkillDecay(selectedSkillMastery, todayIso) : null;

  return (
    <section className="flex min-h-[calc(100vh-116px)] w-full flex-col bg-bg lg:flex-row" data-testid="skill-gym-view">
      {/* Left Sidebar */}
      {sidebarOpen && (
        <aside data-testid="gym-sidebar" className="flex w-full shrink-0 flex-col justify-between gap-5 border-b border-line bg-panel p-4 lg:w-64 lg:border-b-0 lg:border-r">
          <div className="flex flex-col gap-4">
            <div className="flex items-center justify-between">
              <div className="flex items-center gap-2">
                <span className="inline-flex h-7 w-7 items-center justify-center rounded-lg bg-accent text-white">
                  <Terminal size={14} />
                </span>
                <span className="text-[13.5px] font-bold text-text">Gimnasio v3</span>
              </div>
              <button type="button" onClick={() => setSidebarOpen(false)} className="rounded-md p-1 text-dim hover:text-text">
                <PanelLeftClose size={15} />
              </button>
            </div>

            <nav aria-label="Categorías" className="flex flex-col gap-1">
              <span className="px-2 pb-1 text-[10.5px] font-semibold uppercase tracking-wider text-faint">Categorías</span>
              {GYM_CATEGORIES.map((c) => {
                const Icon = catIcon(c.id);
                const active = categoryId === c.id;
                return (
                  <button
                    key={c.id}
                    type="button"
                    data-testid={`gym-track-${c.id}`}
                    onClick={() => handleCategoryChange(c.id)}
                    className={cn(
                      "flex items-center justify-between rounded-lg px-2.5 py-2 text-left text-[12.5px] font-medium transition",
                      active ? "bg-card text-text ring-1 ring-accent/40" : "text-dim hover:bg-card/60 hover:text-text",
                    )}
                  >
                    <span className="flex items-center gap-2">
                      <Icon size={14} className={active ? "text-accent-text" : "text-faint"} />
                      <span>{c.shortLabel}</span>
                    </span>
                    {c.verticalSliceReady ? (
                      <span className="rounded bg-emerald-500/20 px-1.5 py-0.5 font-mono text-[9.5px] text-emerald-300">R0–R2</span>
                    ) : (
                      <span className="font-mono text-[9.5px] text-faint">Próx.</span>
                    )}
                  </button>
                );
              })}
            </nav>

            {/* Unified Streak Card (Atomic + Gym breakdown) */}
            <div className="space-y-2 rounded-xl border border-line bg-card p-3.5" data-testid="gym-unified-streak">
              <div className="flex items-center justify-between">
                <span className="inline-flex items-center gap-1 text-[11.5px] font-semibold text-amber-300">
                  <Flame size={13} /> Racha: {streak.streakDays}d
                </span>
                <span className="font-mono text-[10.5px] text-dim">
                  Freezes: {streak.freezesAvailable}/{streak.maxFreezes}
                </span>
              </div>
              <div className="flex items-center justify-between text-[11px] text-dim">
                <span>Atómico: {streak.atomicTodayXp} XP</span>
                <span>Gimnasio: {streak.gymTodayXp} XP</span>
              </div>
              <div className="h-1.5 overflow-hidden rounded-full bg-bg">
                <div
                  className="h-full rounded-full bg-accent"
                  style={{ width: `${Math.min(100, Math.round((streak.weeklyXp / streak.weeklyGoalXp) * 100))}%` }}
                />
              </div>
              <p className="font-mono text-[10px] text-faint">
                Meta semanal: {streak.weeklyXp}/{streak.weeklyGoalXp} XP · Total: {projected.totalXp} XP
              </p>
            </div>

            {projected.certifications.length > 0 && (
              <div className="space-y-1.5 rounded-xl border border-emerald-500/30 bg-emerald-500/10 p-3">
                <span className="inline-flex items-center gap-1 text-[11px] font-semibold text-emerald-300">
                  <Award size={12} /> Certificaciones
                </span>
                {projected.certifications.map((cert) => (
                  <p key={cert.id} className="text-[11.5px] text-emerald-100">• {cert.label}</p>
                ))}
              </div>
            )}
          </div>

          {testingMode && (
            <p className="border-t border-line pt-3 text-[11px] text-amber-300">
              Modo testing activo (JSONL sin guardado en disco)
            </p>
          )}
        </aside>
      )}

      {/* Main Content */}
      <div className="flex min-w-0 flex-1 flex-col">
        <header className="flex flex-none flex-wrap items-center justify-between gap-2 border-b border-line bg-panel/70 px-5 py-2.5">
          <div className="flex items-center gap-2 text-[12.5px]">
            {!sidebarOpen && (
              <button type="button" onClick={() => setSidebarOpen(true)} className="rounded-md border border-line bg-card p-1 text-dim hover:text-text">
                <PanelLeftOpen size={14} />
              </button>
            )}
            <span className="text-dim">Gimnasio</span>
            <ChevronRight size={13} className="text-faint" />
            <span className="font-semibold text-text">{activeCategory.label}</span>
            <span className="rounded bg-accent/20 px-2 py-0.5 font-mono text-[11px] font-semibold text-accent-text">
              {categoryProg.currentRank} · {getRankSpec(categoryProg.currentRank).name}
            </span>
          </div>

          {categoryId === "databases" && (
            <div className="flex flex-wrap items-center gap-2">
              <button
                type="button"
                data-testid="gym-placement-exam-btn"
                onClick={startPlacementExam}
                className="inline-flex items-center gap-1.5 rounded-lg border border-line bg-card px-3 py-1.5 text-[11.5px] font-medium text-text hover:bg-hover"
              >
                <GraduationCap size={13} /> Examen de Ubicación (~12)
              </button>
              <button
                type="button"
                data-testid="gym-phase-exam-btn"
                onClick={startPhaseExam}
                disabled={!categoryProg.exam.unlocked}
                title={
                  categoryProg.exam.unlocked
                    ? `Rendir Examen de Fase ${categoryProg.currentRank}`
                    : categoryProg.exam.blockingReasons.slice(0, 3).join(" | ")
                }
                className="inline-flex items-center gap-1.5 rounded-lg bg-accent px-3 py-1.5 text-[11.5px] font-semibold text-white hover:bg-accent-strong disabled:opacity-45"
              >
                <Award size={13} /> Examen de Fase ({categoryProg.currentRank})
              </button>
            </div>
          )}
          <button
            type="button"
            data-testid="gym-header-generate-btn"
            onClick={() => setGenOpen((o) => !o)}
            className="inline-flex items-center gap-1.5 rounded-lg border border-accent/40 bg-accent/15 px-3 py-1.5 text-[11.5px] font-semibold text-accent-text hover:bg-accent/25"
          >
            <Sparkles size={13} /> Generar reto (Chat Web / Agente / API)
          </button>
        </header>

        <main className="mx-auto flex w-full max-w-6xl flex-1 flex-col gap-5 px-6 py-5">
          {/* Category Progress Bar + Observable Rank Criteria */}
          <section className="space-y-2.5 rounded-xl border border-line bg-panel p-4">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div>
                <h1 className="text-[19px] font-bold text-text">{activeCategory.label}</h1>
                <p className="text-[12px] text-dim">{getRankSpec(categoryProg.currentRank).observableCriteria}</p>
              </div>
              <span className="font-mono text-[12px] font-semibold text-accent-text">{categoryProg.pct}% del rango {categoryProg.currentRank}</span>
            </div>
            <div className="h-2 overflow-hidden rounded-full bg-bg">
              <div className="h-full rounded-full bg-accent transition-all" style={{ width: `${categoryProg.pct}%` }} />
            </div>
            {categoryProg.exam.remediationRequired > 0 && categoryProg.exam.remediationCompleted < categoryProg.exam.remediationRequired && (
              <p className="inline-flex items-center gap-1.5 text-[11.5px] text-amber-300">
                <AlertTriangle size={12} /> Refuerzo post-examen (sin temporizador): {categoryProg.exam.remediationCompleted}/{categoryProg.exam.remediationRequired} retos isomórficos aprobados.
              </p>
            )}
          </section>

          {/* Strict Cascading Dropdowns: Subcategory -> Skill -> Engine -> Rank */}
          <section
            data-testid="gym-cascade-bar"
            className="grid grid-cols-1 gap-3 rounded-xl border border-line bg-panel p-4 sm:grid-cols-2 lg:grid-cols-4"
          >
            <div className="flex flex-col gap-1.5 text-[11px] font-semibold uppercase tracking-wider text-faint">
              <span>1. Subcategoría</span>
              <GymCascadeDropdown
                testId="gym-select-subcategory"
                value={subcategoryId}
                onChange={handleSubcategoryChange}
                options={[
                  { value: "", label: `Todas (${subcatOptions.length})` },
                  ...subcatOptions.map((sc) => ({ value: sc.id, label: sc.label })),
                ]}
              />
            </div>

            <div className="flex flex-col gap-1.5 text-[11px] font-semibold uppercase tracking-wider text-faint">
              <span>2. Skill concreta</span>
              <GymCascadeDropdown
                testId="gym-select-skill"
                value={skillId}
                onChange={handleSkillChange}
                options={[
                  {
                    value: "",
                    label: subcategoryId
                      ? `Todas en ${subcatOptions.find((s) => s.id === subcategoryId)?.label ?? "subcategoría"} (${skillOptions.length})`
                      : `Todas las skills (${skillOptions.length})`,
                  },
                  ...skillOptions.map((sk) => {
                    const lock = isSkillUnlocked(sk.id, projected.masteryBySkill, todayIso);
                    const m = projected.masteryBySkill[sk.id];
                    const needsHigherLevel = RANK_ORDER[sk.minRank] > RANK_ORDER[categoryProg.currentRank];
                    return {
                      value: sk.id,
                      label: sk.label,
                      disabled: !lock.unlocked,
                      levelBadge: rankToLvl(sk.minRank),
                      highlightLevel: needsHigherLevel || !lock.unlocked,
                      metaText: m && m.openErrorIds.length > 0 ? `${m.openErrorIds.length} err` : undefined,
                    };
                  }),
                ]}
              />
            </div>

            <div className="flex flex-col gap-1.5 text-[11px] font-semibold uppercase tracking-wider text-faint">
              <span>3. Motor / Lenguaje</span>
              <GymCascadeDropdown
                testId="gym-select-engine"
                value={engineId}
                onChange={(v) => setEngineId(v as GymEngineId)}
                options={GYM_ENGINES.map((eng) => {
                  const compatible = compatibleEngines.includes(eng.id);
                  return {
                    value: eng.id,
                    label: eng.label,
                    disabled: !compatible,
                    metaText: compatible ? undefined : "No compatible",
                  };
                })}
              />
            </div>

            <div className="flex flex-col justify-between gap-1 text-[11px] font-semibold uppercase tracking-wider text-faint">
              <span>4. Avance obligatorio</span>
              <div
                data-testid="gym-mandatory-rank-badge"
                className="flex items-center justify-between rounded-lg border border-accent/40 bg-accent/10 px-2.5 py-2 text-[12px] font-semibold normal-case text-accent-text"
              >
                <span>{categoryProg.currentRank} · {getRankSpec(categoryProg.currentRank).name}</span>
                <span className="font-mono text-[10.5px] text-dim">{getRankSpec(categoryProg.currentRank).baseXp} XP/reto</span>
              </div>
            </div>
          </section>

          {/* Spaced-Repetition Review Queue (3 / 7 / 21 days) */}
          {dueReviewSkills.length > 0 && (
            <section
              data-testid="gym-review-queue"
              className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-amber-500/35 bg-amber-500/10 px-4 py-3 text-[12px]"
            >
              <div className="flex items-center gap-2 text-amber-100">
                <RefreshCw size={14} className="text-amber-300" />
                <span className="font-semibold">Repasos pendientes (3/7/21d):</span>
                <span className="text-amber-200/90">
                  {dueReviewSkills.map((d) => `${d.skill.label} (${d.decay.strength}%)`).join(" · ")}
                </span>
              </div>
              <button
                type="button"
                data-testid="gym-review-now-btn"
                onClick={() => startReviewDrill(dueReviewSkills[0]!.skill.id)}
                className="inline-flex items-center gap-1.5 rounded-lg bg-amber-500 px-3 py-1.5 text-[11.5px] font-semibold text-black hover:bg-amber-400"
              >
                <Play size={12} /> Repasar ahora
              </button>
            </section>
          )}

          {/* Collapsible 3-Channel AI Exercise Generator -> Automatic Content Gate (All Categories) */}
          <section className="rounded-xl border border-line bg-panel">
              <button
                type="button"
                data-testid="gym-toggle-generator-btn"
                onClick={() => setGenOpen((o) => !o)}
                className="flex w-full items-center justify-between px-4 py-2.5 text-left text-[12px] font-semibold text-text hover:bg-hover/40"
              >
                <span className="inline-flex items-center gap-2">
                  <Sparkles size={13} className="text-accent-text" />
                  Generar reto inédito con IA (3 canales: Agente · Chat Web · API Key → Compuerta PGlite)
                </span>
                <span className="text-[11px] font-normal text-dim">{genOpen ? "Ocultar" : "Abrir"}</span>
              </button>
              {genOpen && (
                <div className="space-y-3 border-t border-line p-4 text-[12px]">
                  <div className="flex flex-wrap items-center gap-2">
                    <button
                      type="button"
                      onClick={() => void handleCopyGenPrompt("agent")}
                      className="inline-flex items-center gap-1.5 rounded-lg border border-line bg-card px-3 py-1.5 text-[11.5px] text-text hover:bg-hover"
                    >
                      <Copy size={12} /> Prompt Agente
                    </button>
                    <button
                      type="button"
                      onClick={() => void handleCopyGenPrompt("web")}
                      className="inline-flex items-center gap-1.5 rounded-lg border border-line bg-card px-3 py-1.5 text-[11.5px] text-text hover:bg-hover"
                    >
                      <Copy size={12} /> Prompt Chat Web
                    </button>
                    <button
                      type="button"
                      disabled={genBusy}
                      onClick={() => void handleGenerateViaApi()}
                      className="inline-flex items-center gap-1.5 rounded-lg bg-accent px-3 py-1.5 text-[11.5px] font-semibold text-white hover:bg-accent-strong disabled:opacity-50"
                    >
                      {genBusy ? <Loader2 size={12} className="animate-spin" /> : <Sparkles size={12} />}
                      Generar con API Key
                    </button>
                    <span className="text-[11px] text-dim">
                      Skill objetivo: <strong className="text-text">{targetGenSkill?.label ?? "SQL"}</strong>
                    </span>
                  </div>
                  <div className="flex flex-col gap-2 sm:flex-row">
                    <input
                      type="text"
                      value={genJson}
                      onChange={(e) => setGenJson(e.target.value)}
                      placeholder="Pega aquí el JSON devuelto por tu Agente o Chat Web para pasarlo por la Compuerta PGlite..."
                      className="flex-1 rounded-lg border border-line bg-bg px-3 py-1.5 font-mono text-[11.5px] text-text focus:border-accent focus:outline-none"
                    />
                    <button
                      type="button"
                      disabled={genBusy || !genJson.trim()}
                      onClick={() => void validateAndAcceptCustomJson(genJson)}
                      className="inline-flex items-center justify-center gap-1.5 rounded-lg bg-emerald-600 px-3 py-1.5 text-[11.5px] font-semibold text-white hover:bg-emerald-500 disabled:opacity-50"
                    >
                      <ShieldCheck size={13} /> Validar en PGlite y guardar
                    </button>
                  </div>
                  {genStatus && (
                    <p className={cn("text-[11.5px]", genStatus.ok ? "text-emerald-300" : "text-rose-300")}>
                      {genStatus.text}
                    </p>
                  )}
                </div>
              )}
            </section>

          {/* Selected Skill Sublevel & Decay Bar */}
          {selectedSkillMastery && selectedSkillDecay && (
            <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-line bg-card/70 px-4 py-3 text-[12px]">
              <div className="flex items-center gap-3">
                <span className="font-semibold text-text">
                  {GYM_SKILLS.find((s) => s.id === skillId)?.label}
                </span>
                <span className="rounded bg-accent/20 px-2 py-0.5 font-mono text-[11px] text-accent-text">
                  {selectedSkillMastery.rank} · Subnivel {selectedSkillMastery.sublevel}/3
                </span>
                <span className="font-mono text-[11px] text-dim">
                  XP: {selectedSkillMastery.xp}/{selectedSkillMastery.xpForNextSublevel}
                </span>
              </div>
              <div className="flex items-center gap-3 font-mono text-[11px]">
                <span className={selectedSkillDecay.strength < 60 ? "text-amber-300" : "text-emerald-300"}>
                  Fuerza: {selectedSkillDecay.strength}%
                </span>
                {selectedSkillMastery.telemetry.userAttempts > 0 && (
                  <span className="inline-flex items-center gap-1 text-dim">
                    <Clock size={11} /> {selectedSkillMastery.telemetry.medianSeconds}s · {selectedSkillMastery.telemetry.avgHintsUsed} pistas
                  </span>
                )}
              </div>
            </div>
          )}

          {/* Catalog Grid */}
          {categoryId !== "databases" ? (
            <div className="rounded-xl border border-line bg-panel p-6 text-center text-[13px] text-dim">
              Corte vertical v1 activo en <strong className="text-text">Databases · SQL (R0–R2)</strong> con motor PGlite real (99 ejercicios aprobados). Las demás categorías se activan en Fase 4 tras calibrar con uso real.
            </div>
          ) : (
            <div data-testid="gym-catalog-grid" className="grid grid-cols-1 gap-4 md:grid-cols-2 xl:grid-cols-3">
              {filteredExercises.slice(0, 12).map((ex) => {
                const sid = ex.skillIds[0]!;
                const skill = GYM_SKILLS.find((s) => s.id === sid);
                const lock = isSkillUnlocked(sid, projected.masteryBySkill, todayIso);
                const solved = projected.masteryBySkill[sid]?.solvedExerciseIds.includes(ex.id);
                return (
                  <article
                    key={ex.id}
                    data-testid={`gym-drill-card-${ex.id}`}
                    data-skill-id={sid}
                    className={cn(
                      "flex flex-col justify-between gap-3 rounded-xl border bg-panel p-4 transition",
                      !lock.unlocked
                        ? "border-line/60 opacity-60"
                        : solved
                          ? "border-emerald-500/40"
                          : "border-line hover:border-accent/60",
                    )}
                  >
                    <div className="space-y-2">
                      <div className="flex items-center justify-between gap-2">
                        <span className="truncate rounded bg-accent/15 px-2 py-0.5 font-mono text-[10.5px] font-semibold text-accent-text">
                          {skill?.label ?? sid}
                        </span>
                        <span className="shrink-0 rounded border border-line bg-card px-1.5 py-0.5 font-mono text-[10px] text-dim">
                          {ex.rank}·S{ex.sublevel} ({ex.difficultyTotal}/25)
                        </span>
                      </div>
                      <h2 className="text-[14px] font-bold text-text">{ex.title}</h2>
                      <p className="line-clamp-2 text-[11.5px] text-dim">{ex.statement}</p>
                      <div className="flex items-center justify-between font-mono text-[10.5px] text-faint">
                        <span>{scaffoldingLabel(ex.scaffoldingKind)}</span>
                        <span>{ex.datasets.length} datasets (visible+oculto)</span>
                      </div>
                    </div>

                    <button
                      type="button"
                      data-testid="gym-open-drill-btn"
                      disabled={!lock.unlocked}
                      onClick={() => openExercise(ex)}
                      className="inline-flex w-full items-center justify-center gap-1.5 rounded-lg border border-line bg-card px-3 py-2 text-[12px] font-semibold text-text hover:border-accent hover:bg-accent hover:text-white disabled:cursor-not-allowed disabled:opacity-50"
                    >
                      {!lock.unlocked ? (
                        <>
                          <Lock size={12} /> Bloqueada ({lock.missingPrerequisites[0] || "Repaso pendiente"})
                        </>
                      ) : solved ? (
                        <>
                          <CheckCircle2 size={12} className="text-emerald-400" /> Repasar ejercicio
                        </>
                      ) : (
                        <>
                          <Play size={12} /> Comenzar ejercicio
                        </>
                      )}
                    </button>
                  </article>
                );
              })}
            </div>
          )}
        </main>
      </div>
    </section>
  );
}
