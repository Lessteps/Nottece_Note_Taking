/**
 * Unified Atomic Mentor Screen (System 3 — Planning + Execution in ONE interface).
 * - Responds to Mentor sidebar area selection (`atomic:all`, `atomic:area:<subplanId>`, `atomic:bases`).
 * - Shows ALL routes separated by areas and ALL topics — even those not generated in `_atomic/` yet.
 * - Clicking a generated & unlocked Atom launches `AtomicLessonView` (100/100 gated).
 * - Clicking any ungenerated topic opens a copy-ready English generation prompt (`atomic_skill` + `atomic_practice_skill`).
 * - Supports multi-selecting missing topics to generate a single batch prompt.
 */

import {
  AlertCircle,
  CheckCircle2,
  CheckSquare,
  Copy,
  Layers,
  Lock,
  Play,
  Plus,
  RefreshCw,
  Sparkles,
  Square,
  Trophy,
  Wand2,
} from "lucide-react";
import { useCallback, useEffect, useMemo, useState } from "react";
import { api } from "../../lib/bridge";
import { copyText } from "../../lib/clipboard";
import type { AtomicScanResult, AtomicUnit } from "../../lib/atomicTypes";
import { buildAtomicGenerationPrompt, type AtomicTopicPromptTarget } from "../../lib/atomicPrompt";
import type { MentorPlan } from "../../lib/types";
import { useApp } from "../../store/app";
import { Modal, PrimaryButton, GhostButton } from "../common/forms";
import { cn } from "../ui";
import { AtomicLessonView } from "../practice/AtomicLessonView";
import { AddAtomicTopicDialog, type AddAtomicTab } from "./AddAtomicTopicDialog";

interface PlanTopicDisplay {
  key: string;
  area: string;
  subplanId: string;
  phaseOrder: number;
  phaseTitle: string;
  atomOrder: number;
  title: string;
  prerequisites: string[];
  language: string;
  /** Matched generated AtomicUnit when it already exists under `_atomic/`. */
  generatedAtom?: AtomicUnit;
}

interface PlanPhaseDisplay {
  key: string;
  order: number;
  title: string;
  topics: PlanTopicDisplay[];
}

interface PlanAreaDisplay {
  id: string;
  area: string;
  objective?: string;
  phases: PlanPhaseDisplay[];
  generatedCount: number;
  masteredCount: number;
  totalCount: number;
}

function norm(s: string): string {
  return s.toLowerCase().replace(/[^a-z0-9]+/g, " ").trim();
}

function inferLanguage(area: string, groupTitle: string): string {
  const txt = `${area} ${groupTitle}`.toLowerCase();
  if (txt.includes("python")) return "python";
  if (txt.includes("typescript")) return "typescript";
  if (txt.includes("javascript")) return "javascript";
  if (txt.includes("sql") || txt.includes("database")) return "sql";
  if (txt.includes("html")) return "html";
  if (txt.includes("css")) return "css";
  if (txt.includes("shell") || txt.includes("terminal") || txt.includes("git") || txt.includes("tooling")) return "shell";
  return "python";
}

