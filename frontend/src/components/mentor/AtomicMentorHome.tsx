/**
 * Unified Atomic Mentor Screen (System 3 — Planning + Execution in ONE interface).
 * Layout inspired by a visual vertical learning map + docked right inspector sidebar:
 * - Center Map Canvas (dot-grid background): Phases going vertically down, each with circular
 *   topic nodes connected along a path. Optional toggle in the right nav bar reveals all titles
 *   and descriptions right beside each circle.
 * - Docked Right Inspector Panel (NO popups for node details):
 *   1. Two progress bars at the top: Overall Area progress + Active Phase progress.
 *   2. Toggle button to show/hide all titles & descriptions on the map.
 *   3. Selected node inspector: Title, Description, What you will learn, and Start/Generate action.
 *   4. Per-Phase Errors & Corrections isolated to the active Phase.
 * - Zero-count filter pills (like Completed 0) are hidden automatically.
 */

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { api } from "../../lib/bridge";
import { copyText } from "../../lib/clipboard";
import type { AtomicAutoEngineStatus, AtomicAutoJob, AtomicScanResult, AtomicUnit } from "../../lib/atomicTypes";
import {
  buildPhasedAtomicAreas,
  type AtomicAreaSection,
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

function statusLabel(status: Exclude<TopicFilter, "all">): string {
  switch (status) {
    case "mastered":
      return "Mastered 100/100";
    case "in_progress":
      return "Available";
    case "locked":
      return "Locked";
    case "ungenerated":
      return "Not Generated";
  }
}

/** Smooth Duolingo-style winding S-curve horizontal offset for open-canvas circular nodes. */
function nodeOffsetPx(index: number, showAllLabels: boolean): number {
  if (showAllLabels) return 0;
  const curve = [0, 46, 74, 46, 0, -46, -74, -46];
  return curve[index % curve.length]!;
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
  const [localNavOverride, setLocalNavOverride] = useState<string | null>(null);
  const [showAllLabels, setShowAllLabels] = useState(false);
  const [selectedTopicKey, setSelectedTopicKey] = useState<string | null>(null);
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

  const effectiveNav = onSelectNav ? navSelection : (localNavOverride ?? navSelection);
  const selectNav = (id: string) => {
    if (onSelectNav) onSelectNav(id);
    else setLocalNavOverride(id);
  };

  const areaSections = useMemo(
    () => buildPhasedAtomicAreas(plan, data, effectiveNav),
    [plan, data, effectiveNav],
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

  // Flat index of all topics in the current view for selecting & inspecting in the right panel
  const flatContext = useMemo(() => {
    const list: Array<{ area: AtomicAreaSection; phase: AtomicPhaseGroup; topic: PhaseTopicItem }> = [];
    for (const area of areaSections) {
      for (const phase of area.phases) {
        for (const topic of phase.topics) {
          list.push({ area, phase, topic });
        }
      }
    }
    return list;
  }, [areaSections]);

  // Keep a valid selected node so the right inspector panel always shows real context
  useEffect(() => {
    if (flatContext.length === 0) {
      if (selectedTopicKey !== null) setSelectedTopicKey(null);
      return;
    }
    if (selectedTopicKey && flatContext.some((item) => item.topic.key === selectedTopicKey)) {
      return;
    }
    const preferred =
      flatContext.find((item) => topicStatus(item.topic) === "in_progress") ?? flatContext[0]!;
    setSelectedTopicKey(preferred.topic.key);
  }, [flatContext, selectedTopicKey]);

  const selectedEntry = useMemo(
    () =>
      (selectedTopicKey ? flatContext.find((item) => item.topic.key === selectedTopicKey) : null) ??
      flatContext[0] ??
      null,
    [flatContext, selectedTopicKey],
  );

  const counts = useMemo(() => {
    const c = { all: 0, mastered: 0, in_progress: 0, ungenerated: 0, locked: 0 };
    for (const item of flatContext) {
      c.all += 1;
      c[topicStatus(item.topic)] += 1;
    }
    return c;
  }, [flatContext]);

  // Hide zero-count status pills (e.g. hide "Completed (100/100) 0" when no topics are completed)
  const filterTabs = useMemo(() => {
    const allTabs: Array<{ id: TopicFilter; label: string; count: number }> = [
      { id: "all", label: "All Topics", count: counts.all },
      { id: "mastered", label: "Completed (100/100)", count: counts.mastered },
      { id: "in_progress", label: "Available", count: counts.in_progress },
      { id: "ungenerated", label: "Not Generated", count: counts.ungenerated },
      { id: "locked", label: "Locked", count: counts.locked },
    ];
    return allTabs.filter((t) => t.id === "all" || t.count > 0 || filter === t.id);
  }, [counts, filter]);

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

  const copyPromptNow = async () => {
    await copyText(promptModal.prompt);
    toast("info", "Atomic generation prompt copied to clipboard.");
  };

  const isAutoGenerating = Boolean(autoJob && !autoJob.done);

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

  // Right-panel progress calculations (Overall Area + Active Phase)
  const inspectedArea = selectedEntry?.area ?? areaSections[0] ?? null;
  const inspectedPhase = selectedEntry?.phase ?? inspectedArea?.phases[0] ?? null;
  const inspectedTopic = selectedEntry?.topic ?? null;
  const areaProgressPct =
    inspectedArea && inspectedArea.totalCount > 0
      ? Math.round((inspectedArea.masteredCount / inspectedArea.totalCount) * 100)
      : 0;
  const phaseProgressPct = inspectedPhase?.progressPct ?? 0;

  const hasVisibleTopics = areaSections.some((area) =>
    area.phases.some((phase) =>
      filter === "all" ? phase.topics.length > 0 : phase.topics.some((t) => topicStatus(t) === filter),
    ),
  );

  return (
    <div className="flex min-h-0 flex-1 overflow-hidden bg-surface" data-testid="atomic-mentor-home">
      {/* LEFT / CENTER: Vertical Circular Map Canvas */}
      <div
        className="flex min-h-0 flex-1 flex-col overflow-y-auto"
        style={{
          backgroundImage:
            "radial-gradient(color-mix(in srgb, var(--color-line-strong) 45%, transparent) 1px, transparent 1px)",
          backgroundSize: "20px 20px",
        }}
      >
        <div className="mx-auto flex w-full max-w-3xl flex-col gap-5 px-6 py-5">
          {/* Top Header */}
          <header className="flex flex-wrap items-start justify-between gap-3 rounded-2xl border border-line bg-card/95 px-5 py-4 shadow-sm backdrop-blur-sm">
            <div>
              <p className="font-mono text-[10.5px] font-bold uppercase tracking-wider text-accent-text">
                Atomic Learning Map · 100/100 Mastery Per Phase
              </p>
              <h1 className="mt-0.5 text-[20px] font-bold text-text">
                {effectiveNav === "atomic:all"
                  ? "All Areas · Main Path"
                  : inspectedArea?.activeTrackTitle
                    ? `${inspectedArea.area} · ${inspectedArea.activeTrackTitle}`
                    : inspectedArea?.area || "Atomic Learning"}
              </h1>
            </div>
            <div className="flex flex-wrap gap-2">
              <button
                type="button"
                onClick={() => void reload()}
                className="rounded-xl border border-line bg-panel px-3 py-1.5 text-[12px] font-semibold text-dim hover:bg-hover hover:text-text"
              >
                Refresh
              </button>
              <button
                type="button"
                onClick={() => setDialog({ open: true, tab: "phase", area: inspectedArea?.area || "2.1 Python" })}
                className="rounded-xl border border-line-strong bg-panel px-3 py-1.5 text-[12px] font-semibold text-text hover:bg-hover"
              >
                New Phase
              </button>
              <button
                type="button"
                onClick={() => setDialog({ open: true, tab: "atom", area: inspectedArea?.area || "2.1 Python" })}
                className="rounded-xl bg-accent px-3.5 py-1.5 text-[12px] font-semibold text-white hover:bg-accent-strong"
              >
                Add Topic
              </button>
            </div>
          </header>

          {/* Path Switcher: Main Path (All) + Individual Single Paths (e.g. Python, APIs, Security) */}
          {areaSections.length === 1 && areaSections[0]!.tracks.length > 1 && (
            <div
              data-testid="atomic-path-switcher"
              className="flex flex-wrap items-center gap-1.5 rounded-xl border border-line bg-card/90 px-3.5 py-2.5"
            >
              <span className="mr-1 font-mono text-[10.5px] font-bold uppercase tracking-wider text-faint">
                Paths:
              </span>
              <button
                type="button"
                onClick={() => selectNav(`atomic:area:${areaSections[0]!.id}`)}
                className={cn(
                  "rounded-lg border px-2.5 py-1 text-[12px] font-semibold transition-colors",
                  !areaSections[0]!.activeTrackId
                    ? "border-accent bg-accent text-white"
                    : "border-line bg-panel text-dim hover:bg-hover hover:text-text",
                )}
              >
                Main Path (All)
              </button>
              {areaSections[0]!.tracks.map((tr) => {
                const active = areaSections[0]!.activeTrackId === tr.id;
                return (
                  <button
                    key={tr.id}
                    type="button"
                    onClick={() => selectNav(`atomic:track:${areaSections[0]!.id}:${tr.id}`)}
                    className={cn(
                      "inline-flex items-center gap-1.5 rounded-lg border px-2.5 py-1 text-[12px] font-semibold transition-colors",
                      active
                        ? "border-accent bg-accent text-white"
                        : "border-line bg-panel text-dim hover:bg-hover hover:text-text",
                    )}
                  >
                    <span>{tr.title}</span>
                    <span className="font-mono text-[10.5px] opacity-80">{tr.totalCount}</span>
                  </button>
                );
              })}
            </div>
          )}

          {/* Compact Filter Pills (zero-count status pills are hidden automatically) */}
          <div className="flex flex-wrap items-center gap-2" role="tablist" aria-label="Filter topics by status">
            {filterTabs.map((f) => (
              <button
                key={f.id}
                type="button"
                role="tab"
                aria-selected={filter === f.id}
                onClick={() => setFilter(f.id)}
                className={cn(
                  "inline-flex items-center gap-2 rounded-full border px-3.5 py-1 text-[12px] font-semibold transition-colors",
                  filter === f.id
                    ? "border-accent bg-accent-soft text-accent-text"
                    : "border-line bg-card/90 text-dim hover:bg-hover hover:text-text",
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
              className="sticky top-2 z-20 flex flex-wrap items-center justify-between gap-3 rounded-xl border border-accent/50 bg-accent-soft px-4 py-2.5 shadow-sm"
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

          {loading && !data && <p className="text-[13.5px] text-dim">Loading Atomic Learning map...</p>}

          {!loading && !hasVisibleTopics && (
            <div className="rounded-2xl border border-line bg-card/90 p-8 text-center">
              <p className="text-[14px] font-semibold text-text">No topics match this filter yet.</p>
              <p className="mt-1 text-[12.5px] text-dim">
                Switch back to All Topics or master an available Atom at 100/100 to unlock progress.
              </p>
            </div>
          )}

          {/* VERTICAL MAP: Areas -> Phases -> Circular Nodes going down */}
          {areaSections.map((areaBlock) => (
            <div key={areaBlock.id} className="flex flex-col gap-6" data-testid="atomic-area-section">
              {areaSections.length > 1 && (
                <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-line bg-card/90 px-4 py-2.5">
                  <div>
                    <h2 className="text-[16px] font-bold text-text">{areaBlock.area}</h2>
                    {areaBlock.objective && <p className="text-[12px] text-dim">{areaBlock.objective}</p>}
                  </div>
                  <div className="flex items-center gap-2 font-mono text-[11px]">
                    <span className="rounded-full border border-line bg-panel px-2.5 py-0.5 text-dim">
                      {areaBlock.masteredCount}/{areaBlock.totalCount} mastered
                    </span>
                    {effectiveNav === "atomic:all" && (
                      <button
                        type="button"
                        onClick={() => selectNav(`atomic:area:${areaBlock.id}`)}
                        className="rounded-lg border border-line px-2.5 py-1 font-sans text-[11.5px] font-semibold text-accent-text hover:bg-hover"
                      >
                        Focus Area
                      </button>
                    )}
                  </div>
                </div>
              )}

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
                    className="flex flex-col items-center gap-6 py-2"
                  >
                    {/* Open Phase Divider Header (NO box around the circles) */}
                    <div className="flex w-full items-center gap-3">
                      <div className="h-px flex-1 bg-line-strong/70" />
                      <div className="flex flex-wrap items-center justify-center gap-2 text-center">
                        <span className="font-mono text-[11px] font-bold uppercase tracking-wider text-faint">
                          Phase {String(phase.order).padStart(2, "0")}
                        </span>
                        <span className="text-faint">·</span>
                        <h3 className="text-[14.5px] font-bold text-text">{phase.title}</h3>
                        {missingInPhase.length > 0 && (
                          <button
                            type="button"
                            onClick={() => selectAllMissingInPhase(phase)}
                            className="ml-1 rounded-full border border-line bg-card/80 px-2.5 py-0.5 text-[11px] font-semibold text-dim hover:bg-hover hover:text-text"
                          >
                            {allMissingSelected ? "Unselect missing" : `Select ${missingInPhase.length} missing`}
                          </button>
                        )}
                      </div>
                      <div className="h-px flex-1 bg-line-strong/70" />
                    </div>

                    {/* Open Winding Duolingo-Style Circular Nodes (NO box, NO stiff vertical sticks) */}
                    <ol className={cn("flex w-full flex-col items-center gap-6 py-2", showAllLabels && "items-stretch gap-3")}>
                      {visibleTopics.map((t, idx) => {
                        const status = topicStatus(t);
                        const isSelected = selectedEntry?.topic.key === t.key;
                        const checked = Boolean(selectedMissing[t.key]);
                        const numLabel = String(t.atomOrder).padStart(2, "0");
                        const offsetX = nodeOffsetPx(idx, showAllLabels);

                        return (
                          <li
                            key={t.key}
                            data-testid={t.generatedAtom ? "atomic-unit-card" : "atomic-missing-card"}
                            data-gate={t.generatedAtom?.gate ?? "ungenerated"}
                            className={cn(
                              "relative flex",
                              showAllLabels ? "w-full items-center" : "justify-center",
                            )}
                          >
                            <div
                              style={offsetX ? { transform: `translateX(${offsetX}px)` } : undefined}
                              className={cn(
                                "relative flex items-center gap-4 transition-transform duration-200",
                                showAllLabels ? "w-full px-1 py-1" : "flex-col justify-center",
                              )}
                            >
                              {/* Floating START callout pill above the active Available node */}
                              {status === "in_progress" && !showAllLabels && (
                                <div
                                  className="pointer-events-none relative mb-1.5 rounded-xl border border-line-strong bg-card px-3.5 py-1 font-mono text-[11px] font-extrabold uppercase tracking-wider text-accent-text shadow-sm"
                                >
                                  START
                                  <span
                                    aria-hidden="true"
                                    className="absolute -bottom-1.5 left-1/2 h-2.5 w-2.5 -translate-x-1/2 rotate-45 border-b border-r border-line-strong bg-card"
                                  />
                                </div>
                              )}

                              {/* Outer halo ring for active/selected node + 3D tactile circular button */}
                              <div
                                className={cn(
                                  "flex items-center justify-center rounded-full p-1.5 transition-all",
                                  status === "in_progress"
                                    ? "ring-4 ring-accent/35"
                                    : isSelected
                                      ? "ring-4 ring-accent/45"
                                      : "ring-0",
                                )}
                              >
                                <button
                                  type="button"
                                  data-testid="atomic-map-node"
                                  data-selected={isSelected ? "true" : "false"}
                                  title={`${t.title} — ${statusLabel(status)}`}
                                  aria-label={t.title}
                                  aria-pressed={isSelected}
                                  onClick={() => setSelectedTopicKey(t.key)}
                                  className={cn(
                                    "relative flex h-[64px] w-[64px] shrink-0 items-center justify-center rounded-full font-mono text-[15px] font-extrabold transition-all focus:outline-none active:translate-y-1",
                                    status === "mastered"
                                      ? "bg-mint text-white shadow-[0_6px_0_0_color-mix(in_srgb,var(--color-mint)_65%,black)] active:shadow-[0_2px_0_0_color-mix(in_srgb,var(--color-mint)_65%,black)]"
                                      : status === "in_progress"
                                        ? "bg-accent text-white shadow-[0_6px_0_0_color-mix(in_srgb,var(--color-accent)_65%,black)] active:shadow-[0_2px_0_0_color-mix(in_srgb,var(--color-accent)_65%,black)]"
                                        : status === "locked"
                                          ? "bg-panel text-faint border border-line-strong shadow-[0_6px_0_0_color-mix(in_srgb,var(--color-line-strong)_80%,black)] active:shadow-[0_2px_0_0_color-mix(in_srgb,var(--color-line-strong)_80%,black)]"
                                          : "bg-card text-dim border-2 border-dashed border-line-strong shadow-[0_6px_0_0_color-mix(in_srgb,var(--color-line-strong)_75%,black)] hover:border-accent hover:text-accent-text active:shadow-[0_2px_0_0_color-mix(in_srgb,var(--color-line-strong)_75%,black)]",
                                  )}
                                >
                                  <span>{status === "mastered" ? "100" : numLabel}</span>
                                </button>
                              </div>

                              {/* Expanded Title & Description (only visible when Right Nav toggle is active) */}
                              {showAllLabels && (
                                <div
                                  data-testid="atomic-node-label"
                                  onClick={() => setSelectedTopicKey(t.key)}
                                  className={cn(
                                    "flex min-w-0 flex-1 cursor-pointer flex-col rounded-xl border px-3.5 py-2.5 transition-colors",
                                    isSelected
                                      ? "border-accent bg-accent-soft/40"
                                      : "border-line bg-card/85 hover:border-accent/60",
                                  )}
                                >
                                  <div className="flex items-center justify-between gap-2">
                                    <span className="truncate text-[14px] font-bold text-text">{t.title}</span>
                                    <span className="shrink-0 font-mono text-[10.5px] font-semibold text-dim">
                                      {statusLabel(status)}
                                    </span>
                                  </div>
                                  <p className="mt-0.5 line-clamp-2 text-[12.5px] text-dim">{t.description}</p>
                                </div>
                              )}

                              {/* Optional batch checkbox when labels are active & topic is missing */}
                              {showAllLabels && !t.generatedAtom && (
                                <input
                                  type="checkbox"
                                  checked={checked}
                                  onChange={() => toggleSelectMissing(t)}
                                  aria-label={`Select ${t.title} for batch generation`}
                                  className="h-4 w-4 shrink-0 rounded border-line-strong accent-accent"
                                />
                              )}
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
      </div>

      {/* RIGHT SIDEBAR: Two Progress Bars + Map Labels Toggle + Selected Node Inspector + Phase Errors */}
      <aside
        data-testid="atomic-right-panel"
        className="flex w-[340px] shrink-0 flex-col gap-4 overflow-y-auto border-l border-line bg-card px-4 py-5"
      >
        {/* Right Panel Header + Toggle All Titles & Descriptions Button */}
        <div className="flex items-center justify-between gap-2 border-b border-line pb-3">
          <div>
            <p className="font-mono text-[10px] font-bold uppercase tracking-wider text-faint">
              Map Overview
            </p>
            <h2 className="text-[15px] font-bold text-text">
              {inspectedArea?.area || "Progress & Inspector"}
            </h2>
          </div>
          <button
            type="button"
            data-testid="atomic-toggle-labels"
            aria-pressed={showAllLabels}
            onClick={() => setShowAllLabels((v) => !v)}
            className={cn(
              "rounded-lg border px-2.5 py-1.5 text-[11.5px] font-semibold transition-colors",
              showAllLabels
                ? "border-accent bg-accent text-white"
                : "border-line-strong bg-panel text-text hover:bg-hover",
            )}
          >
            {showAllLabels ? "Hide Labels" : "Show All Labels"}
          </button>
        </div>

        {/* TWO PROGRESS BARS AT THE RIGHT: 1) Overall Area Progress, 2) Active Phase Progress */}
        <div className="flex flex-col gap-3 rounded-xl border border-line bg-panel/70 p-3.5">
          {/* Bar 1: Overall Area Progress (e.g. All Python) */}
          <div className="flex flex-col gap-1.5">
            <div className="flex items-center justify-between gap-2">
              <span className="truncate text-[12px] font-bold text-text">
                {inspectedArea
                  ? inspectedArea.activeTrackTitle
                    ? `${inspectedArea.activeTrackTitle} (Path)`
                    : `${inspectedArea.area} (Main Path)`
                  : "Overall Progress"}
              </span>
              <span className="shrink-0 font-mono text-[11px] font-semibold text-accent-text">
                {inspectedArea ? `${inspectedArea.masteredCount}/${inspectedArea.totalCount} · ${areaProgressPct}%` : "0/0 · 0%"}
              </span>
            </div>
            <div
              className="h-2 w-full overflow-hidden rounded-full bg-surface"
              role="progressbar"
              aria-label="Overall area progress"
              aria-valuenow={areaProgressPct}
              aria-valuemin={0}
              aria-valuemax={100}
              data-testid="atomic-area-progress"
            >
              <div
                className="h-full rounded-full bg-accent transition-all duration-300"
                style={{ width: `${areaProgressPct}%` }}
              />
            </div>
          </div>

          {/* Bar 2: Active Phase Progress */}
          <div className="flex flex-col gap-1.5 border-t border-line pt-3">
            <div className="flex items-center justify-between gap-2">
              <span className="truncate text-[12px] font-bold text-text">
                {inspectedPhase
                  ? `Phase ${String(inspectedPhase.order).padStart(2, "0")}: ${inspectedPhase.title}`
                  : "Phase Progress"}
              </span>
              <span className="shrink-0 font-mono text-[11px] font-semibold text-mint">
                {inspectedPhase ? `${inspectedPhase.masteredCount}/${inspectedPhase.totalCount} · ${phaseProgressPct}%` : "0/0 · 0%"}
              </span>
            </div>
            <div
              className="h-2 w-full overflow-hidden rounded-full bg-surface"
              role="progressbar"
              aria-label={inspectedPhase ? `Phase ${inspectedPhase.order} progress` : "Phase progress"}
              aria-valuenow={phaseProgressPct}
              aria-valuemin={0}
              aria-valuemax={100}
              data-testid="atomic-phase-progress"
            >
              <div
                className={cn(
                  "h-full rounded-full transition-all duration-300",
                  inspectedPhase?.gate === "mastered" ? "bg-mint" : "bg-accent",
                )}
                style={{ width: `${phaseProgressPct}%` }}
              />
            </div>
          </div>
        </div>

        {/* SELECTED NODE INSPECTOR (No popup — lives right here!) */}
        {inspectedTopic && inspectedPhase ? (
          <div
            data-testid="atomic-node-inspector"
            className="flex flex-col gap-3 rounded-xl border border-line-strong bg-panel p-4"
          >
            <div className="flex items-start justify-between gap-2">
              <div className="min-w-0">
                <p className="font-mono text-[10px] font-bold uppercase tracking-wider text-faint">
                  Phase {String(inspectedPhase.order).padStart(2, "0")} · Step {String(inspectedTopic.atomOrder).padStart(2, "0")}
                </p>
                <h3 className="mt-0.5 text-[16px] font-bold leading-snug text-text">
                  {inspectedTopic.title}
                </h3>
              </div>
              <span
                className={cn(
                  "shrink-0 rounded-full border px-2.5 py-0.5 font-mono text-[10px] font-semibold",
                  topicStatus(inspectedTopic) === "mastered"
                    ? "border-mint/40 bg-mint/15 text-mint"
                    : topicStatus(inspectedTopic) === "in_progress"
                      ? "border-accent/40 bg-accent-soft text-accent-text"
                      : "border-line bg-card text-faint",
                )}
              >
                {statusLabel(topicStatus(inspectedTopic))}
              </span>
            </div>

            {/* Description */}
            <div className="border-t border-line pt-2.5">
              <p className="font-mono text-[10px] font-bold uppercase tracking-wider text-faint">
                Description
              </p>
              <p className="mt-1 text-[13px] leading-relaxed text-dim">
                {inspectedTopic.description}
              </p>
            </div>

            {/* What you will learn */}
            <div className="border-t border-line pt-2.5" data-testid="atomic-inspector-learn">
              <p className="font-mono text-[10px] font-bold uppercase tracking-wider text-faint">
                What You Will Learn
              </p>
              {inspectedTopic.generatedAtom ? (
                <div className="mt-1.5 flex flex-col gap-2">
                  <p className="text-[12.5px] leading-relaxed text-text">
                    {inspectedTopic.generatedAtom.concept}
                  </p>
                  <div className="rounded-lg border border-line bg-card px-3 py-2">
                    <p className="font-mono text-[10px] font-bold uppercase tracking-wider text-faint">
                      Practice Exercises ({inspectedTopic.generatedAtom.masteredCount}/{inspectedTopic.generatedAtom.totalExercises} at 100/100)
                    </p>
                    <ul className="mt-1 flex flex-col gap-1">
                      {inspectedTopic.generatedAtom.exercises.map((ex, i) => (
                        <li key={ex.noteId} className="flex items-center justify-between gap-2 text-[12px]">
                          <span className="truncate text-dim">
                            {i + 1}. {ex.title}
                          </span>
                          <span className={cn("shrink-0 font-mono text-[10.5px] font-semibold", ex.mastered ? "text-mint" : "text-faint")}>
                            {ex.bestScore !== null ? `${ex.bestScore}/100` : "Pending"}
                          </span>
                        </li>
                      ))}
                    </ul>
                  </div>
                </div>
              ) : (
                <div className="mt-1.5 flex flex-col gap-1.5 text-[12.5px] leading-relaxed text-dim">
                  <p>
                    One focused micro-concept, one runnable worked example, and 2–3 strictly scoped exercises requiring 100/100 mastery.
                  </p>
                  {inspectedTopic.prerequisites.length > 0 && (
                    <p className="text-[12px] text-faint">
                      Prerequisites: <span className="text-dim">{inspectedTopic.prerequisites.join(", ")}</span>
                    </p>
                  )}
                </div>
              )}
            </div>

            {/* Actions: Start/Review for generated atoms; Generate ONLY when ungenerated */}
            <div className="flex flex-col gap-2 border-t border-line pt-3">
              {inspectedTopic.generatedAtom ? (
                <button
                  type="button"
                  disabled={inspectedTopic.generatedAtom.gate === "locked"}
                  onClick={() => setActiveAtomFolder(inspectedTopic.generatedAtom!.folder)}
                  className={cn(
                    "w-full rounded-xl px-4 py-2 text-[13px] font-semibold transition-colors",
                    inspectedTopic.generatedAtom.gate === "locked"
                      ? "cursor-not-allowed border border-line bg-card text-faint opacity-60"
                      : inspectedTopic.generatedAtom.gate === "mastered"
                        ? "border border-mint/40 bg-mint/15 text-mint hover:bg-mint/25"
                        : "bg-accent text-white hover:bg-accent-strong",
                  )}
                >
                  {inspectedTopic.generatedAtom.gate === "mastered"
                    ? "Review Lesson"
                    : inspectedTopic.generatedAtom.gate === "locked"
                      ? "Locked — Master previous Atom at 100/100"
                      : "Start Lesson"}
                </button>
              ) : (
                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    disabled={isAutoGenerating}
                    onClick={() => handleGenerateSingle(inspectedTopic)}
                    className="flex-1 rounded-xl bg-accent px-4 py-2 text-[13px] font-semibold text-white hover:bg-accent-strong disabled:cursor-not-allowed disabled:opacity-50"
                  >
                    {isAutoGenerating && autoJob?.current === inspectedTopic.title ? "Generating..." : "Generate"}
                  </button>
                  <button
                    type="button"
                    onClick={() => toggleSelectMissing(inspectedTopic)}
                    className={cn(
                      "rounded-xl border px-3 py-2 text-[12px] font-semibold transition-colors",
                      selectedMissing[inspectedTopic.key]
                        ? "border-accent bg-accent-soft text-accent-text"
                        : "border-line-strong bg-card text-dim hover:text-text",
                    )}
                  >
                    {selectedMissing[inspectedTopic.key] ? "Selected" : "Batch"}
                  </button>
                </div>
              )}
            </div>
          </div>
        ) : (
          <div className="rounded-xl border border-line bg-panel/60 p-4 text-[12.5px] text-dim">
            Select any circular node on the map to inspect its title, description, and what you will learn.
          </div>
        )}

        {/* PER-PHASE ERRORS & CORRECTIONS (isolated to the active Phase) */}
        {inspectedPhase && (inspectedPhase.errors.length > 0 || inspectedPhase.corrections.length > 0) && (
          <div
            data-testid="atomic-phase-telemetry"
            className="flex flex-col gap-3 rounded-xl border border-line bg-panel/70 p-3.5"
          >
            {inspectedPhase.errors.length > 0 && (
              <div>
                <p className="font-mono text-[10px] font-bold uppercase tracking-wider text-warn">
                  Phase {String(inspectedPhase.order).padStart(2, "0")} Errors ({inspectedPhase.errors.length})
                </p>
                <ul className="mt-1.5 flex flex-col gap-1.5">
                  {inspectedPhase.errors.map((err) => (
                    <li key={err.id} className="rounded-lg border border-line bg-card px-2.5 py-1.5 text-[12px]">
                      <span className="font-mono text-[10px] font-bold uppercase text-danger">
                        {err.category}{err.repeatCount > 1 ? ` · x${err.repeatCount}` : ""}
                      </span>
                      <p className="mt-0.5 text-dim">{err.description}</p>
                    </li>
                  ))}
                </ul>
              </div>
            )}

            {inspectedPhase.corrections.length > 0 && (
              <div>
                <p className="font-mono text-[10px] font-bold uppercase tracking-wider text-accent-text">
                  Phase {String(inspectedPhase.order).padStart(2, "0")} Corrections ({inspectedPhase.corrections.length})
                </p>
                <ul className="mt-1.5 flex flex-col gap-1.5">
                  {inspectedPhase.corrections.map((c) => (
                    <li key={c.noteId} className="flex items-center justify-between gap-2 rounded-lg border border-line bg-card px-2.5 py-1.5 text-[12px]">
                      <span className="truncate font-medium text-text">{c.exerciseTitle}</span>
                      <span className={cn("shrink-0 font-mono text-[11px] font-bold", c.mastered ? "text-mint" : "text-warn")}>
                        {c.bestScore}/100 ({c.attempts}x)
                      </span>
                    </li>
                  ))}
                </ul>
              </div>
            )}
          </div>
        )}
      </aside>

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
        defaultArea={dialog.area || inspectedArea?.area || "2.1 Python"}
        defaultPhaseFolder={dialog.phaseFolder || data?.areas[0]?.phases[0]?.folder || ""}
        defaultAtomFolder={dialog.atomFolder || flatGeneratedAtoms[0]?.folder || ""}
        onClose={() => setDialog((d) => ({ ...d, open: false }))}
        onCreated={() => void reload()}
      />
    </div>
  );
}
