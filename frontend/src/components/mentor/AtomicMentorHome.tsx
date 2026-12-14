/**
 * Unified Atomic Mentor Screen (System 3 — Planning + Execution in ONE interface).
 * - Separates ALL topics, progress bars, errors, and corrections cleanly by Phase (max 8 topics per Phase).
 * - Clean Exercism-inspired 2-column cards inside each Phase group: NO icons, just Title + status badge,
 *   divider, short description, and a conditional `Generate` button that appears ONLY when not generated.
 * - Supports clicking any missing topic for a single English prompt or multi-selecting for batch prompts.
 */

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { api } from "../../lib/bridge";
import { copyText } from "../../lib/clipboard";
import type { AtomicAutoEngineStatus, AtomicAutoJob, AtomicScanResult, AtomicUnit } from "../../lib/atomicTypes";
import {
  buildPhasedAtomicAreas,
  type AtomicPhaseGroup,
  type PhaseTopicItem,
} from "../../lib/atomicPhases";
import { buildAtomicGenerationPrompt, type AtomicTopicPromptTarget } from "../../lib/atomicPrompt";
import type { MentorPlan } from "../../lib/types";
import { useApp } from "../../store/app";
import { Modal, PrimaryButton, GhostButton } from "../common/forms";
import { cn } from "../ui";
import { AtomicLessonView } from "../practice/AtomicLessonView";
import { AddAtomicTopicDialog, type AddAtomicTab } from "./AddAtomicTopicDialog";

type TopicFilter = "all" | "mastered" | "in_progress" | "ungenerated" | "locked";