function buildPlanAreas(
  plan: MentorPlan | null | undefined,
  scan: AtomicScanResult | null,
  space: string,
  navSelection: string,
): PlanAreaDisplay[] {
  const allGeneratedAtoms = (scan?.areas ?? []).flatMap((a) => a.phases.flatMap((p) => p.atoms));
  const byTitle = new Map<string, AtomicUnit>();
  for (const atom of allGeneratedAtoms) {
    byTitle.set(norm(atom.title), atom);
  }

  // Fallback when no Mentor plan is passed (e.g. standalone tests)
  if (!plan) {
    return (scan?.areas ?? []).map((a) => ({
      id: a.area,
      area: a.area,
      phases: a.phases.map((p) => ({
        key: p.folder,
        order: p.order,
        title: p.title,
        topics: p.atoms.map((atom) => ({
          key: atom.folder,
          area: a.area,
          subplanId: a.area,
          phaseOrder: p.order,
          phaseTitle: p.title,
          atomOrder: atom.order,
          title: atom.title,
          prerequisites: atom.prerequisites,
          language: atom.language,
          generatedAtom: atom,
        })),
      })),
      generatedCount: a.totalAtoms,
      masteredCount: a.masteredAtoms,
      totalCount: a.totalAtoms,
    }));
  }

  const subplans: MentorPlan["subplans"] =
    navSelection === "atomic:bases"
      ? plan.subplans.filter((sp) => sp.topics.some((t) => t.group === "bases"))
      : navSelection.startsWith("atomic:area:")
        ? plan.subplans.filter((sp) => sp.id === navSelection.slice("atomic:area:".length))
        : plan.subplans;

  const out: PlanAreaDisplay[] = [];

  for (const sp of subplans) {
    const relevantTopics =
      navSelection === "atomic:bases"
        ? sp.topics.filter((t) => t.group === "bases")
        : sp.topics;

    const groupTitles = new Map<string, string>();
    for (const g of sp.groups ?? []) {
      groupTitles.set(g.id, g.title);
    }

    const phasesMap = new Map<string, PlanPhaseDisplay>();
    const phaseOrderList: string[] = [];

    // 1. Include any already-generated _atomic/ phases that belong to this area (e.g., 2.1 Python pilot in Backend)
    const matchingAtomicAreas = (scan?.areas ?? []).filter((a) => {
      const aNorm = norm(a.area);
      const spNorm = norm(sp.area);
      if (aNorm === spNorm || aNorm.includes(spNorm) || spNorm.includes(aNorm)) return true;
      return relevantTopics.some((t) => norm(t.folder).includes(aNorm));
    });

    const placedAtomFolders = new Set<string>();
    let phaseCounter = 0;

    for (const atomicArea of matchingAtomicAreas) {
      for (const p of atomicArea.phases) {
        phaseCounter += 1;
        const pKey = `generated:${p.folder}`;
        phaseOrderList.push(pKey);
        phasesMap.set(pKey, {
          key: pKey,
          order: p.order,
          title: `${atomicArea.area} · ${p.title}`,
          topics: p.atoms.map((atom) => {
            placedAtomFolders.add(atom.folder);
            return {
              key: atom.folder,
              area: atomicArea.area,
              subplanId: sp.id,
              phaseOrder: p.order,
              phaseTitle: p.title,
              atomOrder: atom.order,
              title: atom.title,
              prerequisites: atom.prerequisites,
              language: atom.language,
              generatedAtom: atom,
            };
          }),
        });
      }
    }

    // 2. Include ALL plan topics for this area (showing ungenerated topics too!)
    for (const t of relevantTopics) {
      const gid = t.group || "general";
      const gTitle = groupTitles.get(gid) || (gid === "bases" ? "Bases" : sp.area);
      const pKey = `plan:${sp.id}:${gid}`;
      if (!phasesMap.has(pKey)) {
        phaseCounter += 1;
        phaseOrderList.push(pKey);
        phasesMap.set(pKey, {
          key: pKey,
          order: phaseCounter,
          title: gTitle,
          topics: [],
        });
      }
      const phase = phasesMap.get(pKey)!;
      const matched = byTitle.get(norm(t.title));
      if (matched && placedAtomFolders.has(matched.folder)) {
        // Already shown in generated atomic phase above
        continue;
      }
      const prevTitles = phase.topics.slice(-2).map((x) => x.title);
      phase.topics.push({
        key: `${sp.id}::${t.folder}`,
        area: sp.area,
        subplanId: sp.id,
        phaseOrder: phase.order,
        phaseTitle: phase.title,
        atomOrder: phase.topics.length + 1,
        title: t.title,
        prerequisites: prevTitles,
        language: inferLanguage(sp.area, gTitle),
        ...(matched ? { generatedAtom: matched } : {}),
      });
    }

    const phases = phaseOrderList.map((k) => phasesMap.get(k)!).filter((p) => p.topics.length > 0);
    const totalCount = phases.reduce((acc, p) => acc + p.topics.length, 0);
    const generatedCount = phases.reduce((acc, p) => acc + p.topics.filter((t) => Boolean(t.generatedAtom)).length, 0);
    const masteredCount = phases.reduce(
      (acc, p) => acc + p.topics.filter((t) => t.generatedAtom?.gate === "mastered").length,
      0,
    );

    out.push({
      id: sp.id,
      area: navSelection === "atomic:bases" ? `${sp.area} · Bases` : sp.area,
      objective: sp.objective,
      phases,
      generatedCount,
      masteredCount,
      totalCount,
    });
  }

  // Ensure any standalone _atomic/ area not matched to a plan subplan still appears in "All Areas"
  if (navSelection === "atomic:all") {
    const shownKeys = new Set(out.flatMap((a) => a.phases.flatMap((p) => p.topics.map((t) => t.generatedAtom?.folder).filter(Boolean))));
    for (const a of scan?.areas ?? []) {
      const remainingPhases = a.phases.filter((p) => p.atoms.some((atom) => !shownKeys.has(atom.folder)));
      if (remainingPhases.length === 0) continue;
      out.unshift({
        id: `atomic-extra:${a.area}`,
        area: a.area,
        phases: remainingPhases.map((p) => ({
          key: p.folder,
          order: p.order,
          title: p.title,
          topics: p.atoms.map((atom) => ({
            key: atom.folder,
            area: a.area,
            subplanId: a.area,
            phaseOrder: p.order,
            phaseTitle: p.title,
            atomOrder: atom.order,
            title: atom.title,
            prerequisites: atom.prerequisites,
            language: atom.language,
            generatedAtom: atom,
          })),
        })),
        generatedCount: a.totalAtoms,
        masteredCount: a.masteredAtoms,
        totalCount: a.totalAtoms,
      });
    }
  }

  void space;
  return out;
}

