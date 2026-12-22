/**
 * Automated "Add New Atomic Topic / Phase / Exercise" modal.
 * Scaffolds strictly into `<Space>/_atomic/<Area>/<Phase>/<Atom>/` without touching Note/Canvas folders.
 * Zero AI calls: 100% deterministic English scaffolding.
 */

import { Layers, Plus, Sparkles } from "lucide-react";
import { useEffect, useMemo, useState } from "react";
import { api } from "../../lib/bridge";
import type { AtomicAreaTrack } from "../../lib/atomicTypes";
import { useApp } from "../../store/app";
import { Field, GhostButton, input, Modal, PrimaryButton } from "../common/forms";

export type AddAtomicTab = "atom" | "phase" | "exercise";

export function AddAtomicTopicDialog({
  open,
  initialTab = "atom",
  areas,
  defaultSpace = "Programación",
  defaultArea = "2.1 Python",
  defaultPhaseFolder = "",
  defaultAtomFolder = "",
  onClose,
  onCreated,
}: {
  open: boolean;
  initialTab?: AddAtomicTab;
  areas: readonly AtomicAreaTrack[];
  defaultSpace?: string;
  defaultArea?: string;
  defaultPhaseFolder?: string;
  defaultAtomFolder?: string;
  onClose: () => void;
  onCreated: () => void;
}) {
  const toast = useApp((s) => s.toast);
  const [tab, setTab] = useState<AddAtomicTab>(initialTab);
  const [space, setSpace] = useState(defaultSpace);
  const [area, setArea] = useState(defaultArea);
  const [phaseTitle, setPhaseTitle] = useState("");
  const [phaseFolder, setPhaseFolder] = useState(defaultPhaseFolder);
  const [atomFolder, setAtomFolder] = useState(defaultAtomFolder);

  // Atom fields
  const [atomTitle, setAtomTitle] = useState("");
  const [language, setLanguage] = useState("python");
  const [concept, setConcept] = useState("");
  const [exampleCode, setExampleCode] = useState("");
  const [exampleOutput, setExampleOutput] = useState("");
  const [exampleExplanation, setExampleExplanation] = useState("");
  const [pitfall, setPitfall] = useState("");

  // Exercise fields (used both as starter exercise for new atom and standalone add-exercise)
  const [exTitle, setExTitle] = useState("");
  const [exMode, setExMode] = useState("implement");
  const [exStatement, setExStatement] = useState("");
  const [exHints, setExHints] = useState("");
  const [exSolution, setExSolution] = useState("");
  const [exRubric, setExRubric] = useState("");

  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  useEffect(() => {
    if (!open) return;
    setTab(initialTab);
    setSpace(defaultSpace);
    setArea(defaultArea);
    setPhaseFolder(defaultPhaseFolder);
    setAtomFolder(defaultAtomFolder);
    setError("");
  }, [open, initialTab, defaultSpace, defaultArea, defaultPhaseFolder, defaultAtomFolder]);

  const currentAreaTrack = areas.find((a) => a.area === area && a.space === space) ?? areas.find((a) => a.area === area);
  const phases = useMemo(() => currentAreaTrack?.phases ?? [], [currentAreaTrack]);
  const atoms = phases.flatMap((p) => p.atoms);

  useEffect(() => {
    if (!phaseFolder && phases[0]) setPhaseFolder(phases[0].folder);
  }, [phaseFolder, phases]);

  useEffect(() => {
    if (!atomFolder && atoms[0]) setAtomFolder(atoms[0].folder);
  }, [atomFolder, atoms]);

  if (!open) return null;

  const splitLines = (text: string): string[] =>
    text
      .split(/\r?\n/)
      .map((l) => l.trim())
      .filter(Boolean);

  const handleCreate = async () => {
    setError("");
    setBusy(true);
    try {
      if (tab === "phase") {
        if (!area.trim() || !phaseTitle.trim()) {
          setError("Area and Phase title are required.");
          return;
        }
        await api.atomicCreatePhase({ space, area: area.trim(), title: phaseTitle.trim() });
        toast("info", `Created Phase "${phaseTitle.trim()}" in ${area.trim()}.`);
        setPhaseTitle("");
        onCreated();
        onClose();
        return;
      }

      if (tab === "atom") {
        if (!area.trim() || !phaseFolder || !atomTitle.trim()) {
          setError("Area, Phase, and Atom title are required.");
          return;
        }
        await api.atomicCreateAtom({
          space,
          area: area.trim(),
          phaseFolder,
          title: atomTitle.trim(),
          language: language.trim() || "python",
          concept: concept.trim(),
          exampleCode: exampleCode.trim(),
          exampleOutput: exampleOutput.trim(),
          exampleExplanation: exampleExplanation.trim(),
          pitfall: pitfall.trim(),
          ...(exTitle.trim() && exStatement.trim()
            ? {
                starterExercise: {
                  title: exTitle.trim(),
                  mode: exMode,
                  discipline: language.trim() || "python",
                  difficulty: 1,
                  statement: exStatement.trim(),
                  hints: splitLines(exHints),
                  solution: exSolution.trim(),
                  rubric: splitLines(exRubric),
                },
              }
            : {}),
        });
        toast("info", `Created Atomic Topic "${atomTitle.trim()}".`);
        setAtomTitle("");
        setConcept("");
        setExampleCode("");
        setExampleOutput("");
        setExampleExplanation("");
        setPitfall("");
        setExTitle("");
        setExStatement("");
        setExHints("");
        setExSolution("");
        setExRubric("");
        onCreated();
        onClose();
        return;
      }

      if (tab === "exercise") {
        if (!atomFolder || !exTitle.trim() || !exStatement.trim()) {
          setError("Target Atom, exercise title, and statement are required.");
          return;
        }
        await api.atomicAddExercise({
          atomFolder,
          title: exTitle.trim(),
          mode: exMode,
          discipline: language.trim() || "python",
          difficulty: 1,
          statement: exStatement.trim(),
          hints: splitLines(exHints),
          solution: exSolution.trim(),
          rubric: splitLines(exRubric),
        });
        toast("info", `Added exercise "${exTitle.trim()}".`);
        setExTitle("");
        setExStatement("");
        setExHints("");
        setExSolution("");
        setExRubric("");
        onCreated();
        onClose();
      }
    } catch (e) {
      setError((e as Error).message || "Could not create item.");
    } finally {
      setBusy(false);
    }
  };

  return (
    <Modal title="Add Atomic Learning Content" onClose={onClose} width={680}>
      <div className="flex flex-col gap-4">
        <div className="flex gap-1.5 rounded-xl border border-line bg-panel p-1" role="tablist" aria-label="Atomic item type">
          {([
            { id: "atom", label: "New Atomic Topic", icon: Sparkles },
            { id: "phase", label: "New Phase", icon: Layers },
            { id: "exercise", label: "Add Exercise", icon: Plus },
          ] as const).map((t) => {
            const Icon = t.icon;
            return (
              <button
                key={t.id}
                type="button"
                role="tab"
                aria-selected={tab === t.id}
                onClick={() => { setTab(t.id); setError(""); }}
                className={`flex flex-1 items-center justify-center gap-1.5 rounded-lg px-3 py-2 text-[12.5px] font-semibold transition-colors ${
                  tab === t.id ? "bg-accent text-white" : "text-dim hover:bg-hover hover:text-text"
                }`}
              >
                <Icon size={14} aria-hidden /> {t.label}
              </button>
            );
          })}
        </div>

        <p className="text-[12.5px] text-dim">
          Stored cleanly under <code className="font-mono text-text">{space}/_atomic/</code> — completely separated from Note (.md) and Canvas (.canvas) folders.
        </p>

        {tab === "phase" && (
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <Field label="Area (e.g. 2.1 Python)">
              <input className={input} value={area} onChange={(e) => setArea(e.target.value)} placeholder="2.1 Python" />
            </Field>
            <Field label="Phase title">
              <input className={input} value={phaseTitle} onChange={(e) => setPhaseTitle(e.target.value)} placeholder="First Output & Execution" />
            </Field>
          </div>
        )}

        {tab === "atom" && (
          <div className="flex max-h-[58vh] flex-col gap-3 overflow-y-auto pr-1">
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
              <Field label="Area">
                <input className={input} value={area} onChange={(e) => setArea(e.target.value)} placeholder="2.1 Python" />
              </Field>
              <Field label="Target Phase">
                {phases.length > 0 ? (
                  <select className={input} value={phaseFolder} onChange={(e) => setPhaseFolder(e.target.value)}>
                    {phases.map((p) => (
                      <option key={p.folder} value={p.folder}>
                        Phase {String(p.order).padStart(2, "0")} — {p.title}
                      </option>
                    ))}
                  </select>
                ) : (
                  <p className="rounded-lg border border-warn/40 bg-warn/10 px-3 py-2 text-[12px] text-warn">
                    No phases yet in this area. Switch to &ldquo;New Phase&rdquo; first.
                  </p>
                )}
              </Field>
            </div>
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
              <div className="sm:col-span-2">
                <Field label="Atom title (ONE micro-concept)">
                  <input className={input} value={atomTitle} onChange={(e) => setAtomTitle(e.target.value)} placeholder="Printing text with print()" />
                </Field>
              </div>
              <Field label="Language">
                <select className={input} value={language} onChange={(e) => setLanguage(e.target.value)}>
                  <option value="python">python</option>
                  <option value="typescript">typescript</option>
                  <option value="javascript">javascript</option>
                  <option value="sql">sql</option>
                  <option value="shell">shell</option>
                </select>
              </Field>
            </div>
            <Field label="1. Concept (short plain-English rule, <= 120 words)">
              <textarea className={`${input} min-h-20`} value={concept} onChange={(e) => setConcept(e.target.value)} placeholder="Explain the single concept clearly in 2-3 sentences." />
            </Field>
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
              <Field label="2. Worked Example (code)">
                <textarea className={`${input} min-h-24 font-mono text-[12px]`} value={exampleCode} onChange={(e) => setExampleCode(e.target.value)} placeholder={'print("Sync started")'} />
              </Field>
              <Field label="Expected Output">
                <textarea className={`${input} min-h-24 font-mono text-[12px]`} value={exampleOutput} onChange={(e) => setExampleOutput(e.target.value)} placeholder="Sync started" />
              </Field>
            </div>
            <Field label="Why it works (1 sentence)">
              <input className={input} value={exampleExplanation} onChange={(e) => setExampleExplanation(e.target.value)} placeholder="Python prints the quoted string and moves to a new line." />
            </Field>
            <Field label="Common pitfall (optional)">
              <input className={input} value={pitfall} onChange={(e) => setPitfall(e.target.value)} placeholder="Forgetting quotes around plain text raises a SyntaxError." />
            </Field>

            <div className="mt-1 border-t border-line pt-3">
              <p className="mb-2 font-mono text-[10.5px] uppercase tracking-wider text-faint">3. Starter Exercise (optional — add now or later)</p>
              <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
                <div className="sm:col-span-2">
                  <Field label="Exercise title">
                    <input className={input} value={exTitle} onChange={(e) => setExTitle(e.target.value)} placeholder="Print a startup banner" />
                  </Field>
                </div>
                <Field label="Mode">
                  <select className={input} value={exMode} onChange={(e) => setExMode(e.target.value)}>
                    <option value="implement">implement</option>
                    <option value="trace">trace</option>
                    <option value="cloze">cloze</option>
                    <option value="pg_quiz">pg_quiz</option>
                    <option value="pg_true_false">pg_true_false</option>
                    <option value="explain">explain</option>
                  </select>
                </Field>
              </div>
              <div className="mt-2 flex flex-col gap-2">
                <Field label="Statement">
                  <textarea className={`${input} min-h-16`} value={exStatement} onChange={(e) => setExStatement(e.target.value)} placeholder="Write a Python script that prints..." />
                </Field>
                <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
                  <Field label="Model solution">
                    <textarea className={`${input} min-h-16 font-mono text-[12px]`} value={exSolution} onChange={(e) => setExSolution(e.target.value)} placeholder={'```python\nprint("Ready")\n```'} />
                  </Field>
                  <Field label="Rubric criteria (one per line)">
                    <textarea className={`${input} min-h-16`} value={exRubric} onChange={(e) => setExRubric(e.target.value)} placeholder="Prints Ready exactly." />
                  </Field>
                </div>
              </div>
            </div>
          </div>
        )}

        {tab === "exercise" && (
          <div className="flex max-h-[58vh] flex-col gap-3 overflow-y-auto pr-1">
            <Field label="Target Atom">
              <select className={input} value={atomFolder} onChange={(e) => setAtomFolder(e.target.value)}>
                {atoms.map((a) => (
                  <option key={a.folder} value={a.folder}>
                    {a.area} · A{String(a.order).padStart(2, "0")} {a.title}
                  </option>
                ))}
              </select>
            </Field>
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
              <div className="sm:col-span-2">
                <Field label="Exercise title">
                  <input className={input} value={exTitle} onChange={(e) => setExTitle(e.target.value)} placeholder="Print two status lines" />
                </Field>
              </div>
              <Field label="Mode">
                <select className={input} value={exMode} onChange={(e) => setExMode(e.target.value)}>
                  <option value="implement">implement</option>
                  <option value="trace">trace</option>
                  <option value="cloze">cloze</option>
                  <option value="pg_quiz">pg_quiz</option>
                  <option value="pg_true_false">pg_true_false</option>
                  <option value="explain">explain</option>
                </select>
              </Field>
            </div>
            <Field label="Statement">
              <textarea className={`${input} min-h-20`} value={exStatement} onChange={(e) => setExStatement(e.target.value)} placeholder="Write a Python script that..." />
            </Field>
            <Field label="Hints (one per line, optional)">
              <textarea className={`${input} min-h-14`} value={exHints} onChange={(e) => setExHints(e.target.value)} placeholder="Use one print() call per line." />
            </Field>
            <Field label="Model solution">
              <textarea className={`${input} min-h-20 font-mono text-[12px]`} value={exSolution} onChange={(e) => setExSolution(e.target.value)} placeholder={'```python\nprint("Line 1")\n```'} />
            </Field>
            <Field label="Rubric criteria (one per line)">
              <textarea className={`${input} min-h-16`} value={exRubric} onChange={(e) => setExRubric(e.target.value)} placeholder="Prints Line 1 exactly." />
            </Field>
          </div>
        )}

        {error && <p className="rounded-lg border border-danger/40 bg-danger/10 px-3 py-2 text-[12.5px] text-danger">{error}</p>}

        <div className="flex justify-end gap-2 border-t border-line pt-3">
          <GhostButton onClick={onClose}>Cancel</GhostButton>
          <PrimaryButton disabled={busy} onClick={() => void handleCreate()}>
            {busy ? "Creating..." : tab === "phase" ? "Create Phase" : tab === "atom" ? "Create Atomic Topic" : "Add Exercise"}
          </PrimaryButton>
        </div>
      </div>
    </Modal>
  );
}
