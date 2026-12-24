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

import { AlertTriangle, Award, Check, CheckCircle2, Flame, Lock, Snowflake, Sparkles, Star } from "lucide-react";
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
import {
  buildAtomicGenerationPrompt,
  buildErrorRemediationPrompt,
  buildPurpleMasteryPrompt,
  type AtomicTopicPromptTarget,
  type ErrorRemediationTarget,
  type PurpleMasteryTarget,
} from "../../lib/atomicPrompt";
import type { MentorPlan } from "../../lib/types";
import { useApp } from "../../store/app";
import { cn } from "../ui";
import { AtomicLessonView } from "../practice/AtomicLessonView";
import { AddAtomicTopicDialog, type AddAtomicTab } from "./AddAtomicTopicDialog";
import { AtomicPhaseExamModal, type AtomicPhaseExamTarget } from "./AtomicPhaseExamModal";
import { AtomicWebPasteModal } from "./AtomicWebPasteModal";

type TopicFilter = "all" | "mastered" | "in_progress" | "ungenerated" | "locked";

interface AtomicPenaltyRecord {
  failedCount: number;
  requiredPasses: number;
  passesCompleted: number;
  at: string;
}

const PENALTIES_STORAGE_KEY = "nv.atomic.penalties";

function loadPenalties(): Record<string, AtomicPenaltyRecord> {
  try {
    const raw = localStorage.getItem(PENALTIES_STORAGE_KEY);
    if (!raw) return {};
    const parsed = JSON.parse(raw);
    return parsed && typeof parsed === "object" ? (parsed as Record<string, AtomicPenaltyRecord>) : {};
  } catch {
    return {};
  }
}

function savePenalties(next: Record<string, AtomicPenaltyRecord>): void {
  try {
    localStorage.setItem(PENALTIES_STORAGE_KEY, JSON.stringify(next));
  } catch {
    // ignore storage errors
  }
}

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

function formatDuration(totalSeconds: number | undefined): string {
  const secs = Math.max(0, Math.round(totalSeconds || 0));
  if (secs === 0) return "0s";
  const h = Math.floor(secs / 3600);
  const m = Math.floor((secs % 3600) / 60);
  const s = secs % 60;
  if (h > 0) return `${h}h ${m}m`;
  if (m > 0) return s > 0 ? `${m}m ${s}s` : `${m}m`;
  return `${s}s`;
}