export function AtomicMentorHome({
  space = "Programación",
  plan,
  navSelection = "atomic:all",
  onSelectNav,
}: {
  space?: string;
  plan?: MentorPlan | null;
  navSelection?: string;
  onSelectNav?: (id: string) => void;
}) {
  const toast = useApp((s) => s.toast);
  const [data, setData] = useState<AtomicScanResult | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [activeAtomFolder, setActiveAtomFolder] = useState<string | null>(null);
  const [selectedMissing, setSelectedMissing] = useState<Record<string, AtomicTopicPromptTarget>>({});
  const [promptModal, setPromptModal] = useState<{ open: boolean; title: string; prompt: string }>({
    open: false,
    title: "",
    prompt: "",
  });
  const [dialog, setDialog] = useState<{ open: boolean; tab: AddAtomicTab; area?: string; phaseFolder?: string; atomFolder?: string }>({
    open: false,
    tab: "atom",
  });

  const reload = useCallback(async () => {
    setLoading(true);
    setError("");
    try {
      const res = await api.atomicScan({ space });
      setData(res);
    } catch (e) {
      setError((e as Error).message || "Could not load Atomic Learning tracks.");
    } finally {
      setLoading(false);
    }
  }, [space]);

  useEffect(() => {
    void reload();
  }, [reload]);

  const areaDisplays = useMemo(
    () => buildPlanAreas(plan, data, space, navSelection),
    [plan, data, space, navSelection],
  );

  const flatGeneratedAtoms: AtomicUnit[] = useMemo(
    () => (data?.areas ?? []).flatMap((a) => a.phases.flatMap((p) => p.atoms)),
    [data],
  );

  const activeAtom = useMemo(
    () => (activeAtomFolder ? flatGeneratedAtoms.find((a) => a.folder === activeAtomFolder) ?? null : null),
    [activeAtomFolder, flatGeneratedAtoms],
  );

  const nextUnlockedAtom = useMemo(() => {
    if (!activeAtom) return null;
    const idx = flatGeneratedAtoms.findIndex((a) => a.folder === activeAtom.folder);
    if (idx < 0 || idx >= flatGeneratedAtoms.length - 1) return null;
    const candidate = flatGeneratedAtoms[idx + 1]!;
    return candidate.gate !== "locked" ? candidate : null;
  }, [activeAtom, flatGeneratedAtoms]);

  const toTarget = (t: PlanTopicDisplay): AtomicTopicPromptTarget => ({
    space,
    area: t.area,
    phaseOrder: t.phaseOrder,
    phaseTitle: t.phaseTitle,
    atomOrder: t.atomOrder,
    title: t.title,
    prerequisites: t.prerequisites,
    language: t.language,
  });

  const openSinglePrompt = (t: PlanTopicDisplay) => {
    const prompt = buildAtomicGenerationPrompt([toTarget(t)]);
    setPromptModal({ open: true, title: `Generate Atomic Topic: ${t.title}`, prompt });
  };

  const toggleSelectMissing = (t: PlanTopicDisplay) => {
    setSelectedMissing((prev) => {
      const next = { ...prev };
      if (next[t.key]) delete next[t.key];
      else next[t.key] = toTarget(t);
      return next;
    });
  };

  const selectAllMissingInPhase = (phase: PlanPhaseDisplay) => {
    const missing = phase.topics.filter((t) => !t.generatedAtom);
    setSelectedMissing((prev) => {
      const next = { ...prev };
      const allSelected = missing.every((t) => Boolean(next[t.key]));
      for (const t of missing) {
        if (allSelected) delete next[t.key];
        else next[t.key] = toTarget(t);
      }
      return next;
    });
  };

  const selectedTargets = Object.values(selectedMissing);

  const openBatchPrompt = () => {
    if (selectedTargets.length === 0) return;
    const prompt = buildAtomicGenerationPrompt(selectedTargets);
    setPromptModal({
      open: true,
      title: `Generate ${selectedTargets.length} Selected Atomic Topic${selectedTargets.length === 1 ? "" : "s"}`,
      prompt,
    });
  };

  const copyPromptNow = async () => {
    await copyText(promptModal.prompt);
    toast("info", "Atomic generation prompt copied to clipboard.");
  };

  if (activeAtom) {
    return (
      <AtomicLessonView
        atom={activeAtom}
        onBack={() => {
          setActiveAtomFolder(null);
          void reload();
        }}
        onProgressChanged={() => void reload()}
        onNextAtom={nextUnlockedAtom ? () => setActiveAtomFolder(nextUnlockedAtom.folder) : undefined}
      />
    );
  }

  return (
    <div className="flex min-h-0 flex-1 flex-col overflow-y-auto bg-surface px-6 py-5" data-testid="atomic-mentor-home">
      <div className="mx-auto flex w-full max-w-5xl flex-col gap-5">
        {/* Header */}
        <header className="flex flex-wrap items-start justify-between gap-3 border-b border-line pb-4">
          <div>
            <div className="flex items-center gap-2 font-mono text-[11px] font-bold uppercase tracking-wider text-accent-text">
              <Sparkles size={14} aria-hidden /> Atomic Learning · Unified Plan & Practice (100/100 Mastery)
            </div>
            <h1 className="mt-1 text-[22px] font-bold text-text">
              {navSelection === "atomic:all"
                ? "All Routes & Areas"
                : areaDisplays[0]?.area || "Atomic Learning Tracks"}
            </h1>
            <p className="mt-0.5 text-[13px] text-dim">
              All topics appear here even before generation. Click an unlocked Atom to start learning (100/100 required), or click/select missing topics to generate their English Atomic prompt.
            </p>
          </div>
          <div className="flex flex-wrap gap-2">
            <button
              type="button"
              onClick={() => void reload()}
              className="inline-flex items-center gap-1.5 rounded-xl border border-line px-3 py-2 text-[12.5px] font-semibold text-dim hover:bg-hover hover:text-text"
            >
              <RefreshCw size={13} aria-hidden /> Refresh
            </button>
            <button
              type="button"
              onClick={() => setDialog({ open: true, tab: "phase", area: areaDisplays[0]?.area || "2.1 Python" })}
              className="inline-flex items-center gap-1.5 rounded-xl border border-line-strong px-3.5 py-2 text-[12.5px] font-semibold text-text hover:bg-hover"
            >
              <Layers size={14} aria-hidden /> New Phase
            </button>
            <button
              type="button"
              onClick={() => setDialog({ open: true, tab: "atom", area: areaDisplays[0]?.area || "2.1 Python" })}
              className="inline-flex items-center gap-1.5 rounded-xl bg-accent px-4 py-2 text-[12.5px] font-semibold text-white hover:bg-accent-strong"
            >
              <Plus size={14} aria-hidden /> Add Atomic Topic
            </button>
          </div>
        </header>

        {/* Batch selection action bar */}
        {selectedTargets.length > 0 && (
          <div
            data-testid="atomic-batch-bar"
            className="sticky top-0 z-20 flex flex-wrap items-center justify-between gap-3 rounded-xl border border-accent/50 bg-accent-soft px-4 py-2.5 shadow-sm"
          >
            <span className="text-[13px] font-semibold text-accent-text">
              {selectedTargets.length} missing topic{selectedTargets.length === 1 ? "" : "s"} selected for Atomic generation
            </span>
            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={() => setSelectedMissing({})}
                className="rounded-lg border border-line bg-card px-3 py-1.5 text-[12px] font-semibold text-dim hover:text-text"
              >
                Clear
              </button>
              <button
                type="button"
                onClick={openBatchPrompt}
                className="inline-flex items-center gap-1.5 rounded-lg bg-accent px-3.5 py-1.5 text-[12.5px] font-semibold text-white hover:bg-accent-strong"
              >
                <Wand2 size={13} aria-hidden /> Generate Batch Prompt ({selectedTargets.length})
              </button>
            </div>
          </div>
        )}

        {error && (
          <div className="rounded-xl border border-danger/40 bg-danger/10 px-4 py-3 text-[13px] text-danger">
            {error}
          </div>
        )}

        {/* Active Unresolved Errors Strip */}
        {data && data.unresolvedErrors.length > 0 && (
          <section className="rounded-2xl border border-warn/35 bg-warn/10 p-4" data-testid="atomic-error-strip">
            <div className="flex items-center justify-between gap-2">
              <h2 className="flex items-center gap-2 text-[13.5px] font-bold text-warn">
                <AlertCircle size={15} aria-hidden /> Active Unresolved Errors ({data.unresolvedErrors.length})
              </h2>
              <span className="font-mono text-[11px] text-dim">Synced with .notevault/estudio/errores/</span>
            </div>
            <ul className="mt-2.5 grid grid-cols-1 gap-2 sm:grid-cols-2">
              {data.unresolvedErrors.slice(0, 4).map((err) => (
                <li key={err.id} className="rounded-xl border border-line bg-card px-3 py-2 text-[12.5px]">
                  <div className="flex items-center justify-between gap-2">
                    <span className="font-mono text-[10.5px] font-bold uppercase text-danger">
                      {err.category} {err.repeatCount > 1 ? `· x${err.repeatCount}` : ""}
                    </span>
                    {err.anchor && <span className="truncate text-[11px] text-faint">{err.anchor}</span>}
                  </div>
                  <p className="mt-0.5 line-clamp-2 text-dim">{err.description}</p>
                </li>
              ))}
            </ul>
          </section>
        )}

        {loading && !data && <p className="text-[13.5px] text-dim">Loading Atomic Learning routes...</p>}

        {/* Areas & Phases */}
        {areaDisplays.map((areaBlock) => (
          <div key={areaBlock.id} className="flex flex-col gap-4" data-testid="atomic-area-section">
            <div className="flex flex-wrap items-center justify-between gap-2 border-b border-line pb-2">
              <div>
                <h2 className="text-[18px] font-bold text-text">{areaBlock.area}</h2>
                {areaBlock.objective && <p className="text-[12.5px] text-dim">{areaBlock.objective}</p>}
              </div>
              <div className="flex items-center gap-2 font-mono text-[11.5px]">
                <span className="rounded-full border border-mint/40 bg-mint/10 px-2.5 py-0.5 text-mint">
                  {areaBlock.masteredCount} mastered
                </span>
                <span className="rounded-full border border-line bg-card px-2.5 py-0.5 text-dim">
                  {areaBlock.generatedCount}/{areaBlock.totalCount} generated
                </span>
                {navSelection === "atomic:all" && onSelectNav && !areaBlock.id.startsWith("atomic-extra:") && (
                  <button
                    type="button"
                    onClick={() => onSelectNav(`atomic:area:${areaBlock.id}`)}
                    className="rounded-lg border border-line px-2.5 py-1 text-[11.5px] font-semibold text-accent-text hover:bg-hover"
                  >
                    Focus Area
                  </button>
                )}
              </div>
            </div>

            {areaBlock.phases.map((phase) => {
              const generatedTopics = phase.topics.filter((t) => Boolean(t.generatedAtom));
              const missingTopics = phase.topics.filter((t) => !t.generatedAtom);
              const allMastered = generatedTopics.length > 0 && missingTopics.length === 0 && generatedTopics.every((t) => t.generatedAtom?.gate === "mastered");
              const anyUnlocked = generatedTopics.some((t) => t.generatedAtom?.gate === "unlocked");
              const allLocked = generatedTopics.length > 0 && generatedTopics.every((t) => t.generatedAtom?.gate === "locked");
              const phaseGate = allMastered ? "mastered" : allLocked && missingTopics.length === 0 ? "locked" : "unlocked";
              const allMissingSelected = missingTopics.length > 0 && missingTopics.every((t) => Boolean(selectedMissing[t.key]));

              return (
                <section
                  key={phase.key}
                  data-testid="atomic-phase-card"
                  data-gate={phaseGate}
                  className={cn(
                    "rounded-2xl border p-4",
                    allMastered
                      ? "border-mint/40 bg-card"
                      : allLocked && missingTopics.length === 0
                        ? "border-line bg-panel/60 opacity-80"
                        : anyUnlocked
                          ? "border-accent/40 bg-card"
                          : "border-line bg-card",
                  )}
                >
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="flex items-center gap-2.5">
                      <span
                        className={cn(
                          "grid h-8 w-8 place-items-center rounded-xl font-mono text-[12px] font-bold",
                          allMastered
                            ? "bg-mint/15 text-mint"
                            : allLocked && missingTopics.length === 0
                              ? "bg-panel text-faint"
                              : "bg-accent-soft text-accent-text",
                        )}
                      >
                        {allMastered ? <Trophy size={15} /> : allLocked && missingTopics.length === 0 ? <Lock size={14} /> : `P${phase.order}`}
                      </span>
                      <div>
                        <p className="font-mono text-[10.5px] uppercase tracking-wider text-faint">
                          Phase {String(phase.order).padStart(2, "0")} · {generatedTopics.length}/{phase.topics.length} generated
                        </p>
                        <h3 className="text-[15.5px] font-bold text-text">{phase.title}</h3>
                      </div>
                    </div>

                    {missingTopics.length > 0 && (
                      <button
                        type="button"
                        onClick={() => selectAllMissingInPhase(phase)}
                        className="inline-flex items-center gap-1.5 rounded-lg border border-line px-2.5 py-1 text-[11.5px] font-semibold text-dim hover:bg-hover hover:text-text"
                      >
                        {allMissingSelected ? <CheckSquare size={13} /> : <Square size={13} />}
                        {allMissingSelected ? "Unselect missing" : `Select ${missingTopics.length} missing`}
                      </button>
                    )}
                  </div>

                  <ol className="mt-3 grid grid-cols-1 gap-2.5 md:grid-cols-2">
                    {phase.topics.map((t) => {
                      const atom = t.generatedAtom;
                      if (atom) {
                        const locked = atom.gate === "locked";
                        const mastered = atom.gate === "mastered";
                        return (
                          <li
                            key={t.key}
                            data-testid="atomic-unit-card"
                            data-gate={atom.gate}
                            className={cn(
                              "flex flex-col justify-between gap-2.5 rounded-xl border p-3.5",
                              mastered
                                ? "border-mint/35 bg-mint/5"
                                : locked
                                  ? "border-line bg-panel/70"
                                  : "border-line-strong bg-panel",
                            )}
                          >
                            <div>
                              <div className="flex items-center justify-between gap-2">
                                <span className="font-mono text-[10.5px] uppercase tracking-wider text-faint">
                                  Atom {String(atom.order).padStart(2, "0")} · {atom.language}
                                </span>
                                {mastered ? (
                                  <span className="inline-flex items-center gap-1 font-mono text-[10.5px] font-bold text-mint">
                                    <CheckCircle2 size={12} /> 100/100
                                  </span>
                                ) : locked ? (
                                  <span className="inline-flex items-center gap-1 font-mono text-[10.5px] text-faint">
                                    <Lock size={11} /> Locked
                                  </span>
                                ) : (
                                  <span className="font-mono text-[10.5px] font-semibold text-accent-text">
                                    {atom.masteredCount}/{atom.totalExercises} at 100/100
                                  </span>
                                )}
                              </div>
                              <h4 className="mt-1 text-[14px] font-bold text-text">{atom.title}</h4>
                              <p className="mt-0.5 line-clamp-2 text-[12px] text-dim">{atom.concept}</p>
                            </div>

                            <div className="flex items-center justify-between gap-2 border-t border-line pt-2">
                              <span className="font-mono text-[11px] text-faint">
                                {atom.totalExercises} exercise{atom.totalExercises === 1 ? "" : "s"}
                              </span>
                              <div className="flex items-center gap-1.5">
                                <button
                                  type="button"
                                  onClick={() => setDialog({ open: true, tab: "exercise", area: atom.area, atomFolder: atom.folder })}
                                  className="rounded-lg border border-line px-2 py-1 text-[11px] font-semibold text-dim hover:bg-hover hover:text-text"
                                >
                                  + Exercise
                                </button>
                                <button
                                  type="button"
                                  disabled={locked}
                                  onClick={() => setActiveAtomFolder(atom.folder)}
                                  className={cn(
                                    "inline-flex items-center gap-1 rounded-lg px-3 py-1 text-[12px] font-semibold transition-colors",
                                    locked
                                      ? "cursor-not-allowed border border-line text-faint opacity-50"
                                      : mastered
                                        ? "border border-mint/40 bg-mint/15 text-mint hover:bg-mint/25"
                                        : "bg-accent text-white hover:bg-accent-strong",
                                  )}
                                >
                                  <Play size={12} aria-hidden /> {mastered ? "Review" : locked ? "Locked" : "Start Lesson"}
                                </button>
                              </div>
                            </div>
                          </li>
                        );
                      }

                      // Ungenerated topic — clickable for single prompt OR multi-selectable for batch prompt!
                      const checked = Boolean(selectedMissing[t.key]);
                      return (
                        <li
                          key={t.key}
                          data-testid="atomic-missing-card"
                          className={cn(
                            "flex items-center justify-between gap-2.5 rounded-xl border border-dashed px-3.5 py-2.5 transition-colors",
                            checked ? "border-accent bg-accent-soft/40" : "border-line-strong bg-panel/40 hover:border-accent/60",
                          )}
                        >
                          <button
                            type="button"
                            aria-label={`Select ${t.title} for batch generation`}
                            onClick={() => toggleSelectMissing(t)}
                            className="flex-none text-dim hover:text-accent-text"
                          >
                            {checked ? <CheckSquare size={16} className="text-accent-text" /> : <Square size={16} />}
                          </button>

                          <button
                            type="button"
                            onClick={() => openSinglePrompt(t)}
                            className="min-w-0 flex-1 text-left"
                            title="Click to get the Atomic Learning generation prompt for this topic"
                          >
                            <div className="flex items-center gap-1.5 font-mono text-[10px] uppercase tracking-wider text-faint">
                              <span>Not generated yet</span>
                              <span>·</span>
                              <span>{t.language}</span>
                            </div>
                            <div className="truncate text-[13.5px] font-semibold text-text">{t.title}</div>
                          </button>

                          <button
                            type="button"
                            onClick={() => openSinglePrompt(t)}
                            className="inline-flex flex-none items-center gap-1 rounded-lg border border-line bg-card px-2.5 py-1 text-[11.5px] font-semibold text-accent-text hover:border-accent hover:bg-accent-soft"
                          >
                            <Wand2 size={12} aria-hidden /> Prompt
                          </button>
                        </li>
                      );
                    })}
                  </ol>
                </section>
              );
            })}
          </div>
        ))}
      </div>

      {/* Atomic Generation Prompt Modal (Single or Batch) */}
      {promptModal.open && (
        <Modal title={promptModal.title} onClose={() => setPromptModal((m) => ({ ...m, open: false }))} width={720}>
          <div className="flex flex-col gap-3">
            <p className="text-[12.5px] text-dim">
              Copy and paste this prompt into Antigravity (or any AI coding agent with vault access). It follows <code className="font-mono text-text">atomic_skill.md</code> and <code className="font-mono text-text">atomic_practice_skill.md</code> and writes strictly inside <code className="font-mono text-text">{space}/_atomic/</code>.
            </p>
            <textarea
              readOnly
              value={promptModal.prompt}
              rows={16}
              data-testid="atomic-prompt-textarea"
              className="w-full rounded-xl border border-line bg-panel p-3.5 font-mono text-[12px] text-text focus:outline-none"
            />
            <div className="flex justify-end gap-2 border-t border-line pt-3">
              <GhostButton onClick={() => setPromptModal((m) => ({ ...m, open: false }))}>Close</GhostButton>
              <PrimaryButton onClick={() => void copyPromptNow()}>
                <Copy size={13} aria-hidden /> Copy Prompt
              </PrimaryButton>
            </div>
          </div>
        </Modal>
      )}

      <AddAtomicTopicDialog
        open={dialog.open}
        initialTab={dialog.tab}
        areas={data?.areas ?? []}
        defaultSpace={space}
        defaultArea={dialog.area || areaDisplays[0]?.area || "2.1 Python"}
        defaultPhaseFolder={dialog.phaseFolder || data?.areas[0]?.phases[0]?.folder || ""}
        defaultAtomFolder={dialog.atomFolder || flatGeneratedAtoms[0]?.folder || ""}
        onClose={() => setDialog((d) => ({ ...d, open: false }))}
        onCreated={() => void reload()}
      />
    </div>
  );
}