function topicStatus(t: PhaseTopicItem): Exclude<TopicFilter, "all"> {
  if (!t.generatedAtom) return "ungenerated";
  if (t.generatedAtom.gate === "mastered") return "mastered";
  if (t.generatedAtom.gate === "locked") return "locked";
  return "in_progress";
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
  const [filter, setFilter] = useState<TopicFilter>("all");
  const [activeAtomFolder, setActiveAtomFolder] = useState<string | null>(null);
  const [selectedMissing, setSelectedMissing] = useState<Record<string, AtomicTopicPromptTarget>>({});
  const [engine, setEngine] = useState<AtomicAutoEngineStatus>({ ready: false, reason: "", label: "" });
  const [autoJob, setAutoJob] = useState<AtomicAutoJob | null>(null);
  const lastCreatedCountRef = useRef(0);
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

  useEffect(() => {
    let alive = true;
    const check = api.atomicAutoEngine;
    if (typeof check !== "function") return;
    void check()
      .then((res) => {
        if (alive && res) setEngine(res);
      })
      .catch(() => {
        // leave engine unready; Copy Prompt fallback remains available
      });
    return () => {
      alive = false;
    };
  }, []);

  // Poll running in-app automated generation job and live-reload vault as atoms finish
  useEffect(() => {
    if (!autoJob || autoJob.done) return;
    let alive = true;
    const timer = window.setInterval(() => {
      void api
        .atomicAutoStatus(autoJob.id)
        .then((next) => {
          if (!alive) return;
          setAutoJob(next);
          if (next.created.length > lastCreatedCountRef.current) {
            lastCreatedCountRef.current = next.created.length;
            void reload();
          }
          if (next.done) {
            void reload();
            if (next.created.length > 0 && next.failed.length === 0 && !next.cancelled) {
              toast("info", `Generated ${next.created.length} atomic topic${next.created.length === 1 ? "" : "s"}.`);
            } else if (next.error) {
              toast("error", next.error);
            } else if (next.failed.length > 0) {
              toast("error", `Generated ${next.created.length}, failed ${next.failed.length}: ${next.failed[0]?.reason ?? ""}`);
            } else if (next.cancelled) {
              toast("info", "Atomic generation cancelled.");
            }
          }
        })
        .catch(() => {
          if (alive) setAutoJob((prev) => (prev ? { ...prev, done: true } : null));
        });
    }, 650);
    return () => {
      alive = false;
      window.clearInterval(timer);
    };
  }, [autoJob, reload, toast]);

  const areaSections = useMemo(
    () => buildPhasedAtomicAreas(plan, data, navSelection),
    [plan, data, navSelection],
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

  const counts = useMemo(() => {
    const c = { all: 0, mastered: 0, in_progress: 0, ungenerated: 0, locked: 0 };
    for (const area of areaSections) {
      for (const p of area.phases) {
        for (const t of p.topics) {
          c.all += 1;
          c[topicStatus(t)] += 1;
        }
      }
    }
    return c;
  }, [areaSections]);

  const toTarget = (t: PhaseTopicItem): AtomicTopicPromptTarget => ({
    space,
    area: t.area,
    phaseOrder: t.phaseOrder,
    phaseTitle: t.phaseTitle,
    atomOrder: t.atomOrder,
    title: t.title,
    prerequisites: t.prerequisites,
    language: t.language,
  });

  const startAutoGeneration = async (targets: AtomicTopicPromptTarget[]) => {
    if (targets.length === 0) return;
    if (!engine.ready) {
      const prompt = buildAtomicGenerationPrompt(targets);
      setPromptModal({
        open: true,
        title:
          targets.length === 1
            ? `Generate Atomic Topic: ${targets[0]!.title}`
            : `Generate ${targets.length} Selected Atomic Topics`,
        prompt,
      });
      return;
    }
    try {
      lastCreatedCountRef.current = 0;
      const started = await api.atomicAutoStart({ targets });
      setSelectedMissing({});
      setAutoJob({
        id: started.jobId,
        total: started.total,
        finished: 0,
        current: targets[0]?.title ?? "",
        done: false,
        cancelled: false,
        error: "",
        log: [],
        created: [],
        failed: [],
        skipped: 0,
      });
    } catch (e) {
      toast("error", (e as Error).message || "Could not start automated Atomic generation.");
    }
  };

  const handleGenerateSingle = (t: PhaseTopicItem) => {
    void startAutoGeneration([toTarget(t)]);
  };

  const toggleSelectMissing = (t: PhaseTopicItem) => {
    setSelectedMissing((prev) => {
      const next = { ...prev };
      if (next[t.key]) delete next[t.key];
      else next[t.key] = toTarget(t);
      return next;
    });
  };

  const selectAllMissingInPhase = (phase: AtomicPhaseGroup) => {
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

  const cancelAutoJob = async () => {
    if (!autoJob || autoJob.done) return;
    await api.atomicAutoCancel(autoJob.id);
  };

  const isAutoGenerating = Boolean(autoJob && !autoJob.done);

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
            <p className="font-mono text-[11px] font-bold uppercase tracking-wider text-accent-text">
              Atomic Learning · 100/100 Mastery Per Phase
            </p>
            <h1 className="mt-1 text-[22px] font-bold text-text">
              {navSelection === "atomic:all"
                ? "All Areas & Phases"
                : areaSections[0]?.area || "Atomic Learning"}
            </h1>
            <p className="mt-0.5 text-[13px] text-dim">
              Topics, progress bars, errors, and corrections are separated by Phase. Master every exercise at 100/100 to unlock the next Atom and Phase.
            </p>
          </div>
          <div className="flex flex-wrap gap-2">
            <button
              type="button"
              onClick={() => void reload()}
              className="rounded-xl border border-line px-3 py-2 text-[12.5px] font-semibold text-dim hover:bg-hover hover:text-text"
            >
              Refresh
            </button>
            <button
              type="button"
              onClick={() => setDialog({ open: true, tab: "phase", area: areaSections[0]?.area || "2.1 Python" })}
              className="rounded-xl border border-line-strong px-3.5 py-2 text-[12.5px] font-semibold text-text hover:bg-hover"
            >
              New Phase
            </button>
            <button
              type="button"
              onClick={() => setDialog({ open: true, tab: "atom", area: areaSections[0]?.area || "2.1 Python" })}
              className="rounded-xl bg-accent px-4 py-2 text-[12.5px] font-semibold text-white hover:bg-accent-strong"
            >
              Add Atomic Topic
            </button>
          </div>
        </header>

        {/* Filter bar (Exercism-style status pills) */}
        <div className="flex flex-wrap items-center gap-2" role="tablist" aria-label="Filter topics by status">
          {([
            { id: "all", label: "All Topics", count: counts.all },
            { id: "mastered", label: "Completed (100/100)", count: counts.mastered },
            { id: "in_progress", label: "Available", count: counts.in_progress },
            { id: "ungenerated", label: "Not Generated", count: counts.ungenerated },
            { id: "locked", label: "Locked", count: counts.locked },
          ] as const).map((f) => (
            <button
              key={f.id}
              type="button"
              role="tab"
              aria-selected={filter === f.id}
              onClick={() => setFilter(f.id)}
              className={cn(
                "inline-flex items-center gap-2 rounded-full border px-3.5 py-1.5 text-[12.5px] font-semibold transition-colors",
                filter === f.id
                  ? "border-accent bg-accent-soft text-accent-text"
                  : "border-line bg-card text-dim hover:bg-hover hover:text-text",
              )}
            >
              <span>{f.label}</span>
              <span className="font-mono text-[11px] opacity-80">{f.count}</span>
            </button>
          ))}
        </div>

        {/* Live in-app automated generation progress banner */}
        {autoJob && (
          <div
            data-testid="atomic-auto-banner"
            className="flex flex-col gap-2 rounded-xl border border-accent/40 bg-card px-4 py-3 shadow-sm"
          >
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="min-w-0">
                <p className="font-mono text-[11px] font-bold uppercase tracking-wider text-accent-text">
                  {autoJob.done
                    ? autoJob.cancelled
                      ? "Generation Cancelled"
                      : autoJob.error || autoJob.failed.length > 0
                        ? "Generation Completed with Issues"
                        : "Generation Complete"
                    : `Auto-Generating (${autoJob.finished}/${autoJob.total})${engine.label ? ` · ${engine.label}` : ""}`}
                </p>
                <p className="truncate text-[13px] text-text">
                  {autoJob.done
                    ? `Created ${autoJob.created.length} topic${autoJob.created.length === 1 ? "" : "s"}${autoJob.skipped ? `, skipped ${autoJob.skipped}` : ""}${autoJob.failed.length ? `, failed ${autoJob.failed.length}` : ""}.`
                    : autoJob.current
                      ? `Generating "${autoJob.current}"...`
                      : "Preparing generation..."}
                </p>
              </div>
              <div className="flex items-center gap-2">
                {!autoJob.done ? (
                  <button
                    type="button"
                    onClick={() => void cancelAutoJob()}
                    className="rounded-lg border border-line px-3 py-1.5 text-[12px] font-semibold text-dim hover:bg-hover hover:text-text"
                  >
                    Cancel
                  </button>
                ) : (
                  <button
                    type="button"
                    onClick={() => setAutoJob(null)}
                    className="rounded-lg border border-line px-3 py-1.5 text-[12px] font-semibold text-dim hover:bg-hover hover:text-text"
                  >
                    Dismiss
                  </button>
                )}
              </div>
            </div>
            <div className="h-1.5 w-full overflow-hidden rounded-full bg-panel">
              <div
                className={cn(
                  "h-full rounded-full transition-all duration-300",
                  autoJob.done && autoJob.failed.length === 0 && !autoJob.error ? "bg-mint" : "bg-accent",
                )}
                style={{ width: `${autoJob.total > 0 ? Math.round((autoJob.finished / autoJob.total) * 100) : 0}%` }}
              />
            </div>
            {autoJob.failed.length > 0 && (
              <p className="text-[12px] text-danger">
                Failed: {autoJob.failed.map((f) => `${f.title} (${f.reason})`).join(" · ")}
              </p>
            )}
          </div>
        )}

        {/* Batch selection action bar */}
        {selectedTargets.length > 0 && (
          <div
            data-testid="atomic-batch-bar"
            className="sticky top-0 z-20 flex flex-wrap items-center justify-between gap-3 rounded-xl border border-accent/50 bg-accent-soft px-4 py-2.5 shadow-sm"
          >
            <span className="text-[13px] font-semibold text-accent-text">
              {selectedTargets.length} missing topic{selectedTargets.length === 1 ? "" : "s"} selected
            </span>
            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={() => setSelectedMissing({})}
                className="rounded-lg border border-line bg-card px-3 py-1.5 text-[12px] font-semibold text-dim hover:text-text"
              >
                Clear
              </button>
              {engine.ready && (
                <button
                  type="button"
                  onClick={openBatchPrompt}
                  className="rounded-lg border border-line bg-card px-3 py-1.5 text-[12px] font-semibold text-dim hover:text-text"
                >
                  Copy Prompt
                </button>
              )}
              <button
                type="button"
                disabled={isAutoGenerating}
                onClick={() => void startAutoGeneration(selectedTargets)}
                className="rounded-lg bg-accent px-3.5 py-1.5 text-[12.5px] font-semibold text-white hover:bg-accent-strong disabled:opacity-50"
              >
                {engine.ready
                  ? `Generate Selected (${selectedTargets.length})`
                  : `Generate Batch Prompt (${selectedTargets.length})`}
              </button>
            </div>
          </div>
        )}

        {error && (
          <div className="rounded-xl border border-danger/40 bg-danger/10 px-4 py-3 text-[13px] text-danger">
            {error}
          </div>
        )}

        {loading && !data && <p className="text-[13.5px] text-dim">Loading Atomic Learning phases...</p>}

        {/* Areas -> Phases -> Clean Node Cards */}
        {areaSections.map((areaBlock) => (
          <div key={areaBlock.id} className="flex flex-col gap-5" data-testid="atomic-area-section">
            <div className="flex flex-wrap items-center justify-between gap-2 border-b border-line pb-2">
              <div>
                <h2 className="text-[18px] font-bold text-text">{areaBlock.area}</h2>
                {areaBlock.objective && <p className="text-[12.5px] text-dim">{areaBlock.objective}</p>}
              </div>
              <div className="flex items-center gap-2 font-mono text-[11.5px]">
                <span className="rounded-full border border-mint/40 bg-mint/10 px-2.5 py-0.5 text-mint">
                  {areaBlock.masteredCount}/{areaBlock.totalCount} mastered
                </span>
                <span className="rounded-full border border-line bg-card px-2.5 py-0.5 text-dim">
                  {areaBlock.phases.length} phase{areaBlock.phases.length === 1 ? "" : "s"}
                </span>
                {navSelection === "atomic:all" && onSelectNav && (
                  <button
                    type="button"
                    onClick={() => onSelectNav(`atomic:area:${areaBlock.id}`)}
                    className="rounded-lg border border-line px-2.5 py-1 text-[11.5px] font-semibold text-accent-text hover:bg-hover"
                  >
                    Open Area
                  </button>
                )}
              </div>
            </div>

            {areaBlock.phases.map((phase) => {
              const visibleTopics =
                filter === "all"
                  ? phase.topics
                  : phase.topics.filter((t) => topicStatus(t) === filter);
              if (visibleTopics.length === 0) return null;

              const missingInPhase = phase.topics.filter((t) => !t.generatedAtom);
              const allMissingSelected =
                missingInPhase.length > 0 && missingInPhase.every((t) => Boolean(selectedMissing[t.key]));

              return (
                <section
                  key={phase.key}
                  data-testid="atomic-phase-card"
                  data-gate={phase.gate}
                  className="flex flex-col gap-4 rounded-2xl border border-line bg-card p-5 shadow-sm"
                >
                  {/* Phase Header + Progress Bar */}
                  <div className="flex flex-col gap-2.5">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <div>
                        <p className="font-mono text-[10.5px] font-semibold uppercase tracking-wider text-faint">
                          Phase {String(phase.order).padStart(2, "0")} · {phase.masteredCount}/{phase.totalCount} mastered ({phase.progressPct}%)
                        </p>
                        <h3 className="text-[16.5px] font-bold text-text">{phase.title}</h3>
                      </div>

                      <div className="flex flex-wrap items-center gap-2">
                        <span
                          className={cn(
                            "rounded-full border px-2.5 py-0.5 font-mono text-[10.5px] font-semibold",
                            phase.gate === "mastered"
                              ? "border-mint/40 bg-mint/15 text-mint"
                              : phase.gate === "locked"
                                ? "border-line bg-panel text-faint"
                                : phase.gate === "ungenerated"
                                  ? "border-line bg-panel text-dim"
                                  : "border-accent/40 bg-accent-soft text-accent-text",
                          )}
                        >
                          {phase.gate === "mastered"
                            ? "Mastered 100/100"
                            : phase.gate === "locked"
                              ? "Locked"
                              : phase.gate === "ungenerated"
                                ? "Not Generated"
                                : "In Progress"}
                        </span>

                        {missingInPhase.length > 0 && (
                          <button
                            type="button"
                            onClick={() => selectAllMissingInPhase(phase)}
                            className="rounded-lg border border-line px-2.5 py-1 text-[11.5px] font-semibold text-dim hover:bg-hover hover:text-text"
                          >
                            {allMissingSelected ? "Unselect missing" : `Select ${missingInPhase.length} missing`}
                          </button>
                        )}
                      </div>
                    </div>

                    {/* Per-phase progress bar */}
                    <div
                      className="h-2 w-full overflow-hidden rounded-full bg-panel"
                      role="progressbar"
                      aria-label={`Phase ${phase.order} progress`}
                      aria-valuenow={phase.progressPct}
                      aria-valuemin={0}
                      aria-valuemax={100}
                      data-testid="atomic-phase-progress"
                    >
                      <div
                        className={cn(
                          "h-full rounded-full transition-all duration-300",
                          phase.gate === "mastered" ? "bg-mint" : "bg-accent",
                        )}
                        style={{ width: `${phase.progressPct}%` }}
                      />
                    </div>
                  </div>

                  {/* Per-Phase Errors & Corrections (isolated to THIS Phase) */}
                  {(phase.errors.length > 0 || phase.corrections.length > 0) && (
                    <div
                      data-testid="atomic-phase-telemetry"
                      className="grid grid-cols-1 gap-3 rounded-xl border border-line bg-panel/70 p-3.5 md:grid-cols-2"
                    >
                      {phase.errors.length > 0 && (
                        <div>
                          <p className="font-mono text-[10.5px] font-bold uppercase tracking-wider text-warn">
                            Phase Errors ({phase.errors.length})
                          </p>
                          <ul className="mt-1.5 flex flex-col gap-1.5">
                            {phase.errors.map((err) => (
                              <li key={err.id} className="rounded-lg border border-line bg-card px-2.5 py-1.5 text-[12px]">
                                <span className="font-mono text-[10.5px] font-bold uppercase text-danger">
                                  {err.category}{err.repeatCount > 1 ? ` · x${err.repeatCount}` : ""}
                                </span>
                                <p className="mt-0.5 text-dim">{err.description}</p>
                              </li>
                            ))}
                          </ul>
                        </div>
                      )}

                      {phase.corrections.length > 0 && (
                        <div>
                          <p className="font-mono text-[10.5px] font-bold uppercase tracking-wider text-accent-text">
                            Phase Corrections ({phase.corrections.length})
                          </p>
                          <ul className="mt-1.5 flex flex-col gap-1.5">
                            {phase.corrections.map((c) => (
                              <li key={c.noteId} className="flex items-center justify-between gap-2 rounded-lg border border-line bg-card px-2.5 py-1.5 text-[12px]">
                                <span className="truncate font-medium text-text">{c.exerciseTitle}</span>
                                <span className={cn("font-mono text-[11px] font-bold", c.mastered ? "text-mint" : "text-warn")}>
                                  {c.bestScore}/100 ({c.attempts}x)
                                </span>
                              </li>
                            ))}
                          </ul>
                        </div>
                      )}
                    </div>
                  )}

                  {/* Clean 2-column Node Card Grid (NO icons — Title + Divider + Description + Conditional Generate) */}
                  <ol className="grid grid-cols-1 gap-3 md:grid-cols-2">
                    {visibleTopics.map((t) => {
                      const atom = t.generatedAtom;

                      // GENERATED ATOM CARD (no Generate button!)
                      if (atom) {
                        const locked = atom.gate === "locked";
                        const mastered = atom.gate === "mastered";
                        return (
                          <li
                            key={t.key}
                            data-testid="atomic-unit-card"
                            data-gate={atom.gate}
                            className={cn(
                              "flex flex-col rounded-2xl border bg-panel transition-colors",
                              mastered
                                ? "border-mint/45"
                                : locked
                                  ? "border-line opacity-70"
                                  : "border-line-strong hover:border-accent",
                            )}
                          >
                            {/* Top half: Title + Status pill (NO icons) */}
                            <div className="flex items-start justify-between gap-2 px-4 py-3.5">
                              <h4 className="text-[15px] font-bold leading-snug text-text">{atom.title}</h4>
                              <span
                                className={cn(
                                  "shrink-0 rounded-full border px-2.5 py-0.5 font-mono text-[10.5px] font-semibold",
                                  mastered
                                    ? "border-mint/40 bg-mint/15 text-mint"
                                    : locked
                                      ? "border-line bg-card text-faint"
                                      : "border-accent/40 bg-accent-soft text-accent-text",
                                )}
                              >
                                {mastered ? "100/100" : locked ? "Locked" : `${atom.masteredCount}/${atom.totalExercises}`}
                              </span>
                            </div>

                            {/* Divider + Bottom half: Description + Start/Review */}
                            <div className="flex flex-1 flex-col justify-between gap-3 border-t border-line px-4 py-3">
                              <p className="line-clamp-2 text-[13px] leading-relaxed text-dim">{t.description}</p>
                              <div className="flex items-center justify-between gap-2">
                                <span className="font-mono text-[11px] text-faint">
                                  {atom.totalExercises} exercise{atom.totalExercises === 1 ? "" : "s"}
                                </span>
                                <button
                                  type="button"
                                  disabled={locked}
                                  onClick={() => setActiveAtomFolder(atom.folder)}
                                  className={cn(
                                    "rounded-lg px-3 py-1.5 text-[12px] font-semibold transition-colors",
                                    locked
                                      ? "cursor-not-allowed border border-line text-faint opacity-60"
                                      : mastered
                                        ? "border border-mint/40 bg-mint/15 text-mint hover:bg-mint/25"
                                        : "bg-accent text-white hover:bg-accent-strong",
                                  )}
                                >
                                  {mastered ? "Review Lesson" : locked ? "Locked" : "Start Lesson"}
                                </button>
                              </div>
                            </div>
                          </li>
                        );
                      }

                      // UNGENERATED TOPIC CARD (clean Title + Divider + Description + Generate button ONLY here)
                      const checked = Boolean(selectedMissing[t.key]);
                      return (
                        <li
                          key={t.key}
                          data-testid="atomic-missing-card"
                          className={cn(
                            "flex flex-col rounded-2xl border transition-colors",
                            checked
                              ? "border-accent bg-accent-soft/30"
                              : "border-line bg-panel/50 hover:border-accent/60",
                          )}
                        >
                          {/* Top half: Checkbox + Title + Status pill */}
                          <div className="flex items-start justify-between gap-2 px-4 py-3.5">
                            <label className="flex min-w-0 cursor-pointer items-start gap-2.5">
                              <input
                                type="checkbox"
                                checked={checked}
                                onChange={() => toggleSelectMissing(t)}
                                aria-label={`Select ${t.title} for batch generation`}
                                className="mt-1 h-4 w-4 rounded border-line-strong accent-accent"
                              />
                              <span className="text-[15px] font-bold leading-snug text-text">{t.title}</span>
                            </label>
                            <span className="shrink-0 rounded-full border border-line bg-card px-2.5 py-0.5 font-mono text-[10.5px] font-semibold text-faint">
                              Not generated
                            </span>
                          </div>

                          {/* Divider + Bottom half: Description + Generate button */}
                          <div className="flex flex-1 flex-col justify-between gap-3 border-t border-line px-4 py-3">
                            <p className="line-clamp-2 text-[13px] leading-relaxed text-dim">{t.description}</p>
                            <div className="flex items-center justify-end">
                              <button
                                type="button"
                                disabled={isAutoGenerating}
                                onClick={() => handleGenerateSingle(t)}
                                className="rounded-lg border border-accent/50 bg-accent-soft px-3 py-1.5 text-[12px] font-semibold text-accent-text hover:bg-accent hover:text-white disabled:cursor-not-allowed disabled:opacity-50"
                              >
                                {isAutoGenerating && autoJob?.current === t.title ? "Generating..." : "Generate"}
                              </button>
                            </div>
                          </div>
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

      {/* Atomic Generation Prompt Modal (Fallback when in-app AI is not configured or manual prompt requested) */}
      {promptModal.open && (
        <Modal title={promptModal.title} onClose={() => setPromptModal((m) => ({ ...m, open: false }))} width={720}>
          <div className="flex flex-col gap-3">
            {!engine.ready && engine.reason && (
              <div className="rounded-xl border border-warn/40 bg-warn/10 px-3.5 py-2.5 text-[12.5px] text-text">
                {engine.reason}
              </div>
            )}
            <p className="text-[12.5px] text-dim">
              Copy and paste this prompt into an AI coding agent with vault access, or configure an AI provider in Settings for one-click in-app generation. It follows <code className="font-mono text-text">atomic_skill.md</code> and <code className="font-mono text-text">atomic_practice_skill.md</code> and writes strictly inside <code className="font-mono text-text">{space}/_atomic/</code>.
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
                Copy Prompt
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
        defaultArea={dialog.area || areaSections[0]?.area || "2.1 Python"}
        defaultPhaseFolder={dialog.phaseFolder || data?.areas[0]?.phases[0]?.folder || ""}
        defaultAtomFolder={dialog.atomFolder || flatGeneratedAtoms[0]?.folder || ""}
        onClose={() => setDialog((d) => ({ ...d, open: false }))}
        onCreated={() => void reload()}
      />
    </div>
  );
}
