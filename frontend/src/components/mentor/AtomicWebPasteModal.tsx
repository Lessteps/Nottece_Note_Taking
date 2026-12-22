/**
 * AtomicWebPasteModal — Zero-dependency Atomic Topic Generator (Web Chat + Agent).
 * - Copies a strict standard-template prompt for ChatGPT / Claude / Gemini Web.
 * - Supports either 1-click full-response paste ("Auto-rellenar desde plantilla") or
 *   manual block-by-block paste (Teoría + Ejercicio 1, 2, N...).
 * - Strictly validates the Nottece standard template via `validateAtomicWebSubmission()`
 *   so arbitrary/unrelated text cannot be saved as an atomic topic.
 */

import { AlertTriangle, CheckCircle2, Copy, Globe, Loader2, Plus, Save, Sparkles, Terminal, Trash2, X } from "lucide-react";
import { useMemo, useState } from "react";
import type { AtomicTopicPromptTarget } from "../../lib/atomicPrompt";
import {
  buildWebChatAtomicPrompt,
  parseFullWebChatResponse,
  validateAtomicWebSubmission,
  type PastedAtomicExercise,
} from "../../lib/atomicWebTemplate";
import { api } from "../../lib/bridge";
import { useApp } from "../../store/app";
import { useMentorTesting } from "../../store/mentorTesting";
import { GhostButton, PrimaryButton } from "../common/forms";
import { cn, DialogBox } from "../ui";