function formatAttemptDate(iso: string): string {
  if (!iso) return "";
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return iso.slice(0, 10);
  return d.toLocaleString(undefined, { month: "short", day: "numeric", hour: "2-digit", minute: "2-digit" });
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
  const [attemptsPopoverKey, setAttemptsPopoverKey] = useState<string | null>(null);
  const [expandedBranchKey, setExpandedBranchKey] = useState<string | null>(null);
  const [errorGenPopoverKey, setErrorGenPopoverKey] = useState<string | null>(null);
  const [remPasteJson, setRemPasteJson] = useState("");
  const [remBusy, setRemBusy] = useState(false);
  const [remError, setRemError] = useState("");
  const [gamificationOpen, setGamificationOpen] = useState(false);
  const [streakHoverOpen, setStreakHoverOpen] = useState(false);
  const streakHoverTimerRef = useRef<number | null>(null);
  const mapScrollSaveTimerRef = useRef<number | null>(null);
  const [penalties, setPenalties] = useState<Record<string, AtomicPenaltyRecord>>(() => loadPenalties());
  const penaltiesRef = useRef(penalties);
  penaltiesRef.current = penalties;

  useEffect(() => {
    return () => {
      if (streakHoverTimerRef.current) {
        window.clearTimeout(streakHoverTimerRef.current);
        streakHoverTimerRef.current = null;
      }
      if (mapScrollSaveTimerRef.current) {
        window.clearTimeout(mapScrollSaveTimerRef.current);
        mapScrollSaveTimerRef.current = null;
      }
    };
  }, []);

  const openStreakHover = () => {
    if (streakHoverTimerRef.current) {
      window.clearTimeout(streakHoverTimerRef.current);
      streakHoverTimerRef.current = null;
    }
    setStreakHoverOpen(true);
  };

  const scheduleCloseStreakHover = () => {
    if (streakHoverTimerRef.current) window.clearTimeout(streakHoverTimerRef.current);
    streakHoverTimerRef.current = window.setTimeout(() => {
      setStreakHoverOpen(false);
      streakHoverTimerRef.current = null;
    }, 180);
  };

  const applyRedPenalty = useCallback(
    (atomFolder: string) => {
      setPenalties((prev) => {
        const cur = prev[atomFolder];
        const lv = data?.gamification?.level ?? 1;
        // Lv 7+ perk (Penalty Recovery Boost) reduces recovery from 2 passes to 1 pass
        const requiredPasses = lv >= 7 ? 1 : 2;
        const next: Record<string, AtomicPenaltyRecord> = {
          ...prev,
          [atomFolder]: {
            failedCount: (cur?.failedCount ?? 0) + 1,
            requiredPasses,
            passesCompleted: 0,
            at: new Date().toISOString(),
          },
        };
        savePenalties(next);
        return next;
      });
      toast(
        "error",
        "Lesson left unfinished — Red Penalty active! Your streak is at risk until you complete 2× mastery or Error Practice N.1.",
      );
    },
    [data?.gamification?.level, toast],
  );

  const recordMasteryPassForPenalty = useCallback(
    (atomFolder: string) => {
      const cur = penaltiesRef.current[atomFolder];
      if (!cur) return;
      const nextPasses = cur.passesCompleted + 1;
      const cleared = nextPasses >= cur.requiredPasses;
      setPenalties((prev) => {
        const current = prev[atomFolder];
        if (!current) return prev;
        const passes = current.passesCompleted + 1;
        const next = { ...prev };
        if (passes >= current.requiredPasses) {
          delete next[atomFolder];
        } else {
          next[atomFolder] = { ...current, passesCompleted: passes };
        }
        penaltiesRef.current = next;
        savePenalties(next);
        return next;
      });
      if (cleared) {
        toast("info", "Red Penalty cleared! Your streak is safe again.");
      } else {
        toast(
          "info",
          `Recovery pass ${nextPasses}/${cur.requiredPasses} complete — finish ${cur.requiredPasses - nextPasses} more pass or Error Practice N.1 to clear Red Penalty.`,
        );
      }
    },
    [toast],
  );

  // Auto-clear any Red Penalty whose N.1 remediation sub-path has been mastered
  useEffect(() => {
    if (!data?.areas?.length) return;
    setPenalties((prev) => {
      const keys = Object.keys(prev);
      if (keys.length === 0) return prev;
      let changed = false;
      const next = { ...prev };
      for (const area of data.areas) {
        for (const phase of area.phases) {
          for (const atom of phase.atoms) {
            if (!next[atom.folder]) continue;
            const rems = atom.remediations ?? [];
            const allRemMastered = rems.length > 0 && rems.every((r) => r.gate === "mastered");
            if (allRemMastered || atom.purpleMastered) {
              delete next[atom.folder];
              changed = true;
            }
          }
        }
      }
      if (changed) savePenalties(next);
      return changed ? next : prev;
    });
  }, [data]);
  const [masteryPopoverKey, setMasteryPopoverKey] = useState<string | null>(null);
  const [masteryPasteJson, setMasteryPasteJson] = useState("");
  const [masteryBusy, setMasteryBusy] = useState(false);
  const [masteryError, setMasteryError] = useState("");
  const [activeReviewMode, setActiveReviewMode] = useState(false);
  const [portfolioMenuOpen, setPortfolioMenuOpen] = useState(false);
  const [portfolioBusy, setPortfolioBusy] = useState(false);
  const [portfolioRepoDir, setPortfolioRepoDir] = useState<string>(() => {
    try {
      return localStorage.getItem("nv.atomic.portfolioRepoDir") || "";
    } catch {
      return "";
    }
  });
  const [lastPortfolioSync, setLastPortfolioSync] = useState<string>(() => {
    try {
      return localStorage.getItem("nv.atomic.lastPortfolioSync") || "";
    } catch {
      return "";
    }
  });
  const [autoSyncGithub, setAutoSyncGithub] = useState<boolean>(() => {
    try {
      return localStorage.getItem("nv.atomic.autoSyncGithub") === "true";
    } catch {
      return false;
    }
  });

  const updatePortfolioRepoDir = (val: string) => {
    setPortfolioRepoDir(val);
    try {
      if (val.trim()) localStorage.setItem("nv.atomic.portfolioRepoDir", val.trim());
      else localStorage.removeItem("nv.atomic.portfolioRepoDir");
    } catch {
      // ignore
    }
  };

  const toggleAutoSyncGithub = () => {
    const next = !autoSyncGithub;
    setAutoSyncGithub(next);
    try {
      localStorage.setItem("nv.atomic.autoSyncGithub", String(next));
    } catch {
      // ignore
    }
    toast("info", next ? "Auto-Sync to GitHub enabled on 100/100 mastery." : "Auto-Sync to GitHub paused.");
  };

  const runPortfolioSync = async (push: boolean, copyPromptOnly = false) => {
    setPortfolioBusy(true);
    try {
      const targetDir = portfolioRepoDir.trim() || undefined;
      const res = await api.atomicPortfolioSync({ space, push, ...(targetDir ? { targetDir } : {}) });
      if (res.ok && (!push || res.pushed)) {
        const ts = new Date().toISOString();
        setLastPortfolioSync(ts);
        try {
          localStorage.setItem("nv.atomic.lastPortfolioSync", ts);
        } catch {
          // ignore
        }
      }
      if (copyPromptOnly) {
        const ok = await copyText(res.setupPrompt);
        toast(
          ok ? "info" : "error",
          ok
            ? "Portfolio AI Setup Prompt copied! Paste it into your AI agent to create your public GitHub portfolio repo & UI."
            : "Could not copy prompt.",
        );
      } else {
        toast(res.pushed || !push ? "info" : "error", res.message);
      }
      setPortfolioMenuOpen(false);
    } catch (e) {
      toast("error", (e as Error).message || "Portfolio sync failed.");
    } finally {
      setPortfolioBusy(false);
    }
  };
  const activeAtomStorageKey = `nv.atomic.activeAtom:${space}`;
  const mapScrollStorageKey = `nv.atomic.mapScroll:${space}`;
  const [activeAtomFolder, setActiveAtomFolder] = useState<string | null>(() => {
    try {
      return localStorage.getItem(activeAtomStorageKey) || null;
    } catch {
      return null;
    }
  });
  const mapScrollRef = useRef<HTMLDivElement>(null);
  const [certifiedPhases, setCertifiedPhases] = useState<Record<string, string>>({});
  const [phaseExamTarget, setPhaseExamTarget] = useState<AtomicPhaseExamTarget | null>(null);

  useEffect(() => {
    let alive = true;
    void api
      .skillGymEventsRead?.()
      ?.then((res) => {
        if (!alive || !Array.isArray(res?.events)) return;
        const map: Record<string, string> = {};
        for (const ev of res.events) {
          if (ev.type === "certification_issued" && typeof ev.payload?.rankOrPhase === "string") {
            map[ev.payload.rankOrPhase] = String(ev.payload.label ?? "Certificada");
          }
        }
        setCertifiedPhases(map);
      })
      .catch(() => {});
    return () => {
      alive = false;
    };
  }, []);

  useEffect(() => {
    try {
      if (activeAtomFolder) localStorage.setItem(activeAtomStorageKey, activeAtomFolder);
      else localStorage.removeItem(activeAtomStorageKey);
    } catch {
      // ignore storage errors
    }
  }, [activeAtomFolder, activeAtomStorageKey]);

  // Restore Atomic Path scroll position when viewing the path (including after Ctrl+R reload)
  useEffect(() => {
    if (activeAtomFolder || loading) return;
    const el = mapScrollRef.current;
    if (!el) return;
    try {
      const saved = Number(localStorage.getItem(mapScrollStorageKey) || "0");
      if (Number.isFinite(saved) && saved > 0) {
        requestAnimationFrame(() => {
          if (mapScrollRef.current) mapScrollRef.current.scrollTop = saved;
        });
      }
    } catch {
      // ignore
    }
  }, [activeAtomFolder, loading, mapScrollStorageKey]);

  // Flush Atomic Path scroll position before Ctrl+R relaunch
  useEffect(() => {
    const flush = () => {
      const el = mapScrollRef.current;
      if (!el) return;
      try {
        localStorage.setItem(mapScrollStorageKey, String(Math.round(el.scrollTop)));
      } catch {
        // ignore
      }
    };
    window.addEventListener("nv:before-relaunch", flush);
    window.addEventListener("beforeunload", flush);
    return () => {
      window.removeEventListener("nv:before-relaunch", flush);
      window.removeEventListener("beforeunload", flush);
    };
  }, [mapScrollStorageKey]);
  const [selectedMissing, setSelectedMissing] = useState<Record<string, AtomicTopicPromptTarget>>({});
  const [engine, setEngine] = useState<AtomicAutoEngineStatus>({ ready: false, reason: "", label: "" });
  const [autoJob, setAutoJob] = useState<AtomicAutoJob | null>(null);
  const lastCreatedCountRef = useRef(0);
  const [promptModal, setPromptModal] = useState<{
    open: boolean;
    title: string;
    prompt: string;
    target?: AtomicTopicPromptTarget;
  }>({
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
  const autoJobId = autoJob?.id ?? null;
  const autoJobDone = autoJob?.done ?? true;
  useEffect(() => {
    if (!autoJobId || autoJobDone) return;
    let alive = true;
    const timer = window.setInterval(() => {
      void api
        .atomicAutoStatus(autoJobId)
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
  }, [autoJobId, autoJobDone, reload, toast]);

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
    () =>
      (data?.areas ?? []).flatMap((a) =>
        a.phases.flatMap((p) =>
          p.atoms.flatMap((atom) => [
            atom,
            ...(atom.remediations ?? []),
            ...(atom.masteryUnit ? [atom.masteryUnit] : []),
          ]),
        ),
      ),
    [data],
  );

  const activeAtom = useMemo(
    () => (activeAtomFolder ? flatGeneratedAtoms.find((a) => a.folder === activeAtomFolder) ?? null : null),
    [activeAtomFolder, flatGeneratedAtoms],
  );

  const overdueReviewAtoms = useMemo(
    () =>
      flatGeneratedAtoms.filter(
        (a) => !a.isRemediation && !a.isMasteryChallenge && a.review?.status === "overdue",
      ),
    [flatGeneratedAtoms],
  );

  const nextUnlockedAtom = useMemo(() => {
    if (!activeAtom || activeAtom.isRemediation || activeAtom.isMasteryChallenge) return null;
    const mainAtoms = flatGeneratedAtoms.filter((a) => !a.isRemediation && !a.isMasteryChallenge);
    const idx = mainAtoms.findIndex((a) => a.folder === activeAtom.folder);
    if (idx < 0 || idx >= mainAtoms.length - 1) return null;
    const candidate = mainAtoms[idx + 1]!;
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

  // Keep a valid selected node for active Phase progress bar; clicking a node toggles its inline text to the right of the circle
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
    ...(t.isCapstone ? { isCapstone: true } : {}),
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
        target: targets.length === 1 ? targets[0] : undefined,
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
      target: selectedTargets.length === 1 ? selectedTargets[0] : undefined,
    });
  };

  const cancelAutoJob = async () => {
    if (!autoJob || autoJob.done) return;
    await api.atomicAutoCancel(autoJob.id);
  };

  const isAutoGenerating = Boolean(autoJob && !autoJob.done);

  if (activeAtom) {
    return (
      <AtomicLessonView
        atom={activeAtom}
        reviewMode={activeReviewMode}
        penalty={penalties[activeAtom.folder] ?? null}
        onBack={() => {
          setActiveAtomFolder(null);
          setActiveReviewMode(false);
          void reload();
        }}
        onAbandonFailed={applyRedPenalty}
        onMasteredPass={(folder) => {
          recordMasteryPassForPenalty(folder);
          if (autoSyncGithub) {
            const targetDir = portfolioRepoDir.trim() || undefined;
            void api
              .atomicPortfolioSync({ space, push: true, ...(targetDir ? { targetDir } : {}) })
              .then((res) => {
                if (res.pushed) {
                  const ts = new Date().toISOString();
                  setLastPortfolioSync(ts);
                  try {
                    localStorage.setItem("nv.atomic.lastPortfolioSync", ts);
                  } catch {
                    // ignore
                  }
                } else if (res.message) {
                  toast("error", res.message);
                }
              })
              .catch((err) => {
                toast("error", (err as Error)?.message || "Auto-Sync to GitHub failed.");
              });
          }
        }}
        onProgressChanged={() => {
          void reload();
        }}
        onNextAtom={
          nextUnlockedAtom
            ? () => {
                setActiveReviewMode(false);
                setActiveAtomFolder(nextUnlockedAtom.folder);
              }
            : undefined
        }
      />
    );
  }

  // Right-panel progress calculations (Overall Area + Active Phase)
  const inspectedArea = selectedEntry?.area ?? areaSections[0] ?? null;
  const inspectedPhase = selectedEntry?.phase ?? inspectedArea?.phases[0] ?? null;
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
        ref={mapScrollRef}
        onScroll={(e) => {
          const scrollTop = Math.round(e.currentTarget.scrollTop);
          if (mapScrollSaveTimerRef.current) {
            window.clearTimeout(mapScrollSaveTimerRef.current);
          }
          mapScrollSaveTimerRef.current = window.setTimeout(() => {
            mapScrollSaveTimerRef.current = null;
            try {
              localStorage.setItem(mapScrollStorageKey, String(scrollTop));
            } catch {
              // ignore
            }
          }, 300);
        }}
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
            <div className="flex flex-wrap items-center gap-2">
              {/* Top Hover Streak & Progress Trigger -> Floating Notion Editorial Popover */}
              {data?.gamification && (() => {
                const g = data.gamification;
                const activePenaltiesCount = Object.keys(penalties).length;
                return (
                  <div
                    className="relative"
                    onMouseEnter={openStreakHover}
                    onMouseLeave={scheduleCloseStreakHover}
                  >
                    <button
                      type="button"
                      data-testid="atomic-top-gamification-bar"
                      aria-expanded={streakHoverOpen}
                      onClick={() => setStreakHoverOpen((v) => !v)}
                      title="Hover to inspect weekly streak, freezes, XP & mastery"
                      className={cn(
                        "group relative inline-flex items-center gap-1.5 rounded-xl border px-2.5 py-1.5 font-mono text-[11.5px] font-bold transition-all",
                        activePenaltiesCount > 0
                          ? "border-danger/60 bg-danger/10 text-danger"
                          : streakHoverOpen
                            ? "border-warn/60 bg-warn/10 text-warn shadow-sm"
                            : "border-transparent bg-transparent text-dim hover:border-line-strong hover:bg-panel/90 hover:text-text",
                      )}
                    >
                      <Flame
                        size={15}
                        className={cn(
                          "transition-transform duration-150 group-hover:scale-110",
                          activePenaltiesCount > 0
                            ? "text-danger"
                            : g.activeToday
                              ? "text-warn"
                              : "text-dim",
                        )}
                        aria-hidden
                      />
                      <span className="tabular-nums">{g.streakDays}d</span>
                      <span className="text-line-strong opacity-60">·</span>
                      <span className="text-accent-text tabular-nums">Lv {g.level}</span>
                      {activePenaltiesCount > 0 && (
                        <span
                          className="ml-0.5 inline-block h-2 w-2 rounded-full bg-danger"
                          title={`${activePenaltiesCount} lesson(s) in Red Penalty`}
                        />
                      )}
                    </button>

                    {streakHoverOpen && (
                      <div
                        data-testid="atomic-streak-hover-popover"
                        className="absolute right-0 top-full z-50 mt-2 flex w-[364px] flex-col gap-3.5 rounded-xl border border-line-strong bg-card p-4 text-left text-text shadow-2xl"
                      >
                        {/* Popover Header */}
                        <div className="flex items-start justify-between gap-2 border-b border-line pb-3">
                          <div className="flex flex-col gap-0.5">
                            <span className="text-[11px] font-semibold text-dim">Atomic Progress</span>
                            <span className="text-[17px] font-semibold tracking-tight text-text tabular-nums">
                              Level {g.level} · {g.totalXp} XP
                            </span>
                          </div>
                          <button
                            type="button"
                            onClick={() => {
                              setStreakHoverOpen(false);
                              setGamificationOpen(true);
                            }}
                            className="inline-flex items-center gap-1 rounded-md border border-line bg-panel px-2.5 py-1 text-[11px] font-semibold text-dim transition-colors hover:bg-hover hover:text-text"
                          >
                            <Award size={12} aria-hidden />
                            Perks & Badges
                          </button>
                        </div>

                        {/* Active Red Penalty Banner */}
                        {activePenaltiesCount > 0 && (
                          <div
                            data-testid="atomic-streak-penalty-alert"
                            className="flex items-start gap-2 rounded-lg border border-danger/50 bg-danger/10 px-3 py-2 text-[11.5px] text-danger"
                          >
                            <AlertTriangle size={14} className="mt-0.5 shrink-0" aria-hidden />
                            <div className="min-w-0">
                              <p className="font-semibold">
                                Streak at risk · {activePenaltiesCount} Red Penalty lesson{activePenaltiesCount === 1 ? "" : "s"}
                              </p>
                              <p className="text-[11px]">
                                Complete 2× mastery or finish Error Practice (N.1) to clear the penalty.
                              </p>
                            </div>
                          </div>
                        )}

                        {/* Mon -> Sun Weekly Streak Calendar Strip */}
                        <div
                          data-testid="atomic-weekly-strip"
                          className="grid grid-cols-7 gap-1.5 rounded-lg border border-line bg-panel p-2.5"
                        >
                          {g.weekDays.map((d) => (
                            <div key={d.dayKey} className="flex flex-col items-center gap-1">
                              <span
                                className={cn(
                                  "text-[10.5px] font-semibold",
                                  d.isToday ? "text-accent-text" : "text-dim",
                                )}
                              >
                                {d.label}
                              </span>
                              <span
                                title={`${d.label} (${d.dayKey}): ${d.active ? "Practiced" : d.isToday ? "Today — pending" : d.isPast ? "Missed" : "Upcoming"}`}
                                className={cn(
                                  "flex h-7 w-7 items-center justify-center rounded-full border text-[11px] font-bold transition-colors",
                                  d.active
                                    ? "border-warn/60 bg-warn/20 text-warn"
                                    : d.isToday
                                      ? "border-accent bg-accent-soft text-accent-text"
                                      : d.isPast
                                        ? "border-line bg-card/60 text-faint"
                                        : "border-dashed border-line bg-transparent text-faint",
                                )}
                              >
                                {d.active ? (
                                  <Flame size={13} className="text-warn" aria-hidden />
                                ) : d.isToday ? (
                                  "•"
                                ) : (
                                  ""
                                )}
                              </span>
                            </div>
                          ))}
                        </div>

                        {/* Streak & Freezes Row */}
                        <div className="grid grid-cols-2 items-stretch gap-2.5">
                          <article className="flex flex-col justify-between gap-2 rounded-lg border border-line bg-panel p-3">
                            <div className="flex items-center gap-1.5">
                              <Flame size={14} className="shrink-0 text-warn" aria-hidden />
                              <span className="text-[11.5px] font-semibold text-dim">Daily streak</span>
                            </div>
                            <div className="flex items-baseline justify-between gap-1.5">
                              <span className="text-[20px] font-semibold leading-none text-text tabular-nums">
                                {g.streakDays}d
                              </span>
                              <span
                                role="status"
                                className={cn(
                                  "inline-flex items-center rounded px-1.5 py-0.5 text-[10.5px] font-semibold",
                                  activePenaltiesCount > 0
                                    ? "bg-danger/15 text-danger"
                                    : g.activeToday
                                      ? "bg-warn/15 text-warn"
                                      : "bg-card text-dim",
                                )}
                              >
                                {activePenaltiesCount > 0 ? "At Risk" : g.activeToday ? "Active" : "Pending"}
                              </span>
                            </div>
                          </article>

                          <article className="flex flex-col justify-between gap-2 rounded-lg border border-line bg-panel p-3">
                            <div className="flex items-center gap-1.5">
                              <Snowflake size={14} className="shrink-0 text-sky-500" aria-hidden />
                              <span className="text-[11.5px] font-semibold text-dim">Freezes</span>
                            </div>
                            <div className="flex flex-col gap-0.5">
                              <span className="text-[20px] font-semibold leading-none text-text tabular-nums">
                                {g.streakFreezes}/{g.maxFreezes}
                              </span>
                              <span className="text-[10.5px] font-medium text-dim">1 per 5d streak</span>
                            </div>
                          </article>
                        </div>

                        {/* Daily Goal, Next Level & Weekly Card */}
                        <article className="flex flex-col gap-3 rounded-lg border border-line bg-surface p-3.5">
                          <div className="flex flex-col gap-1.5">
                            <div className="flex items-center justify-between gap-2">
                              <span className="text-[12.5px] font-semibold text-text">Daily goal</span>
                              <span className="font-mono text-[12px] font-medium text-mint tabular-nums">
                                {g.dailyXp} / {g.dailyGoalXp} XP
                              </span>
                            </div>
                            <div
                              className="h-1.5 w-full overflow-hidden rounded-full bg-panel"
                              role="progressbar"
                              aria-valuenow={g.dailyGoalPct}
                              aria-valuemin={0}
                              aria-valuemax={100}
                              aria-label="Daily goal progress"
                            >
                              <div
                                className="h-full rounded-full bg-mint transition-all duration-300"
                                style={{ width: `${g.dailyGoalPct}%` }}
                              />
                            </div>
                          </div>

                          <div className="flex flex-col gap-1.5">
                            <div className="flex items-center justify-between gap-2">
                              <span className="text-[12.5px] font-semibold text-text">
                                Next level (Lv {g.level + 1})
                              </span>
                              <span className="font-mono text-[12px] font-medium text-accent-text tabular-nums">
                                {g.xpIntoLevel} / {g.xpForNextLevel} XP
                              </span>
                            </div>
                            <div
                              className="h-1.5 w-full overflow-hidden rounded-full bg-panel"
                              role="progressbar"
                              aria-valuenow={g.levelPct}
                              aria-valuemin={0}
                              aria-valuemax={100}
                              aria-label="Next level progress"
                            >
                              <div
                                className="h-full rounded-full bg-accent transition-all duration-300"
                                style={{ width: `${g.levelPct}%` }}
                              />
                            </div>
                          </div>

                          <div className="flex items-center justify-between gap-2 border-t border-line pt-2.5">
                            <span className="text-[12px] text-dim tabular-nums">
                              Weekly: {g.weeklyActiveDays}/7 days
                            </span>
                            <span className="font-mono text-[12px] font-medium text-text tabular-nums">
                              {g.weeklyXp} / {g.weeklyGoalXp} XP
                            </span>
                          </div>
                        </article>

                        {/* Purple Mastery & Errors Cured */}
                        <div className="grid grid-cols-2 items-stretch gap-2.5">
                          <article className="flex items-center justify-between gap-2 rounded-lg border border-line bg-panel p-2.5">
                            <div className="flex flex-col gap-0.5">
                              <span className="text-[11.5px] font-semibold text-dim">Purple mastery</span>
                              <span className="text-[17px] font-semibold text-text tabular-nums">
                                {g.purpleMasteredAtoms}
                              </span>
                            </div>
                            <span
                              className="inline-flex h-7 w-7 shrink-0 items-center justify-center rounded bg-purple-500/15 text-purple-500"
                              aria-hidden
                            >
                              <Star size={14} className="fill-current" />
                            </span>
                          </article>

                          <article className="flex items-center justify-between gap-2 rounded-lg border border-line bg-panel p-2.5">
                            <div className="flex flex-col gap-0.5">
                              <span className="text-[11.5px] font-semibold text-dim">Errors cured</span>
                              <span className="text-[17px] font-semibold text-text tabular-nums">
                                {g.masteredRemediations}
                              </span>
                            </div>
                            <span
                              className="inline-flex h-7 w-7 shrink-0 items-center justify-center rounded bg-mint/15 text-mint"
                              aria-hidden
                            >
                              <Check size={14} />
                            </span>
                          </article>
                        </div>
                      </div>
                    )}
                  </div>
                );
              })()}
              {/* GitHub Portfolio Sync & AI Public Repo Setup Menu */}
              <div className="relative">
                <button
                  type="button"
                  data-testid="atomic-portfolio-btn"
                  disabled={portfolioBusy}
                  onClick={() => setPortfolioMenuOpen((v) => !v)}
                  className="rounded-xl border border-line-strong bg-panel px-3 py-1.5 text-[12px] font-semibold text-text hover:bg-hover disabled:opacity-50"
                >
                  {portfolioBusy ? "Syncing..." : "GitHub Portfolio"}
                </button>
                {portfolioMenuOpen && (
                  <div
                    data-testid="atomic-portfolio-menu"
                    className="absolute right-0 top-full z-30 mt-2 flex w-[310px] flex-col gap-2 rounded-xl border border-line-strong bg-card p-3.5 text-left shadow-xl"
                  >
                    <div className="flex items-center justify-between border-b border-line pb-2">
                      <p className="text-[12.5px] font-bold text-text">Proof of Mastery · GitHub</p>
                      <button
                        type="button"
                        onClick={() => setPortfolioMenuOpen(false)}
                        className="rounded px-1.5 py-0.5 text-[11px] text-dim hover:bg-hover hover:text-text"
                      >
                        Close
                      </button>
                    </div>
                    <p className="text-[11.5px] text-dim">
                      Exports verified 100/100 code, explanations, Purple Mastery, projects &amp; static{" "}
                      <code className="font-mono text-text">index.html</code> (secrets &amp; local paths redacted).
                    </p>
                    <label className="flex flex-col gap-1 text-[11px] text-dim">
                      <span>Public Repo Folder (optional · defaults to <code className="font-mono text-text">_portfolio/</code>)</span>
                      <input
                        type="text"
                        data-testid="atomic-portfolio-repo-input"
                        value={portfolioRepoDir}
                        onChange={(e) => updatePortfolioRepoDir(e.target.value)}
                        placeholder="e.g. C:/Users/you/projects/learning-portfolio"
                        className="w-full rounded-lg border border-line bg-panel px-2.5 py-1.5 font-mono text-[11px] text-text placeholder:text-dim/60 focus:border-accent focus:outline-none"
                      />
                    </label>
                    <button
                      type="button"
                      data-testid="atomic-publish-github-btn"
                      disabled={portfolioBusy}
                      onClick={() => void runPortfolioSync(true, false)}
                      className="w-full rounded-lg bg-accent px-3 py-1.5 text-[12px] font-semibold text-white hover:bg-accent-strong disabled:opacity-50"
                    >
                      Publish Progress to GitHub
                    </button>
                    <button
                      type="button"
                      data-testid="atomic-export-local-btn"
                      disabled={portfolioBusy}
                      onClick={() => void runPortfolioSync(false, false)}
                      className="w-full rounded-lg border border-line-strong bg-panel px-3 py-1.5 text-[12px] font-semibold text-text hover:bg-hover disabled:opacity-50"
                    >
                      Export Locally (with GitHub Pages index.html)
                    </button>
                    <button
                      type="button"
                      data-testid="atomic-portfolio-ai-prompt-btn"
                      disabled={portfolioBusy}
                      onClick={() => void runPortfolioSync(false, true)}
                      className="w-full rounded-lg border border-accent/40 bg-accent-soft/40 px-3 py-1.5 text-[12px] font-semibold text-accent-text hover:bg-accent-soft disabled:opacity-50"
                    >
                      Copy AI Prompt: Create Public Portfolio Repo &amp; UI
                    </button>
                    <label className="mt-1 flex cursor-pointer items-center justify-between gap-2 rounded-lg border border-line bg-panel px-2.5 py-1.5 text-[11.5px] text-text">
                      <span>Auto-Sync on 100/100</span>
                      <input
                        type="checkbox"
                        checked={autoSyncGithub}
                        onChange={toggleAutoSyncGithub}
                        className="accent-[var(--color-accent)]"
                      />
                    </label>
                    {lastPortfolioSync && (
                      <p className="text-[10.5px] text-dim" data-testid="atomic-portfolio-last-sync">
                        Last synced: {formatAttemptDate(lastPortfolioSync)}
                      </p>
                    )}
                  </div>
                )}
              </div>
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

          {/* Automatic Spaced Repetition Active Review Alert Banner */}
          {overdueReviewAtoms.length > 0 && (
            <div
              data-testid="atomic-review-due-banner"
              className="flex flex-wrap items-center justify-between gap-2.5 rounded-xl border border-warn/50 bg-warn/10 px-4 py-2.5 text-[12.5px]"
            >
              <div className="flex flex-wrap items-center gap-2">
                <span className="font-mono text-[11px] font-bold uppercase tracking-wider text-warn">
                  🔔 Active Review Due ({overdueReviewAtoms.length})
                </span>
                <span className="text-text">
                  Renew mastery before forgetting:{" "}
                  <strong className="font-semibold">{overdueReviewAtoms[0]!.title}</strong>
                  {overdueReviewAtoms.length > 1 ? ` +${overdueReviewAtoms.length - 1} more` : ""}
                </span>
              </div>
              <button
                type="button"
                data-testid="atomic-start-quick-review-btn"
                onClick={() => {
                  setActiveReviewMode(true);
                  setActiveAtomFolder(overdueReviewAtoms[0]!.folder);
                }}
                className="rounded-lg bg-warn px-3 py-1 text-[12px] font-bold text-white hover:opacity-95"
              >
                Start Quick Review →
              </button>
            </div>
          )}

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
                    <span className="font-mono text-[10.5px]">{tr.totalCount}</span>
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
                <span className="font-mono text-[11px]">{f.count}</span>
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
                <div className="flex flex-col gap-2.5 rounded-xl border border-line bg-card/90 px-4 py-3">
                  <div className="flex flex-wrap items-center justify-between gap-2">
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
                          Main Path
                        </button>
                      )}
                    </div>
                  </div>
                  {/* Direct sub-route pills for every area right inside All Areas too */}
                  {areaBlock.tracks.length > 1 && (
                    <div className="flex flex-wrap items-center gap-1.5 border-t border-line pt-2" data-testid="atomic-area-tracks">
                      {areaBlock.tracks.map((tr) => (
                        <button
                          key={tr.id}
                          type="button"
                          onClick={() => selectNav(`atomic:track:${areaBlock.id}:${tr.id}`)}
                          className="inline-flex items-center gap-1.5 rounded-lg border border-line bg-panel px-2.5 py-1 text-[11.5px] font-semibold text-dim hover:border-accent hover:text-accent-text"
                        >
                          <span>{tr.title}</span>
                          <span className="font-mono text-[10px]">{tr.totalCount}</span>
                        </button>
                      ))}
                    </div>
                  )}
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
                        {certifiedPhases[phase.key] ? (
                          <span
                            data-testid="atomic-phase-certified-badge"
                            className="rounded-full border border-emerald-500/40 bg-emerald-500/15 px-2.5 py-0.5 text-[10.5px] font-semibold text-emerald-300"
                          >
                            ✓ Fase Certificada
                          </span>
                        ) : (
                          <button
                            type="button"
                            data-testid="atomic-phase-exam-btn"
                            onClick={() =>
                              setPhaseExamTarget({
                                phaseKey: phase.key,
                                area: areaBlock.area,
                                order: phase.order,
                                title: phase.title,
                                topicTitles: phase.topics.map((t) => t.title),
                                isTestOut: phase.masteredCount < phase.totalCount,
                              })
                            }
                            className={cn(
                              "rounded-full border px-2.5 py-0.5 text-[10.5px] font-semibold transition",
                              phase.masteredCount >= phase.totalCount && phase.totalCount > 0
                                ? "border-accent bg-accent text-white hover:bg-accent-strong"
                                : "border-accent/40 bg-accent/10 text-accent-text hover:bg-accent/20",
                            )}
                          >
                            {phase.masteredCount >= phase.totalCount && phase.totalCount > 0
                              ? "Examen de Fase (Obligatorio)"
                              : "Test-out de Fase"}
                          </button>
                        )}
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

                    {/* Per-Phase Errors & Corrections (compact inline strip, only shown if this Phase has telemetry) */}
                    {(phase.errors.length > 0 || phase.corrections.length > 0) && (
                      <div
                        data-testid="atomic-phase-telemetry"
                        className="flex w-full max-w-xl flex-wrap items-center justify-center gap-2 rounded-xl border border-line bg-card/85 px-3.5 py-2 text-[12px]"
                      >
                        {phase.errors.map((err) => (
                          <span
                            key={err.id}
                            className="inline-flex items-center gap-1.5 rounded-lg border border-warn/30 bg-warn/10 px-2 py-0.5 text-dim"
                          >
                            <span className="font-mono text-[10px] font-bold uppercase text-danger">
                              {err.category}{err.repeatCount > 1 ? ` · x${err.repeatCount}` : ""}
                            </span>
                            <span className="truncate max-w-[220px]">{err.description}</span>
                          </span>
                        ))}
                        {phase.corrections.map((c) => (
                          <span
                            key={c.noteId}
                            className="inline-flex items-center gap-1.5 rounded-lg border border-line bg-panel px-2 py-0.5"
                          >
                            <span className="truncate max-w-[160px] text-text">{c.exerciseTitle}</span>
                            <span className={cn("font-mono text-[10.5px] font-bold", c.mastered ? "text-mint" : "text-warn")}>
                              {c.bestScore}/100
                            </span>
                          </span>
                        ))}
                      </div>
                    )}

                    {/* Open Winding Duolingo-Style Circular Nodes with inline text directly to the right of the node */}
                    <ol className={cn("flex w-full flex-col items-center gap-6 py-2", showAllLabels && "items-stretch gap-4")}>
                      {visibleTopics.map((t, idx) => {
                        const status = topicStatus(t);
                        const isSelected = selectedEntry?.topic.key === t.key;
                        const showDetailsBesideNode = isSelected || showAllLabels;
                        const checked = Boolean(selectedMissing[t.key]);
                        const numLabel = String(t.sequenceNumber);
                        const offsetX = nodeOffsetPx(idx, showAllLabels);

                        const atomRef = t.generatedAtom;
                        const rems = atomRef?.remediations ?? [];
                        const hadErrors = Boolean(
                          atomRef && ((atomRef.unresolvedErrors ?? 0) > 0 || (atomRef.failedAttempts ?? 0) > 0),
                        );
                        const allRemMastered = rems.length > 0 && rems.every((r) => r.gate === "mastered");
                        const hasUncuredErrors = Boolean(
                          atomRef &&
                            ((atomRef.unresolvedErrors ?? 0) > 0 ||
                              ((atomRef.failedAttempts ?? 0) > 0 && !allRemMastered)),
                        );
                        const isCleanBlue = status === "mastered" && !hasUncuredErrors && !atomRef?.purpleMastered;
                        const isGreenWithErrors = status === "mastered" && hasUncuredErrors && !atomRef?.purpleMastered;
                        const penaltyRec = atomRef ? penalties[atomRef.folder] : undefined;
                        const isRedPenalty = Boolean(penaltyRec && !atomRef?.purpleMastered && !allRemMastered);
                        const hasOpenPopover =
                          errorGenPopoverKey === t.key ||
                          attemptsPopoverKey === t.key ||
                          masteryPopoverKey === t.key ||
                          expandedBranchKey === t.key;
                        const effectiveOffsetX = hasOpenPopover ? 0 : offsetX;

                        return (
                          <li
                            key={t.key}
                            data-testid={t.generatedAtom ? "atomic-unit-card" : "atomic-missing-card"}
                            data-gate={t.generatedAtom?.gate ?? "ungenerated"}
                            className={cn(
                              "relative flex",
                              hasOpenPopover ? "z-40" : "z-0",
                              showAllLabels || hasOpenPopover ? "w-full items-start" : "w-full justify-center",
                            )}
                          >
                            <div
                              style={effectiveOffsetX ? { transform: `translateX(${effectiveOffsetX}px)` } : undefined}
                              className={cn(
                                "relative flex gap-4 transition-transform duration-200",
                                hasOpenPopover ? "w-full items-start px-1 py-1" : showAllLabels ? "w-full items-center px-1 py-1" : "items-center justify-center",
                              )}
                            >
                              {/* Left: Optional START badge + 3D tactile circular button */}
                              <div
                                className={cn(
                                  "flex shrink-0 flex-col items-center",
                                  atomRef &&
                                    (atomRef.gate === "mastered" || atomRef.masteryUnit || hadErrors || rems.length > 0) &&
                                    "mr-12",
                                )}
                              >
                                {status === "in_progress" && !showAllLabels && (
                                  <div className="pointer-events-none relative mb-1.5 rounded-xl border border-line-strong bg-card px-3.5 py-1 font-mono text-[11px] font-extrabold uppercase tracking-wider text-accent-text shadow-sm">
                                    START
                                    <span
                                      aria-hidden="true"
                                      className="absolute -bottom-1.5 left-1/2 h-2.5 w-2.5 -translate-x-1/2 rotate-45 border-b border-r border-line-strong bg-card"
                                    />
                                  </div>
                                )}

                                <div
                                  className={cn(
                                    "relative flex h-[82px] w-[82px] items-center justify-center rounded-full transition-all",
                                    status === "ungenerated"
                                      ? "border-2 border-dashed border-danger/85"
                                      : isRedPenalty
                                        ? "ring-4 ring-danger/55"
                                        : atomRef?.review?.status === "overdue"
                                          ? "ring-4 ring-warn/65"
                                          : atomRef?.purpleMastered
                                            ? "ring-4 ring-purple-500/45"
                                            : status === "in_progress"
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
                                    data-capstone={t.isCapstone ? "true" : "false"}
                                    data-purple={atomRef?.purpleMastered ? "true" : "false"}
                                    data-node-color={
                                      atomRef?.purpleMastered
                                        ? "purple"
                                        : isRedPenalty
                                          ? "red-penalty"
                                          : isCleanBlue
                                            ? "blue"
                                            : isGreenWithErrors
                                              ? "green"
                                              : status === "ungenerated"
                                                ? "red-dashed"
                                                : "neutral"
                                    }
                                    title={`${t.title} — ${
                                      atomRef?.purpleMastered
                                        ? "Extensive Review & Practice (Purple)"
                                        : isRedPenalty
                                          ? `Red Penalty (${penaltyRec!.passesCompleted}/${penaltyRec!.requiredPasses} recovery passes) — Complete 2× mastery or Error Practice N.1`
                                          : isCleanBlue
                                            ? "Mastered Clean (100/100)"
                                            : isGreenWithErrors
                                              ? "Completed with errors — click + to practice fixes"
                                              : statusLabel(status)
                                    }`}
                                    aria-label={t.title}
                                    aria-pressed={isSelected}
                                    onClick={() => setSelectedTopicKey(t.key)}
                                    className={cn(
                                      "relative -translate-y-[2.5px] flex h-[62px] w-[62px] shrink-0 items-center justify-center rounded-full font-mono text-[15px] font-extrabold transition-all focus:outline-none active:translate-y-[1px]",
                                      atomRef?.purpleMastered
                                        ? "bg-purple-600 text-white shadow-[0_5px_0_0_#4c1d95] active:shadow-[0_2px_0_0_#4c1d95]"
                                        : isRedPenalty
                                          ? "bg-danger text-white shadow-[0_5px_0_0_#991b1b] active:shadow-[0_2px_0_0_#991b1b]"
                                          : isCleanBlue
                                            ? "bg-sky-700 text-white shadow-[0_5px_0_0_#0c4a6e] active:shadow-[0_2px_0_0_#0c4a6e]"
                                            : isGreenWithErrors
                                              ? "bg-mint text-white shadow-[0_5px_0_0_color-mix(in_srgb,var(--color-mint)_68%,black)] active:shadow-[0_2px_0_0_color-mix(in_srgb,var(--color-mint)_68%,black)]"
                                              : status === "ungenerated"
                                                ? "bg-card text-dim border border-line shadow-[0_5px_0_0_color-mix(in_srgb,var(--color-line-strong)_78%,black)] hover:text-text active:shadow-[0_2px_0_0_color-mix(in_srgb,var(--color-line-strong)_78%,black)]"
                                                : status === "in_progress"
                                                  ? "bg-panel text-text border-2 border-line-strong shadow-[0_5px_0_0_color-mix(in_srgb,var(--color-line-strong)_85%,black)] active:shadow-[0_2px_0_0_color-mix(in_srgb,var(--color-line-strong)_85%,black)]"
                                                  : "bg-panel text-faint border border-line-strong shadow-[0_5px_0_0_color-mix(in_srgb,var(--color-line-strong)_82%,black)] active:shadow-[0_2px_0_0_color-mix(in_srgb,var(--color-line-strong)_82%,black)]",
                                    )}
                                  >
                                    <span>
                                      {atomRef?.purpleMastered
                                        ? "★"
                                        : isRedPenalty
                                          ? "!"
                                          : status === "mastered"
                                            ? "100"
                                            : numLabel}
                                    </span>
                                  </button>

                                  {/* Compact '+' button on ANY generated node where you had failed attempts, unresolved errors, Red Penalty, or remediation sub-branches */}
                                  {atomRef && (hadErrors || isRedPenalty || rems.length > 0) && (() => {
                                    const branchOpen = expandedBranchKey === t.key;
                                    return (
                                      <button
                                        type="button"
                                        data-testid="atomic-error-branch-btn"
                                        aria-expanded={branchOpen}
                                        title={
                                          rems.length > 0
                                            ? `${branchOpen ? "Hide" : "Show"} error-practice sub-path (${numLabel}.1…)`
                                            : "Generate Error Practice sub-path"
                                        }
                                        onClick={(e) => {
                                          e.stopPropagation();
                                          const opening = !branchOpen;
                                          setSelectedTopicKey(t.key);
                                          setExpandedBranchKey(opening ? t.key : null);
                                          setRemError("");
                                          if (opening && rems.length === 0) {
                                            setErrorGenPopoverKey(t.key);
                                            setRemPasteJson("");
                                          } else if (!opening && errorGenPopoverKey === t.key) {
                                            setErrorGenPopoverKey(null);
                                          }
                                        }}
                                        className={cn(
                                          "absolute -right-2.5 top-1/2 -translate-y-1/2 z-10 flex h-7 w-7 items-center justify-center rounded-full border-2 font-mono text-[14px] font-extrabold shadow-sm transition-all",
                                          branchOpen
                                            ? "border-accent bg-accent text-white"
                                            : hasUncuredErrors
                                              ? "border-warn bg-card text-warn hover:bg-warn hover:text-white"
                                              : "border-sky-500 bg-card text-sky-400 hover:bg-sky-700 hover:text-white",
                                        )}
                                      >
                                        {branchOpen ? "×" : "+"}
                                      </button>
                                    );
                                  })()}
                                </div>
                              </div>

                              {/* Inline text directly to the RIGHT of the circular node (shown when node is clicked OR Show All Labels is active) */}
                              {showDetailsBesideNode && (
                                <div
                                  data-testid={showAllLabels ? "atomic-node-label" : "atomic-node-inline-details"}
                                  className={cn(
                                    "flex min-w-0 flex-col gap-1.5 text-left",
                                    showAllLabels || hasOpenPopover ? "min-w-[280px] flex-1" : "max-w-[420px]",
                                  )}
                                >
                                  <div className="flex flex-wrap items-center gap-2">
                                    <h4 className="text-[15px] font-bold leading-snug text-text">{t.title}</h4>
                                    {t.isCapstone && (
                                      <span className="rounded-full border border-warn/50 bg-warn/15 px-2 py-0.5 font-mono text-[10px] font-bold uppercase text-warn">
                                        Phase Capstone
                                      </span>
                                    )}
                                    <span
                                      className={cn(
                                        "rounded-full border px-2 py-0.5 font-mono text-[10px] font-semibold",
                                        atomRef?.purpleMastered
                                          ? "border-purple-500/50 bg-purple-600/20 text-purple-300"
                                          : isRedPenalty
                                            ? "border-danger/60 bg-danger/15 text-danger"
                                            : isCleanBlue
                                              ? "border-sky-500/50 bg-sky-500/15 text-sky-400"
                                              : isGreenWithErrors
                                                ? "border-mint/40 bg-mint/15 text-mint"
                                                : status === "ungenerated"
                                                  ? "border-danger/50 bg-danger/10 text-danger"
                                                  : status === "in_progress"
                                                    ? "border-accent/40 bg-accent-soft text-accent-text"
                                                    : "border-line bg-card/80 text-faint",
                                      )}
                                    >
                                      {atomRef?.purpleMastered
                                        ? "★ Extensive Mastery"
                                        : isRedPenalty
                                          ? `Red Penalty · ${penaltyRec!.passesCompleted}/${penaltyRec!.requiredPasses}×`
                                          : isCleanBlue
                                            ? "Mastered Clean · 100/100"
                                            : isGreenWithErrors
                                              ? "Completed · Errors to Fix"
                                              : statusLabel(status)}
                                    </span>
                                  </div>

                                  <p className="text-[13px] leading-relaxed text-dim">
                                    {t.description.replace(/\*\*/g, "").replace(/`/g, "")}
                                  </p>

                                  {/* What you will learn + action button (full detail on the selected node) */}
                                  {isSelected && (
                                    <div data-testid="atomic-node-inspector" className="mt-0.5 flex flex-col gap-2">
                                      <div data-testid="atomic-inspector-learn" className="text-[12px] text-dim">
                                        {t.generatedAtom ? (
                                          <p>
                                            <span className="font-semibold text-text">What you will learn: </span>
                                            {t.generatedAtom.exercises.map((ex) => ex.title).join(" · ")} (
                                            {t.generatedAtom.masteredCount}/{t.generatedAtom.totalExercises} at 100/100)
                                          </p>
                                        ) : (
                                          <p>
                                            <span className="font-semibold text-text">What you will learn: </span>
                                            1 micro-concept, 1 runnable example, and 4–6 exercises gated at 100/100
                                            {t.prerequisites.length > 0 ? ` · Prereqs: ${t.prerequisites.join(", ")}` : ""}.
                                          </p>
                                        )}
                                      </div>

                                      <div className="relative flex flex-wrap items-center gap-2">
                                        {t.generatedAtom ? (
                                          <>
                                            <button
                                              type="button"
                                              disabled={t.generatedAtom.gate === "locked"}
                                              onClick={() => setActiveAtomFolder(t.generatedAtom!.folder)}
                                              className={cn(
                                                "rounded-lg px-3.5 py-1.5 text-[12px] font-semibold transition-colors",
                                                t.generatedAtom.gate === "locked"
                                                  ? "cursor-not-allowed border border-line bg-card text-faint opacity-60"
                                                  : t.generatedAtom.gate === "mastered"
                                                    ? "border border-mint/40 bg-mint/15 text-mint hover:bg-mint/25"
                                                    : "bg-accent text-white hover:bg-accent-strong",
                                              )}
                                            >
                                              {t.generatedAtom.gate === "mastered"
                                                ? "Review Lesson"
                                                : t.generatedAtom.gate === "locked"
                                                  ? "Locked"
                                                  : "Start Lesson"}
                                            </button>

                                            {/* Level-2 Extensive Review & Practice (Purple) — unlocks ONLY once the full Phase is mastered */}
                                            {t.generatedAtom.gate === "mastered" && phase.gate === "mastered" && (() => {
                                              const mAtomRef = t.generatedAtom!;
                                              const hasMastery = Boolean(mAtomRef.masteryUnit);
                                              const isPurpleDone = Boolean(mAtomRef.purpleMastered);
                                              // Combine components from ALL nodes in this finished Phase while spotlighting this node
                                              const chapterTopics = phase.topics
                                                .filter((pt) => !pt.isCapstone)
                                                .map((pt) => pt.title);
                                              const masteryTarget: PurpleMasteryTarget = {
                                                atomTitle: mAtomRef.title,
                                                atomFolder: mAtomRef.folder,
                                                area: mAtomRef.area,
                                                phaseTitle: phase.title,
                                                language: mAtomRef.language || "python",
                                                chapterTopics,
                                              };
                                              const runCreateMastery = async (via: "api" | "paste") => {
                                                setMasteryBusy(true);
                                                setMasteryError("");
                                                try {
                                                  const res = await api.atomicMasteryCreate({
                                                    atomFolder: mAtomRef.folder,
                                                    atomTitle: mAtomRef.title,
                                                    area: mAtomRef.area,
                                                    phaseId: mAtomRef.phaseId,
                                                    phaseTitle: phase.title,
                                                    language: mAtomRef.language || "python",
                                                    chapterTopics,
                                                    via,
                                                    jsonText: via === "paste" ? masteryPasteJson : undefined,
                                                  });
                                                  setMasteryPasteJson("");
                                                  setMasteryPopoverKey(null);
                                                  toast("info", `Extensive Review & Practice unlocked: ${res.title}`);
                                                  await reload();
                                                  setActiveAtomFolder(res.folder);
                                                } catch (err) {
                                                  setMasteryError((err as Error).message || "Could not create Extensive Practice.");
                                                } finally {
                                                  setMasteryBusy(false);
                                                }
                                              };
                                              return (
                                                <>
                                                  <button
                                                    type="button"
                                                    data-testid="atomic-purple-mastery-btn"
                                                    onClick={() => {
                                                      if (hasMastery && mAtomRef.masteryUnit) {
                                                        setActiveAtomFolder(mAtomRef.masteryUnit.folder);
                                                      } else {
                                                        setMasteryPopoverKey((prev) => (prev === t.key ? null : t.key));
                                                        setMasteryError("");
                                                      }
                                                    }}
                                                    className={cn(
                                                      "rounded-lg border px-3 py-1.5 text-[12px] font-semibold transition-colors",
                                                      isPurpleDone
                                                        ? "border-purple-500/50 bg-purple-600/20 text-purple-300 hover:bg-purple-600/30"
                                                        : "border-purple-500 bg-purple-600 text-white hover:bg-purple-700",
                                                    )}
                                                  >
                                                    {isPurpleDone
                                                      ? "★ Extensive Review"
                                                      : hasMastery
                                                        ? "Start Extensive Review"
                                                        : "Extensive Review & Practice"}
                                                  </button>
                                                  {masteryPopoverKey === t.key && !hasMastery && (
                                                    <div
                                                      data-testid="atomic-purple-mastery-popover"
                                                      className="mt-2 w-full rounded-xl border border-purple-500/50 bg-card p-3.5 text-left shadow-sm"
                                                    >
                                                      <div className="flex items-center justify-between gap-2 border-b border-line pb-2">
                                                        <div>
                                                          <p className="text-[12.5px] font-bold text-purple-400">
                                                            ★ Extensive Review &amp; Practice
                                                          </p>
                                                          <p className="text-[11px] text-dim">
                                                            Generates new exercises focused on {mAtomRef.title} using concepts from the entire Phase.
                                                          </p>
                                                        </div>
                                                        <button
                                                          type="button"
                                                          onClick={() => setMasteryPopoverKey(null)}
                                                          className="rounded px-1.5 py-0.5 text-[11px] text-dim hover:bg-hover hover:text-text"
                                                        >
                                                          Close
                                                        </button>
                                                      </div>
                                                      <div className="mt-2.5 flex flex-wrap items-center gap-1.5">
                                                        <button
                                                          type="button"
                                                          disabled={masteryBusy || !engine.ready}
                                                          onClick={() => void runCreateMastery("api")}
                                                          className="rounded-lg bg-purple-600 px-2.5 py-1.5 text-[11.5px] font-semibold text-white hover:bg-purple-700 disabled:opacity-45"
                                                        >
                                                          {masteryBusy ? "Generating..." : "API Key (Auto)"}
                                                        </button>
                                                        <button
                                                          type="button"
                                                          disabled={masteryBusy}
                                                          onClick={() => {
                                                            void copyText(buildPurpleMasteryPrompt(masteryTarget, "agent")).then((ok) =>
                                                              toast(ok ? "info" : "error", ok ? "Purple Mastery agent prompt copied!" : "Copy failed."),
                                                            );
                                                          }}
                                                          className="rounded-lg border border-line px-2.5 py-1.5 text-[11.5px] font-semibold text-dim hover:bg-hover hover:text-text"
                                                        >
                                                          Agent Handoff
                                                        </button>
                                                        <button
                                                          type="button"
                                                          disabled={masteryBusy}
                                                          onClick={() => {
                                                            void copyText(buildPurpleMasteryPrompt(masteryTarget, "web")).then((ok) =>
                                                              toast(ok ? "info" : "error", ok ? "Web AI prompt copied! Paste the JSON below." : "Copy failed."),
                                                            );
                                                          }}
                                                          className="rounded-lg border border-purple-500/40 bg-purple-500/10 px-2.5 py-1.5 text-[11.5px] font-semibold text-purple-300 hover:bg-purple-500/20"
                                                        >
                                                          Copy Web AI Prompt
                                                        </button>
                                                      </div>
                                                      <div className="mt-2.5 flex flex-col gap-1.5">
                                                        <textarea
                                                          rows={3}
                                                          disabled={masteryBusy}
                                                          value={masteryPasteJson}
                                                          onChange={(e) => setMasteryPasteJson(e.target.value)}
                                                          placeholder="Paste the Purple Mastery JSON from your Web AI here..."
                                                          className="w-full rounded-lg border border-line bg-panel px-2.5 py-1.5 font-mono text-[11px] text-text focus:border-purple-500 focus:outline-none"
                                                        />
                                                        {masteryError && <p className="text-[11px] text-danger">{masteryError}</p>}
                                                        <div className="flex justify-end">
                                                          <button
                                                            type="button"
                                                            disabled={masteryBusy || !masteryPasteJson.trim()}
                                                            onClick={() => void runCreateMastery("paste")}
                                                            className="rounded-lg bg-purple-600 px-3 py-1 text-[11.5px] font-bold text-white hover:bg-purple-700 disabled:opacity-45"
                                                          >
                                                            {masteryBusy ? "Creating..." : "Create Purple Mastery"}
                                                          </button>
                                                        </div>
                                                      </div>
                                                    </div>
                                                  )}
                                                </>
                                              );
                                            })()}

                                            {/* Compact Attempts & Total Time popover trigger */}
                                            <button
                                              type="button"
                                              data-testid="atomic-attempts-btn"
                                              aria-expanded={attemptsPopoverKey === t.key}
                                              onClick={() =>
                                                setAttemptsPopoverKey((prev) => (prev === t.key ? null : t.key))
                                              }
                                              className={cn(
                                                "rounded-lg border px-2.5 py-1.5 font-mono text-[11px] font-semibold transition-colors",
                                                attemptsPopoverKey === t.key
                                                  ? "border-accent bg-accent-soft text-accent-text"
                                                  : "border-line-strong bg-card text-dim hover:bg-hover hover:text-text",
                                              )}
                                            >
                                              Attempts ({t.generatedAtom.totalAttempts ?? 0})
                                              {(t.generatedAtom.totalSeconds ?? 0) > 0
                                                ? ` · ${formatDuration(t.generatedAtom.totalSeconds)}`
                                                : ""}
                                            </button>

                                            {/* Small compact dropdown popover showing total time + recent attempts */}
                                            {attemptsPopoverKey === t.key && (
                                              <div
                                                data-testid="atomic-attempts-popover"
                                                role="dialog"
                                                aria-label={`Recent attempts for ${t.title}`}
                                                className="absolute left-0 top-full z-30 mt-2 w-[320px] rounded-xl border border-line-strong bg-card p-3.5 shadow-lg"
                                              >
                                                <div className="flex items-center justify-between gap-2 border-b border-line pb-2">
                                                  <div>
                                                    <p className="font-mono text-[10px] font-bold uppercase tracking-wider text-faint">
                                                      Lesson History
                                                    </p>
                                                    <p className="text-[12.5px] font-bold text-text">
                                                      Total time: {formatDuration(t.generatedAtom.totalSeconds)}
                                                    </p>
                                                  </div>
                                                  <button
                                                    type="button"
                                                    onClick={() => setAttemptsPopoverKey(null)}
                                                    aria-label="Close attempts popup"
                                                    className="rounded-md px-1.5 py-0.5 text-[12px] font-bold text-dim hover:bg-hover hover:text-text"
                                                  >
                                                    ×
                                                  </button>
                                                </div>

                                                <div className="mt-2 flex items-center gap-2 font-mono text-[10.5px]">
                                                  <span className="rounded-md bg-panel px-2 py-0.5 text-dim">
                                                    {t.generatedAtom.totalAttempts ?? 0} total
                                                  </span>
                                                  <span className="rounded-md bg-mint/15 px-2 py-0.5 font-semibold text-mint">
                                                    {t.generatedAtom.passedAttempts ?? 0} passed
                                                  </span>
                                                  <span className="rounded-md bg-warn/15 px-2 py-0.5 font-semibold text-warn">
                                                    {t.generatedAtom.failedAttempts ?? 0} failed
                                                  </span>
                                                </div>

                                                {(t.generatedAtom.recentAttempts?.length ?? 0) > 0 ? (
                                                  <ul className="mt-2.5 flex max-h-[190px] flex-col gap-1.5 overflow-y-auto">
                                                    {t.generatedAtom.recentAttempts!.map((att, aIdx) => (
                                                      <li
                                                        key={`${att.noteId}-${att.at}-${aIdx}`}
                                                        className="flex flex-col gap-0.5 rounded-lg border border-line bg-panel/70 px-2.5 py-1.5 text-[11.5px]"
                                                      >
                                                        <div className="flex items-center justify-between gap-2">
                                                          <span className="truncate font-semibold text-text">
                                                            {att.exerciseTitle}
                                                          </span>
                                                          <span
                                                            className={cn(
                                                              "shrink-0 font-mono text-[10.5px] font-bold",
                                                              att.score >= 100 ? "text-mint" : "text-warn",
                                                            )}
                                                          >
                                                            {att.score}/100
                                                          </span>
                                                        </div>
                                                        <div className="flex items-center justify-between gap-2 font-mono text-[10px] text-faint">
                                                          <span>
                                                            {formatDuration(att.seconds)}
                                                            {att.errorsCount > 0
                                                              ? ` · ${att.errorsCount} err`
                                                              : ""}
                                                          </span>
                                                          <span>{formatAttemptDate(att.at)}</span>
                                                        </div>
                                                      </li>
                                                    ))}
                                                  </ul>
                                                ) : (
                                                  <p className="mt-2.5 text-[12px] text-dim">
                                                    No attempts recorded yet for this lesson.
                                                  </p>
                                                )}
                                              </div>
                                            )}
                                          </>
                                        ) : (
                                          <>
                                            <button
                                              type="button"
                                              disabled={isAutoGenerating}
                                              onClick={() => handleGenerateSingle(t)}
                                              className="rounded-lg bg-accent px-3.5 py-1.5 text-[12px] font-semibold text-white hover:bg-accent-strong disabled:cursor-not-allowed disabled:opacity-50"
                                            >
                                              {isAutoGenerating && autoJob?.current === t.title ? "Generating..." : "Generate"}
                                            </button>
                                            <button
                                              type="button"
                                              onClick={() => toggleSelectMissing(t)}
                                              className={cn(
                                                "rounded-lg border px-2.5 py-1.5 text-[11.5px] font-semibold transition-colors",
                                                checked
                                                  ? "border-accent bg-accent-soft text-accent-text"
                                                  : "border-line-strong bg-card text-dim hover:text-text",
                                              )}
                                            >
                                              {checked ? "Selected" : "Batch"}
                                            </button>
                                          </>
                                        )}
                                      </div>
                                    </div>
                                  )}
                                </div>
                              )}

                              {/* Error-Practice Sub-Path (N.1 -> N.2) & Generator Panel positioned cleanly to the RIGHT of the description */}
                              {atomRef && expandedBranchKey === t.key && (() => {
                                const nodeErrs = atomRef.nodeErrors ?? [];
                                const failedAttemptErrors =
                                  nodeErrs.length > 0
                                    ? nodeErrs.map((er) => ({
                                        id: er.id,
                                        category: er.category,
                                        description: er.description,
                                        repeatCount: er.repeatCount,
                                        anchor: er.anchor,
                                      }))
                                    : (atomRef.recentAttempts ?? [])
                                        .filter((att) => att.score < 100)
                                        .slice(0, 3)
                                        .map((att, fIdx) => ({
                                          id: `attempt_${att.noteId}_${fIdx}`,
                                          category: "implementation",
                                          description: `Scored ${att.score}/100 on "${att.exerciseTitle}" (${att.errorsCount || 1} error(s)). Reinforce this exact skill with a new drill.`,
                                          repeatCount: 1,
                                        }));
                                const popoverOpen = errorGenPopoverKey === t.key;
                                const buildTarget = (): ErrorRemediationTarget => ({
                                  atomTitle: atomRef.title,
                                  atomFolder: atomRef.folder,
                                  area: atomRef.area,
                                  language: atomRef.language || "python",
                                  branchOrder: rems.length + 1,
                                  errors: failedAttemptErrors,
                                });

                                const runCreateRemediation = async (via: "api" | "paste") => {
                                  setRemBusy(true);
                                  setRemError("");
                                  try {
                                    const created = await api.atomicRemediationCreate({
                                      atomFolder: atomRef.folder,
                                      atomTitle: atomRef.title,
                                      area: atomRef.area,
                                      phaseId: atomRef.phaseId,
                                      language: atomRef.language || "python",
                                      errorIds: nodeErrs.map((er) => er.id),
                                      errors: buildTarget().errors,
                                      via,
                                      jsonText: via === "paste" ? remPasteJson : undefined,
                                    });
                                    setRemPasteJson("");
                                    setErrorGenPopoverKey(null);
                                    toast("info", `Created error practice sub-path ${numLabel}.${created.order}: ${created.title}`);
                                    await reload();
                                  } catch (err) {
                                    setRemError((err as Error).message || "Could not create error practice.");
                                  } finally {
                                    setRemBusy(false);
                                  }
                                };

                                return (
                                  <div
                                    data-testid="atomic-error-subpath"
                                    className="flex w-[360px] shrink-0 flex-col gap-3 rounded-2xl border border-dashed border-warn/50 bg-card/95 p-3.5 shadow-sm"
                                  >
                                    <div className="flex flex-wrap items-center justify-between gap-2">
                                      <div className="flex flex-wrap items-center gap-2">
                                        {rems.map((rem, rIdx) => {
                                          const subLabel = `${numLabel}.${rIdx + 1}`;
                                          const remMastered = rem.gate === "mastered";
                                          const remLocked = rem.gate === "locked";
                                          return (
                                            <div key={rem.folder} className="flex items-center gap-1.5">
                                              {rIdx > 0 && (
                                                <span aria-hidden="true" className="h-[2px] w-3 border-t-2 border-dashed border-line-strong" />
                                              )}
                                              <button
                                                type="button"
                                                disabled={remLocked}
                                                data-testid="atomic-remediation-node"
                                                title={`${subLabel} · ${rem.title} (${remMastered ? "Resolved 100/100" : "Click to practice"})`}
                                                onClick={() => setActiveAtomFolder(rem.folder)}
                                                className={cn(
                                                  "flex h-[42px] min-w-[42px] items-center justify-center rounded-full px-2 font-mono text-[12px] font-extrabold transition-all",
                                                  remMastered
                                                    ? "bg-sky-700 text-white shadow-[0_3px_0_0_#0c4a6e]"
                                                    : remLocked
                                                      ? "border border-line bg-panel text-faint opacity-50 cursor-not-allowed"
                                                      : "bg-warn text-white shadow-[0_3px_0_0_color-mix(in_srgb,var(--color-warn)_68%,black)] hover:opacity-95",
                                                )}
                                              >
                                                {remMastered ? `${subLabel} ✓` : subLabel}
                                              </button>
                                            </div>
                                          );
                                        })}
                                        <button
                                          type="button"
                                          data-testid="atomic-open-error-gen-btn"
                                          onClick={() => {
                                            setErrorGenPopoverKey((prev) => (prev === t.key ? null : t.key));
                                            setRemError("");
                                          }}
                                          className="rounded-lg border border-warn/40 bg-warn/10 px-2.5 py-1 font-mono text-[11px] font-semibold text-warn hover:bg-warn/20"
                                        >
                                          + Generate ({numLabel}.{rems.length + 1})
                                        </button>
                                      </div>
                                      <button
                                        type="button"
                                        onClick={() => {
                                          setExpandedBranchKey(null);
                                          setErrorGenPopoverKey(null);
                                        }}
                                        className="rounded px-1.5 py-0.5 text-[11px] text-dim hover:bg-hover hover:text-text"
                                      >
                                        Close
                                      </button>
                                    </div>

                                    {popoverOpen && (
                                      <div
                                        data-testid="atomic-error-practice-popover"
                                        className="flex flex-col gap-2.5 rounded-xl border border-line bg-panel/80 p-3 text-left"
                                      >
                                        <div>
                                          <p className="text-[12.5px] font-bold text-text">
                                            Generate Error Practice ({numLabel}.{rems.length + 1})
                                          </p>
                                          <p className="text-[11px] text-dim">
                                            {failedAttemptErrors.length > 0
                                              ? `Targets ${failedAttemptErrors.length} mistake${failedAttemptErrors.length === 1 ? "" : "s"} with brand-new drills.`
                                              : "Creates targeted reinforcement drills for this node."}
                                          </p>
                                        </div>

                                        {failedAttemptErrors.length > 0 && (
                                          <ul className="flex max-h-[110px] flex-col gap-1.5 overflow-y-auto rounded-lg border border-line/70 bg-card px-3 py-2 text-[11.5px] leading-relaxed">
                                            {failedAttemptErrors.map((er) => (
                                              <li key={er.id} className="text-dim">
                                                <span className="font-mono text-[10.5px] font-bold uppercase text-danger">
                                                  {er.category}:
                                                </span>{" "}
                                                {er.description}
                                              </li>
                                            ))}
                                          </ul>
                                        )}

                                        {/* 3 generation methods neatly aligned */}
                                        <div className="grid grid-cols-3 gap-1.5">
                                          <button
                                            type="button"
                                            data-testid="atomic-rem-api-btn"
                                            disabled={remBusy || !engine.ready}
                                            title={engine.ready ? `Generate automatically using ${engine.label}` : engine.reason}
                                            onClick={() => void runCreateRemediation("api")}
                                            className="rounded-lg bg-accent px-2 py-1.5 text-center text-[11px] font-semibold text-white hover:bg-accent-strong disabled:cursor-not-allowed disabled:opacity-45"
                                          >
                                            {remBusy ? "..." : "API Auto"}
                                          </button>
                                          <button
                                            type="button"
                                            data-testid="atomic-rem-agent-btn"
                                            disabled={remBusy}
                                            onClick={() => {
                                              const prompt = buildErrorRemediationPrompt(buildTarget(), "agent");
                                              void copyText(prompt).then((ok) =>
                                                toast(
                                                  ok ? "info" : "error",
                                                  ok
                                                    ? "Agent prompt copied! Paste it into your AI agent, then reload or paste the JSON below."
                                                    : "Could not copy prompt.",
                                                ),
                                              );
                                            }}
                                            className="rounded-lg border border-line bg-card px-2 py-1.5 text-center text-[11px] font-semibold text-dim hover:bg-hover hover:text-text"
                                          >
                                            Agent
                                          </button>
                                          <button
                                            type="button"
                                            data-testid="atomic-rem-web-btn"
                                            disabled={remBusy}
                                            onClick={() => {
                                              const prompt = buildErrorRemediationPrompt(buildTarget(), "web");
                                              void copyText(prompt).then((ok) =>
                                                toast(
                                                  ok ? "info" : "error",
                                                  ok
                                                    ? "Web AI prompt copied! Paste it in ChatGPT/Claude/Gemini and paste the JSON below."
                                                    : "Could not copy prompt.",
                                                ),
                                              );
                                            }}
                                            className="rounded-lg border border-accent/40 bg-accent-soft/40 px-2 py-1.5 text-center text-[11px] font-semibold text-accent-text hover:bg-accent-soft"
                                          >
                                            Web AI
                                          </button>
                                        </div>

                                        {/* Paste target for Web AI JSON reply */}
                                        <div className="flex flex-col gap-1.5">
                                          <textarea
                                            data-testid="atomic-rem-json-input"
                                            rows={3}
                                            disabled={remBusy}
                                            value={remPasteJson}
                                            onChange={(e) => setRemPasteJson(e.target.value)}
                                            placeholder={`Paste the Web AI JSON here to create ${numLabel}.${rems.length + 1}...`}
                                            className="w-full rounded-lg border border-line bg-card px-2.5 py-2 font-mono text-[11px] text-text focus:border-accent focus:outline-none"
                                          />
                                          {remError && <p className="text-[11px] text-danger">{remError}</p>}
                                          <button
                                            type="button"
                                            data-testid="atomic-rem-paste-submit-btn"
                                            disabled={remBusy || !remPasteJson.trim()}
                                            onClick={() => void runCreateRemediation("paste")}
                                            className="w-full rounded-lg bg-warn px-3 py-1.5 text-[11.5px] font-bold text-white hover:opacity-95 disabled:cursor-not-allowed disabled:opacity-45"
                                          >
                                            {remBusy ? "Creating..." : `Create Sub-Path ${numLabel}.${rems.length + 1}`}
                                          </button>
                                        </div>
                                      </div>
                                    )}
                                  </div>
                                );
                              })()}

                              {/* Optional batch checkbox when labels are active & topic is missing & not selected */}
                              {showAllLabels && !isSelected && !t.generatedAtom && (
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

      {/* SLIM RIGHT VERTICAL PROGRESS RAIL (NO full sidebar — just Labels toggle + 2 vertical progress bars) */}
      <aside
        data-testid="atomic-right-panel"
        aria-label="Progress and map labels"
        className="flex w-[88px] shrink-0 flex-col items-center justify-start gap-5 py-5 pr-3 pl-1"
      >
        {/* Toggle All Titles & Descriptions */}
        <button
          type="button"
          data-testid="atomic-toggle-labels"
          aria-pressed={showAllLabels}
          title={showAllLabels ? "Hide all titles and descriptions on the map" : "Show all titles and descriptions on the map"}
          onClick={() => setShowAllLabels((v) => !v)}
          className={cn(
            "w-full rounded-xl border px-2 py-1.5 text-center text-[11px] font-semibold leading-tight transition-colors",
            showAllLabels
              ? "border-accent bg-accent text-white shadow-sm"
              : "border-line-strong bg-card/90 text-text hover:bg-hover",
          )}
        >
          {showAllLabels ? "Hide Labels" : "Labels"}
        </button>

        {/* Toggle Right-Side Level Perks & Achievements Panel */}
        <button
          type="button"
          data-testid="atomic-gamification-toggle"
          aria-pressed={gamificationOpen}
          title="Open Level Perks & Achievements"
          onClick={() => setGamificationOpen((v) => !v)}
          className={cn(
            "w-full rounded-xl border px-2 py-1.5 text-center text-[11px] font-semibold leading-tight transition-colors",
            gamificationOpen
              ? "border-accent bg-accent text-white shadow-sm"
              : "border-line-strong bg-card/90 text-text hover:bg-hover",
          )}
        >
          Perks
        </button>

        {/* TWO VERTICAL PROGRESS BARS side-by-side: 1) Overall Path/Area, 2) Active Phase */}
        <div className="flex items-end justify-center gap-4 pt-2">
          {/* Vertical Bar 1: Overall Area / Path */}
          <div
            className="flex flex-col items-center gap-1.5"
            title={
              inspectedArea
                ? `${inspectedArea.activeTrackTitle || inspectedArea.area}: ${inspectedArea.masteredCount}/${inspectedArea.totalCount} mastered (${areaProgressPct}%)`
                : "Overall progress"
            }
          >
            <span className="font-mono text-[10px] font-bold text-accent-text">{areaProgressPct}%</span>
            <div
              className="flex h-48 w-3 flex-col justify-end overflow-hidden rounded-full border border-line-strong/60 bg-card/90 p-[1px]"
              role="progressbar"
              aria-label="Overall area progress"
              aria-valuenow={areaProgressPct}
              aria-valuemin={0}
              aria-valuemax={100}
              data-testid="atomic-area-progress"
            >
              <div
                className="w-full rounded-full bg-accent transition-all duration-300"
                style={{ height: `${areaProgressPct}%` }}
              />
            </div>
            <span className="font-mono text-[9.5px] font-bold uppercase tracking-wider text-faint">
              Path
            </span>
          </div>

          {/* Vertical Bar 2: Active Phase */}
          <div
            className="flex flex-col items-center gap-1.5"
            title={
              inspectedPhase
                ? `Phase ${String(inspectedPhase.order).padStart(2, "0")} (${inspectedPhase.title}): ${inspectedPhase.masteredCount}/${inspectedPhase.totalCount} mastered (${phaseProgressPct}%)`
                : "Phase progress"
            }
          >
            <span className="font-mono text-[10px] font-bold text-mint">{phaseProgressPct}%</span>
            <div
              className="flex h-48 w-3 flex-col justify-end overflow-hidden rounded-full border border-line-strong/60 bg-card/90 p-[1px]"
              role="progressbar"
              aria-label={inspectedPhase ? `Phase ${inspectedPhase.order} progress` : "Phase progress"}
              aria-valuenow={phaseProgressPct}
              aria-valuemin={0}
              aria-valuemax={100}
              data-testid="atomic-phase-progress"
            >
              <div
                className={cn(
                  "w-full rounded-full transition-all duration-300",
                  inspectedPhase?.gate === "mastered" ? "bg-mint" : "bg-mint/80",
                )}
                style={{ height: `${phaseProgressPct}%` }}
              />
            </div>
            <span className="font-mono text-[9.5px] font-bold uppercase tracking-wider text-faint">
              {inspectedPhase ? `P${String(inspectedPhase.order).padStart(2, "0")}` : "Phase"}
            </span>
          </div>
        </div>
      </aside>

      {/* Right-Side Drawer — Level Perks & Achievements ONLY (Streak/XP cards live in the top floating hover popover) */}
      {gamificationOpen && data?.gamification && (() => {
        const g = data.gamification;
        const unlockedCount = g.achievements.filter((a) => a.unlocked).length;
        const unlockedPerksCount = g.perks.filter((p) => p.unlocked).length;
        return (
          <aside
            data-testid="atomic-gamification-drawer"
            className="flex w-[340px] flex-none flex-col overflow-y-auto border-l border-line bg-card text-text shadow-lg"
          >
            {/* Panel Header */}
            <header className="flex items-start justify-between gap-3 border-b border-line px-5 pt-5 pb-4">
              <div className="flex flex-col gap-0.5">
                <span className="text-[12px] font-semibold text-dim">Perks & Achievements</span>
                <h3 className="text-[20px] font-semibold tracking-tight text-text tabular-nums">
                  Level {g.level} · {g.totalXp} XP
                </h3>
              </div>
              <button
                type="button"
                onClick={() => setGamificationOpen(false)}
                className="inline-flex shrink-0 items-center justify-center rounded-md border border-line bg-panel px-3 py-1 text-[12px] font-semibold text-dim transition-colors hover:bg-hover hover:text-text"
              >
                Close
              </button>
            </header>

            {/* Main Content */}
            <div className="flex flex-1 flex-col gap-6 px-5 py-5">
              {/* Level Perks (Progressive Benefits) */}
              <section aria-label="Level perks" data-testid="atomic-level-perks" className="flex flex-col gap-2.5">
                <div className="flex items-center justify-between gap-2">
                  <h4 className="inline-flex items-center gap-1.5 text-[13.5px] font-semibold text-text">
                    <Sparkles size={14} className="text-accent-text" aria-hidden />
                    Level Perks
                  </h4>
                  <span className="font-mono text-[12px] font-medium text-dim tabular-nums">
                    {unlockedPerksCount} / {g.perks.length}
                  </span>
                </div>

                <ul className="divide-y divide-line border-y border-line">
                  {g.perks.map((perk) => (
                    <li
                      key={perk.level}
                      className="flex items-start justify-between gap-3 px-1 py-2.5 transition-colors hover:bg-panel/70"
                    >
                      <div className="flex min-w-0 items-start gap-2">
                        {perk.unlocked ? (
                          <CheckCircle2 size={16} className="mt-0.5 shrink-0 text-mint" aria-hidden />
                        ) : (
                          <Lock size={15} className="mt-0.5 shrink-0 text-faint" aria-hidden />
                        )}
                        <div className="flex min-w-0 flex-col gap-0.5">
                          <span className="text-[13px] font-semibold text-text">{perk.title}</span>
                          <span className="text-[12px] leading-snug text-dim">{perk.description}</span>
                        </div>
                      </div>
                      <span
                        className={cn(
                          "shrink-0 rounded px-2 py-0.5 font-mono text-[11px] font-semibold tabular-nums",
                          perk.unlocked
                            ? "bg-mint/15 text-mint"
                            : "bg-panel text-dim",
                        )}
                      >
                        Lv {perk.level}
                      </span>
                    </li>
                  ))}
                </ul>
              </section>

              {/* Achievements List (Notion Database Style) */}
              <section aria-label="Achievements" className="flex flex-col gap-2.5">
                <div className="flex items-center justify-between gap-2">
                  <h4 className="text-[13.5px] font-semibold text-text">Achievements</h4>
                  <span className="font-mono text-[12px] font-medium text-dim tabular-nums">
                    {unlockedCount} / {g.achievements.length}
                  </span>
                </div>

                <ul className="divide-y divide-line border-y border-line">
                  {g.achievements.map((ach) => (
                    <li
                      key={ach.id}
                      className="flex items-start justify-between gap-3 px-1 py-2.5 transition-colors hover:bg-panel/70"
                    >
                      <div className="flex min-w-0 items-start gap-2">
                        {ach.unlocked ? (
                          <CheckCircle2 size={16} className="mt-0.5 shrink-0 text-mint" aria-hidden />
                        ) : (
                          <Lock size={15} className="mt-0.5 shrink-0 text-faint" aria-hidden />
                        )}
                        <div className="flex min-w-0 flex-col gap-0.5">
                          <span className="text-[13px] font-semibold text-text">{ach.title}</span>
                          <span className="text-[12px] leading-snug text-dim">{ach.description}</span>
                        </div>
                      </div>
                      <span
                        className={cn(
                          "shrink-0 rounded px-2 py-0.5 font-mono text-[11.5px] font-medium tabular-nums",
                          ach.unlocked
                            ? "bg-mint/15 text-mint"
                            : "bg-panel text-dim",
                        )}
                      >
                        {ach.progress}
                      </span>
                    </li>
                  ))}
                </ul>
              </section>
            </div>
          </aside>
        );
      })()}

      {/* Atomic Generation Modal: Web Chat (Copy/Paste Theory + N Exercises) & Coding Agent */}
      {promptModal.open && (
        <AtomicWebPasteModal
          title={promptModal.title}
          space={space}
          agentPrompt={promptModal.prompt}
          target={promptModal.target}
          engineReason={!engine.ready ? engine.reason : undefined}
          onClose={() => setPromptModal((m) => ({ ...m, open: false }))}
          onSaved={reload}
        />
      )}

      {phaseExamTarget && (
        <AtomicPhaseExamModal
          target={phaseExamTarget}
          onClose={() => setPhaseExamTarget(null)}
          onCertified={(phaseKey, label) => {
            setCertifiedPhases((prev) => ({ ...prev, [phaseKey]: label }));
          }}
        />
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
