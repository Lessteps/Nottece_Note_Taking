/**
 * Atomic Mentor Main Screen (System 3: Phase-Gated 100/100 Mastery).
 * Displays Atomic Areas -> Phases -> Atoms cleanly separated from Note/Canvas folders,
 * surfaces active unresolved errors from `.notevault/estudio/errores/`, lets the learner
 * add new Phases/Atoms/Exercises deterministically, and launches `AtomicLessonView`.
 */

import {
  AlertCircle,
  CheckCircle2,
  Layers,
  Lock,
  Play,
  Plus,
  RefreshCw,
  Sparkles,
  Trophy,
} from "lucide-react";
import { useCallback, useEffect, useMemo, useState } from "react";
import { api } from "../../lib/bridge";
import type { AtomicScanResult, AtomicUnit } from "../../lib/atomicTypes";
import { cn } from "../ui";
import { AtomicLessonView } from "../practice/AtomicLessonView";
import { AddAtomicTopicDialog, type AddAtomicTab } from "./AddAtomicTopicDialog";

export function AtomicMentorHome({ space = "Programación" }: { space?: string }) {
  const [data, setData] = useState<AtomicScanResult | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [selectedArea, setSelectedArea] = useState("");
  const [activeAtomFolder, setActiveAtomFolder] = useState<string | null>(null);
  const [dialog, setDialog] = useState<{ open: boolean; tab: AddAtomicTab; phaseFolder?: string; atomFolder?: string }>({
    open: false,
    tab: "atom",
  });

  const reload = useCallback(async () => {
    setLoading(true);
    setError("");
    try {
      const res = await api.atomicScan({ space });
      setData(res);
      setSelectedArea((prev) => {
        if (prev && res.areas.some((a) => a.area === prev)) return prev;
        return res.areas[0]?.area ?? "";
      });
    } catch (e) {
      setError((e as Error).message || "Could not load Atomic Learning tracks.");
    } finally {
      setLoading(false);
    }
  }, [space]);

  useEffect(() => {
    void reload();
  }, [reload]);

  const areaTrack = useMemo(
    () => data?.areas.find((a) => a.area === selectedArea) ?? data?.areas[0] ?? null,
    [data, selectedArea],
  );

  const flatAtoms: AtomicUnit[] = useMemo(
    () => (areaTrack ? areaTrack.phases.flatMap((p) => p.atoms) : []),
    [areaTrack],
  );

  const activeAtom = useMemo(
    () => (activeAtomFolder ? flatAtoms.find((a) => a.folder === activeAtomFolder) ?? null : null),
    [activeAtomFolder, flatAtoms],
  );

  const nextUnlockedAtom = useMemo(() => {
    if (!activeAtom) return null;
    const idx = flatAtoms.findIndex((a) => a.folder === activeAtom.folder);
    if (idx < 0 || idx >= flatAtoms.length - 1) return null;
    const candidate = flatAtoms[idx + 1]!;
    return candidate.gate !== "locked" ? candidate : null;
  }, [activeAtom, flatAtoms]);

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
              <Sparkles size={14} aria-hidden /> Atomic Learning Mode · Strict 100/100 Mastery
            </div>
            <h1 className="mt-1 text-[22px] font-bold text-text">Interactive Atomic Tracks</h1>
            <p className="mt-0.5 text-[13px] text-dim">
              One micro-concept, one runnable example, and focused practice. Score 100/100 on every exercise to unlock the next Atom and Phase.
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
              onClick={() => setDialog({ open: true, tab: "phase" })}
              className="inline-flex items-center gap-1.5 rounded-xl border border-line-strong px-3.5 py-2 text-[12.5px] font-semibold text-text hover:bg-hover"
            >
              <Layers size={14} aria-hidden /> New Phase
            </button>
            <button
              type="button"
              onClick={() => setDialog({ open: true, tab: "atom", phaseFolder: areaTrack?.phases[0]?.folder })}
              className="inline-flex items-center gap-1.5 rounded-xl bg-accent px-4 py-2 text-[12.5px] font-semibold text-white hover:bg-accent-strong"
            >
              <Plus size={14} aria-hidden /> Add Atomic Topic
            </button>
          </div>
        </header>

        {error && (
          <div className="rounded-xl border border-danger/40 bg-danger/10 px-4 py-3 text-[13px] text-danger">
            {error}
          </div>
        )}

        {/* Area Tabs */}
        {data && data.areas.length > 0 && (
          <div className="flex flex-wrap items-center gap-2" role="tablist" aria-label="Atomic areas">
            {data.areas.map((a) => {
              const active = a.area === areaTrack?.area;
              return (
                <button
                  key={`${a.space}/${a.area}`}
                  type="button"
                  role="tab"
                  aria-selected={active}
                  onClick={() => setSelectedArea(a.area)}
                  className={cn(
                    "inline-flex items-center gap-2 rounded-full border px-3.5 py-1.5 text-[12.5px] font-semibold transition-colors",
                    active ? "border-accent bg-accent text-white" : "border-line bg-card text-dim hover:bg-hover hover:text-text",
                  )}
                >
                  <span>{a.area}</span>
                  <span className="font-mono text-[11px] opacity-80">
                    {a.masteredAtoms}/{a.totalAtoms}
                  </span>
                </button>
              );
            })}
          </div>
        )}

        {/* Active Unresolved Errors Strip (integrated with .notevault/estudio/errores/) */}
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

        {/* Loading / Empty state */}
        {loading && !data && <p className="text-[13.5px] text-dim">Scanning Atomic Learning tracks...</p>}

        {!loading && (!areaTrack || areaTrack.phases.length === 0) && (
          <section className="flex flex-col items-center gap-3 rounded-2xl border border-dashed border-line-strong bg-card px-6 py-10 text-center">
            <Sparkles size={28} className="text-accent-text" aria-hidden />
            <h2 className="text-[17px] font-bold text-text">No Atomic Phases Yet</h2>
            <p className="max-w-md text-[13px] text-dim">
              Create your first Phase and Atomic Topic under <code className="font-mono text-text">{space}/_atomic/</code> to start learning concept by concept with 100/100 mastery gates.
            </p>
            <button
              type="button"
              onClick={() => setDialog({ open: true, tab: "phase" })}
              className="mt-1 inline-flex items-center gap-1.5 rounded-xl bg-accent px-4 py-2 text-[13px] font-semibold text-white hover:bg-accent-strong"
            >
              <Plus size={14} aria-hidden /> Create First Phase
            </button>
          </section>
        )}

        {/* Phase-by-Phase Track */}
        {areaTrack && areaTrack.phases.length > 0 && (
          <div className="flex flex-col gap-5">
            {areaTrack.phases.map((phase) => {
              const phaseLocked = phase.gate === "locked";
              const phaseMastered = phase.gate === "mastered";
              return (
                <section
                  key={phase.folder}
                  data-testid="atomic-phase-card"
                  data-gate={phase.gate}
                  className={cn(
                    "rounded-2xl border p-5 transition-colors",
                    phaseMastered
                      ? "border-mint/40 bg-card"
                      : phaseLocked
                        ? "border-line bg-panel/60 opacity-75"
                        : "border-accent/40 bg-card",
                  )}
                >
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="flex items-center gap-2.5">
                      <span
                        className={cn(
                          "grid h-9 w-9 place-items-center rounded-xl font-mono text-[13px] font-bold",
                          phaseMastered
                            ? "bg-mint/15 text-mint"
                            : phaseLocked
                              ? "bg-panel text-faint"
                              : "bg-accent-soft text-accent-text",
                        )}
                      >
                        {phaseMastered ? <Trophy size={16} /> : phaseLocked ? <Lock size={15} /> : `P${phase.order}`}
                      </span>
                      <div>
                        <p className="font-mono text-[10.5px] font-semibold uppercase tracking-wider text-faint">
                          Phase {String(phase.order).padStart(2, "0")} · {phase.masteredAtoms}/{phase.totalAtoms} atoms mastered
                        </p>
                        <h2 className="text-[16.5px] font-bold text-text">{phase.title}</h2>
                      </div>
                    </div>

                    <div className="flex items-center gap-2">
                      {phaseLocked ? (
                        <span className="rounded-full border border-line px-2.5 py-1 font-mono text-[10.5px] font-semibold text-faint">
                          Locked · Finish previous phase at 100/100
                        </span>
                      ) : phaseMastered ? (
                        <span className="rounded-full border border-mint/40 bg-mint/15 px-2.5 py-1 font-mono text-[10.5px] font-bold text-mint">
                          Phase Mastered 100/100
                        </span>
                      ) : (
                        <span className="rounded-full border border-accent/40 bg-accent-soft px-2.5 py-1 font-mono text-[10.5px] font-semibold text-accent-text">
                          Active Phase
                        </span>
                      )}
                      <button
                        type="button"
                        onClick={() => setDialog({ open: true, tab: "atom", phaseFolder: phase.folder })}
                        className="inline-flex items-center gap-1 rounded-lg border border-line px-2.5 py-1 text-[11.5px] font-semibold text-dim hover:bg-hover hover:text-text"
                      >
                        <Plus size={12} aria-hidden /> Atom
                      </button>
                    </div>
                  </div>

                  {/* Atoms inside Phase */}
                  {phase.atoms.length === 0 ? (
                    <p className="mt-3 text-[12.5px] text-faint">No atoms in this phase yet. Click &ldquo;+ Atom&rdquo; to add one.</p>
                  ) : (
                    <ol className="mt-4 grid grid-cols-1 gap-3 md:grid-cols-2">
                      {phase.atoms.map((atom) => {
                        const locked = atom.gate === "locked";
                        const mastered = atom.gate === "mastered";
                        return (
                          <li
                            key={atom.folder}
                            data-testid="atomic-unit-card"
                            data-gate={atom.gate}
                            className={cn(
                              "flex flex-col justify-between gap-3 rounded-xl border p-4",
                              mastered
                                ? "border-mint/35 bg-mint/5"
                                : locked
                                  ? "border-line bg-panel/70"
                                  : "border-line-strong bg-panel",
                            )}
                          >
                            <div>
                              <div className="flex items-center justify-between gap-2">
                                <span className="font-mono text-[10.5px] font-semibold uppercase tracking-wider text-faint">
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
                              <h3 className="mt-1 text-[14.5px] font-bold text-text">{atom.title}</h3>
                              <p className="mt-1 line-clamp-2 text-[12.5px] text-dim">{atom.concept}</p>
                            </div>

                            <div className="flex items-center justify-between gap-2 border-t border-line pt-2.5">
                              <span className="font-mono text-[11px] text-faint">
                                {atom.totalExercises} exercise{atom.totalExercises === 1 ? "" : "s"}
                                {atom.unresolvedErrors > 0 ? ` · ${atom.unresolvedErrors} error(s)` : ""}
                              </span>
                              <div className="flex items-center gap-1.5">
                                <button
                                  type="button"
                                  onClick={() => setDialog({ open: true, tab: "exercise", atomFolder: atom.folder })}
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
                      })}
                    </ol>
                  )}
                </section>
              );
            })}
          </div>
        )}
      </div>

      <AddAtomicTopicDialog
        open={dialog.open}
        initialTab={dialog.tab}
        areas={data?.areas ?? []}
        defaultSpace={space}
        defaultArea={areaTrack?.area || "2.1 Python"}
        defaultPhaseFolder={dialog.phaseFolder || areaTrack?.phases[0]?.folder || ""}
        defaultAtomFolder={dialog.atomFolder || flatAtoms[0]?.folder || ""}
        onClose={() => setDialog((d) => ({ ...d, open: false }))}
        onCreated={() => void reload()}
      />
    </div>
  );
}