export function AtomicWebPasteModal({
  title,
  space,
  agentPrompt,
  target,
  engineReason,
  onClose,
  onSaved,
}: {
  title: string;
  space: string;
  agentPrompt: string;
  target?: AtomicTopicPromptTarget;
  engineReason?: string;
  onClose: () => void;
  onSaved: () => Promise<void> | void;
}) {
  const toast = useApp((s) => s.toast);
  const testingMode = useMentorTesting((s) => s.enabled);

  const [tab, setTab] = useState<"web" | "agent">(target ? "web" : "agent");
  const [fullPaste, setFullPaste] = useState("");
  const [theory, setTheory] = useState("");
  const [exampleCode, setExampleCode] = useState("");
  const [exercises, setExercises] = useState<PastedAtomicExercise[]>([
    { id: "ex_1", title: "Ejercicio 1 · Guiado", mode: "guided", statement: "", solution: "" },
    { id: "ex_2", title: "Ejercicio 2 · Práctica", mode: "practice", statement: "", solution: "" },
  ]);
  const [showValidation, setShowValidation] = useState(false);
  const [saving, setSaving] = useState(false);

  const webPrompt = target ? buildWebChatAtomicPrompt(target) : agentPrompt;
  const validation = useMemo(
    () => validateAtomicWebSubmission({ theory, exampleCode, exercises }),
    [theory, exampleCode, exercises],
  );

  const copyPrompt = async (text: string, label: string) => {
    try {
      await navigator.clipboard.writeText(text);
      toast("info", `${label} copiado al portapapeles.`);
    } catch {
      toast("error", "No se pudo copiar al portapapeles.");
    }
  };

  const handleAutoFill = () => {
    if (!fullPaste.trim()) return;
    const parsed = parseFullWebChatResponse(fullPaste);
    setTheory(parsed.theory);
    setExampleCode(parsed.exampleCode);
    if (parsed.exercises.length > 0) {
      setExercises(parsed.exercises);
    }
    setShowValidation(true);
    toast("info", `Detectados: teoría y ${parsed.exercises.length} ejercicio(s).`);
  };

  const addExercise = () => {
    const n = exercises.length + 1;
    setExercises((prev) => [
      ...prev,
      { id: `ex_${Date.now().toString(36)}`, title: `Ejercicio ${n}`, mode: "practice", statement: "", solution: "" },
    ]);
  };

  const updateExercise = (id: string, patch: Partial<PastedAtomicExercise>) => {
    setExercises((prev) => prev.map((e) => (e.id === id ? { ...e, ...patch } : e)));
  };

  const removeExercise = (id: string) => {
    setExercises((prev) => prev.filter((e) => e.id !== id));
  };

  const handleSaveManual = async () => {
    if (!target) return;
    setShowValidation(true);
    if (!validation.valid) {
      toast("error", "El contenido pegado no cumple la plantilla estándar. Revisa los requisitos marcados.");
      return;
    }

    const validExercises = exercises.filter((e) => e.statement.trim().length > 0);
    if (testingMode) {
      toast("info", `Modo testing: átomo «${target.title}» (${validExercises.length} ejercicios) validado sin guardar en disco.`);
      onClose();
      return;
    }

    setSaving(true);
    try {
      const phaseRes = await api.atomicCreatePhase({
        space,
        area: target.area,
        title: target.phaseTitle,
        order: target.phaseOrder,
      });

      const firstEx = validExercises[0]!;
      const atomRes = await api.atomicCreateAtom({
        space,
        area: target.area,
        phaseFolder: phaseRes.folder,
        title: target.title,
        order: target.atomOrder,
        language: target.language || "text",
        concept: theory.trim(),
        exampleCode: exampleCode.trim() || undefined,
        pitfall: validation.extractedPitfall,
        prerequisites: target.prerequisites ?? [],
        starterExercise: {
          title: firstEx.title.trim(),
          mode: firstEx.mode,
          statement: firstEx.statement.trim(),
          solution: firstEx.solution.trim(),
          rubric: ["Cumple todos los requisitos del enunciado", "Maneja casos borde correctamente"],
        },
      });

      for (let i = 1; i < validExercises.length; i++) {
        const ex = validExercises[i]!;
        await api.atomicAddExercise({
          atomFolder: atomRes.folder,
          title: ex.title.trim(),
          mode: ex.mode,
          statement: ex.statement.trim(),
          solution: ex.solution.trim(),
          rubric: ["Cumple todos los requisitos del enunciado", "Maneja casos borde correctamente"],
        });
      }

      toast("info", `✓ Átomo «${target.title}» guardado con ${validExercises.length} ejercicio(s).`);
      await onSaved();
      onClose();
    } catch (err) {
      toast("error", err instanceof Error ? err.message : "No se pudo guardar el átomo.");
    } finally {
      setSaving(false);
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/65 p-4 backdrop-blur-[2px]"
      onMouseDown={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <DialogBox aria-label={title} onEscape={onClose}
        className="flex w-full max-w-[780px] flex-col gap-3.5 rounded-2xl border border-line bg-bg p-5 shadow-2xl"
        data-testid="atomic-web-paste-modal"
      >
        <div className="flex items-center justify-between border-b border-line pb-3">
          <h2 className="truncate text-[15px] font-semibold text-text">{title}</h2>
          <button
            type="button"
            onClick={onClose}
            className="rounded-md p-1 text-dim hover:bg-hover hover:text-text"
          >
            <X size={16} />
          </button>
        </div>

        {engineReason && (
          <div className="rounded-xl border border-warn/40 bg-warn/10 px-3.5 py-2 text-[12px] text-text">
            {engineReason}
          </div>
        )}

        {/* Mode Switcher: Web Chat (Copy/Paste) vs Coding Agent */}
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="inline-flex w-fit rounded-xl border border-line bg-panel p-1">
            <button
              type="button"
              disabled={!target}
              onClick={() => setTab("web")}
              className={cn(
                "inline-flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-[12px] font-medium transition-colors disabled:opacity-40",
                tab === "web" ? "bg-accent text-white" : "text-dim hover:text-text",
              )}
            >
              <Globe size={13} /> Chat Web (ChatGPT / Claude / Gemini)
            </button>
            <button
              type="button"
              onClick={() => setTab("agent")}
              className={cn(
                "inline-flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-[12px] font-medium transition-colors",
                tab === "agent" ? "bg-accent text-white" : "text-dim hover:text-text",
              )}
            >
              <Terminal size={13} /> Agente de código
            </button>
          </div>

          {tab === "web" && target && (
            <span
              data-testid="atomic-template-status"
              className={cn(
                "inline-flex items-center gap-1.5 rounded-lg border px-2.5 py-1 font-mono text-[11px] font-semibold",
                validation.valid
                  ? "border-emerald-500/40 bg-emerald-500/15 text-emerald-200"
                  : "border-amber-500/40 bg-amber-500/10 text-amber-200",
              )}
            >
              {validation.valid ? <CheckCircle2 size={12} /> : <AlertTriangle size={12} />}
              {validation.valid ? "Plantilla estándar válida" : `Faltan ${validation.errors.length} requisito(s)`}
            </span>
          )}
        </div>

        {tab === "web" && target ? (
          <div className="flex max-h-[62vh] flex-col gap-4 overflow-y-auto pr-1">
            {/* Step 1: Copy Web Prompt */}
            <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-line bg-card p-3">
              <div className="min-w-0">
                <p className="text-[12.5px] font-semibold text-text">1. Copia el prompt estándar y pégalo en ChatGPT, Claude o Gemini Web</p>
                <p className="text-[11.5px] text-dim">
                  Incluye los encabezados obligatorios (Concepto, Ejemplo, Trampa común y Ejercicios) que Nottece verifica automáticamente.
                </p>
              </div>
              <PrimaryButton onClick={() => void copyPrompt(webPrompt, "Prompt para Chat Web")}>
                <Copy size={13} /> Copiar Prompt Web
              </PrimaryButton>
            </div>

            {/* Quick Full-Response Auto-Fill */}
            <div className="space-y-1.5 rounded-xl border border-line bg-panel/60 p-3">
              <div className="flex items-center justify-between gap-2">
                <label className="text-[11px] font-semibold uppercase tracking-wider text-faint">
                  Pegado rápido (respuesta completa de ChatGPT / Claude / Gemini)
                </label>
                <GhostButton data-testid="atomic-autofill-btn" onClick={handleAutoFill} disabled={!fullPaste.trim()}>
                  <Sparkles size={12} /> Auto-rellenar bloques
                </GhostButton>
              </div>
              <textarea
                data-testid="atomic-full-paste-textarea"
                value={fullPaste}
                onChange={(e) => setFullPaste(e.target.value)}
                rows={3}
                placeholder="Pega aquí la respuesta completa siguiendo la plantilla y pulsa «Auto-rellenar bloques», o rellena cada sección manualmente abajo..."
                className="w-full rounded-lg border border-line bg-bg p-2.5 font-mono text-[11.5px] text-text focus:border-accent focus:outline-none"
              />
            </div>

            {/* Validation Errors Box */}
            {showValidation && !validation.valid && (
              <div
                data-testid="atomic-template-errors"
                className="space-y-1 rounded-xl border border-rose-500/40 bg-rose-500/10 p-3 text-[11.5px] text-rose-100"
              >
                <p className="font-semibold text-rose-200">No se puede guardar — el contenido no sigue la plantilla estándar:</p>
                <ul className="list-disc space-y-0.5 pl-4">
                  {validation.errors.map((err) => (
                    <li key={err}>{err}</li>
                  ))}
                </ul>
              </div>
            )}

            {/* Step 2: Paste Theory */}
            <div className="space-y-1.5">
              <label className="block text-[11px] font-semibold uppercase tracking-wider text-faint">
                2. Teoría (debe incluir ### Concepto, ejemplo y ### Trampa común)
              </label>
              <textarea
                data-testid="atomic-theory-textarea"
                value={theory}
                onChange={(e) => setTheory(e.target.value)}
                rows={5}
                placeholder="### Concepto&#10;...&#10;### Trampa común&#10;..."
                className="w-full rounded-xl border border-line bg-panel p-3 text-[12.5px] text-text focus:border-accent focus:outline-none"
              />
              <textarea
                data-testid="atomic-code-textarea"
                value={exampleCode}
                onChange={(e) => setExampleCode(e.target.value)}
                rows={2}
                placeholder="Código de ejemplo (si no está ya dentro de ``` en la teoría)..."
                className="w-full rounded-xl border border-line bg-panel p-2.5 font-mono text-[12px] text-text focus:border-accent focus:outline-none"
              />
            </div>

            {/* Step 3: Paste Exercises 1, 2, N... */}
            <div className="space-y-2.5">
              <div className="flex items-center justify-between">
                <span className="text-[11px] font-semibold uppercase tracking-wider text-faint">
                  3. Ejercicios ({exercises.length}) — enunciado y solución obligatorios
                </span>
                <GhostButton onClick={addExercise}>
                  <Plus size={13} /> Añadir otro ejercicio
                </GhostButton>
              </div>

              {exercises.map((ex, idx) => (
                <div key={ex.id} className="space-y-2 rounded-xl border border-line bg-card/70 p-3">
                  <div className="flex flex-wrap items-center gap-2">
                    <input
                      type="text"
                      value={ex.title}
                      onChange={(e) => updateExercise(ex.id, { title: e.target.value })}
                      placeholder={`Título del ejercicio ${idx + 1}`}
                      className="min-w-0 flex-1 rounded-lg border border-line bg-panel px-2.5 py-1 text-[12px] font-semibold text-text focus:border-accent focus:outline-none"
                    />
                    <select
                      value={ex.mode}
                      onChange={(e) => updateExercise(ex.id, { mode: e.target.value as PastedAtomicExercise["mode"] })}
                      className="rounded-lg border border-line bg-panel px-2 py-1 text-[11.5px] text-text focus:border-accent focus:outline-none"
                    >
                      <option value="guided">Guiado</option>
                      <option value="practice">Práctica</option>
                      <option value="challenge">Reto</option>
                    </select>
                    {exercises.length > 1 && (
                      <button
                        type="button"
                        onClick={() => removeExercise(ex.id)}
                        className="rounded-md p-1 text-faint hover:bg-hover hover:text-rose-300"
                        title="Eliminar ejercicio"
                      >
                        <Trash2 size={13} />
                      </button>
                    )}
                  </div>
                  <textarea
                    value={ex.statement}
                    onChange={(e) => updateExercise(ex.id, { statement: e.target.value })}
                    rows={3}
                    placeholder={`Enunciado del ejercicio ${idx + 1}...`}
                    className="w-full rounded-lg border border-line bg-panel p-2.5 text-[12px] text-text focus:border-accent focus:outline-none"
                  />
                  <textarea
                    value={ex.solution}
                    onChange={(e) => updateExercise(ex.id, { solution: e.target.value })}
                    rows={2}
                    placeholder="Solución de referencia (obligatoria)..."
                    className="w-full rounded-lg border border-line bg-panel p-2 font-mono text-[11.5px] text-dim focus:border-accent focus:outline-none"
                  />
                </div>
              ))}
            </div>
          </div>
        ) : (
          <div className="space-y-2.5">
            <p className="text-[12.5px] text-dim">
              Copia y pega este prompt en un agente de código con acceso a tu vault. Escribe estrictamente dentro de{" "}
              <code className="font-mono text-text">{space}/_atomic/</code>.
            </p>
            <textarea
              readOnly
              value={agentPrompt}
              rows={15}
              data-testid="atomic-prompt-textarea"
              className="w-full rounded-xl border border-line bg-panel p-3.5 font-mono text-[12px] text-text focus:outline-none"
            />
          </div>
        )}

        <div className="flex items-center justify-end gap-2 border-t border-line pt-3">
          <GhostButton onClick={onClose}>Cerrar</GhostButton>
          {tab === "web" && target ? (
            <PrimaryButton
              data-testid="atomic-web-save-btn"
              disabled={saving}
              onClick={() => void handleSaveManual()}
            >
              {saving ? <Loader2 size={13} className="animate-spin" /> : <Save size={13} />}
              Guardar Átomo y Ejercicios
            </PrimaryButton>
          ) : (
            <PrimaryButton onClick={() => void copyPrompt(agentPrompt, "Prompt para Agente")}>
              <Copy size={13} /> Copiar Prompt Agente
            </PrimaryButton>
          )}
        </div>
      </DialogBox>
    </div>
  );
}
