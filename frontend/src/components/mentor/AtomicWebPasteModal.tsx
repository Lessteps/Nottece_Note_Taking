/**
 * AtomicWebPasteModal — Zero-dependency Atomic Topic Generator (Web Chat + Agent).
 * Lets the user copy a tailored prompt for ChatGPT / Claude / Gemini Web, then paste:
 *  - The generated Theory (`atom.md`)
 *  - Any number of generated Exercises (1, 2, 3... with `+ Añadir otro ejercicio`)
 * and saves them directly into Nottece via `api.atomicCreatePhase` + `api.atomicCreateAtom` + `api.atomicAddExercise`.
 * Also preserves the Coding Agent tab with the original vault-access prompt.
 */

import { Copy, Globe, Loader2, Plus, Save, Terminal, Trash2, X } from "lucide-react";
import { useState } from "react";
import type { AtomicTopicPromptTarget } from "../../lib/atomicPrompt";
import { api } from "../../lib/bridge";
import { useApp } from "../../store/app";
import { useMentorTesting } from "../../store/mentorTesting";
import { GhostButton, PrimaryButton } from "../common/forms";
import { cn } from "../ui";

interface PastedExercise {
  id: string;
  title: string;
  mode: "guided" | "practice" | "challenge";
  statement: string;
  solution: string;
}

function buildWebChatAtomicPrompt(target: AtomicTopicPromptTarget): string {
  return [
    `Actúa como mentor técnico senior. Genera una lección atómica completa en español sobre:`,
    `Tema: "${target.title}"`,
    `Área: ${target.area} · Fase: ${target.phaseTitle} · Lenguaje: ${target.language || "general"}`,
    (target.prerequisites ?? []).length > 0 ? `Prerrequisitos ya vistos: ${(target.prerequisites ?? []).join(", ")}` : "",
    ``,
    `Devuelve tu respuesta dividida claramente en estas secciones para poder copiar y pegar cada bloque:`,
    ``,
    `## 1. TEORÍA`,
    `- Explicación clara y directa del concepto (sin relleno).`,
    `- Un ejemplo práctico comentado con su salida esperada.`,
    `- 1 error o trampa común que cometen los juniors y cómo evitarlo.`,
    ``,
    `## 2. EJERCICIO 1 (Guiado)`,
    `- Título corto`,
    `- Enunciado claro paso a paso`,
    `- Solución completa`,
    ``,
    `## 3. EJERCICIO 2 (Práctica desde cero)`,
    `- Título corto`,
    `- Enunciado con caso borde`,
    `- Solución completa`,
    ``,
    `## 4. EJERCICIO 3 (Reto / Debug)`,
    `- Título corto`,
    `- Enunciado retador`,
    `- Solución completa`,
  ]
    .filter(Boolean)
    .join("\n");
}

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
  const [theory, setTheory] = useState("");
  const [exampleCode, setExampleCode] = useState("");
  const [exercises, setExercises] = useState<PastedExercise[]>([
    { id: "ex_1", title: "Ejercicio 1 · Guiado", mode: "guided", statement: "", solution: "" },
    { id: "ex_2", title: "Ejercicio 2 · Práctica", mode: "practice", statement: "", solution: "" },
  ]);
  const [saving, setSaving] = useState(false);

  const webPrompt = target ? buildWebChatAtomicPrompt(target) : agentPrompt;

  const copyPrompt = async (text: string, label: string) => {
    try {
      await navigator.clipboard.writeText(text);
      toast("info", `${label} copiado al portapapeles.`);
    } catch {
      toast("error", "No se pudo copiar al portapapeles.");
    }
  };

  const addExercise = () => {
    const n = exercises.length + 1;
    setExercises((prev) => [
      ...prev,
      { id: `ex_${Date.now().toString(36)}`, title: `Ejercicio ${n}`, mode: "practice", statement: "", solution: "" },
    ]);
  };

  const updateExercise = (id: string, patch: Partial<PastedExercise>) => {
    setExercises((prev) => prev.map((e) => (e.id === id ? { ...e, ...patch } : e)));
  };

  const removeExercise = (id: string) => {
    setExercises((prev) => prev.filter((e) => e.id !== id));
  };

  const handleSaveManual = async () => {
    if (!target) return;
    if (!theory.trim()) {
      toast("error", "Pega primero la explicación teórica en «Teoría».");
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

      const firstEx = validExercises[0];
      const atomRes = await api.atomicCreateAtom({
        space,
        area: target.area,
        phaseFolder: phaseRes.folder,
        title: target.title,
        order: target.atomOrder,
        language: target.language || "text",
        concept: theory.trim(),
        exampleCode: exampleCode.trim() || undefined,
        prerequisites: target.prerequisites ?? [],
        starterExercise: firstEx
          ? {
              title: firstEx.title.trim() || "Ejercicio 1",
              mode: firstEx.mode,
              statement: firstEx.statement.trim(),
              solution: firstEx.solution.trim() || "Verifica tu solución con los requisitos del enunciado.",
              rubric: ["Cumple todos los requisitos del enunciado", "Maneja casos borde correctamente"],
            }
          : undefined,
      });

      for (let i = 1; i < validExercises.length; i++) {
        const ex = validExercises[i]!;
        await api.atomicAddExercise({
          atomFolder: atomRes.folder,
          title: ex.title.trim() || `Ejercicio ${i + 1}`,
          mode: ex.mode,
          statement: ex.statement.trim(),
          solution: ex.solution.trim() || "Verifica tu solución con los requisitos del enunciado.",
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
      <div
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

        {tab === "web" && target ? (
          <div className="flex max-h-[65vh] flex-col gap-4 overflow-y-auto pr-1">
            {/* Step 1: Copy Web Prompt */}
            <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-line bg-card p-3">
              <div className="min-w-0">
                <p className="text-[12.5px] font-semibold text-text">1. Copia el prompt y pégalo en ChatGPT, Claude o Gemini Web</p>
                <p className="text-[11.5px] text-dim">
                  Sin API key ni agentes externos: te devolverá la teoría y los ejercicios listos para pegar abajo.
                </p>
              </div>
              <PrimaryButton onClick={() => void copyPrompt(webPrompt, "Prompt para Chat Web")}>
                <Copy size={13} /> Copiar Prompt Web
              </PrimaryButton>
            </div>

            {/* Step 2: Paste Theory */}
            <div className="space-y-1.5">
              <label className="block text-[11px] font-semibold uppercase tracking-wider text-faint">
                2. Pega aquí la teoría (obligatorio)
              </label>
              <textarea
                value={theory}
                onChange={(e) => setTheory(e.target.value)}
                rows={6}
                placeholder="Pega aquí la explicación teórica del tema generada por tu IA web..."
                className="w-full rounded-xl border border-line bg-panel p-3 text-[12.5px] text-text focus:border-accent focus:outline-none"
              />
              <textarea
                value={exampleCode}
                onChange={(e) => setExampleCode(e.target.value)}
                rows={3}
                placeholder="(Opcional) Pega aquí el bloque de código de ejemplo..."
                className="w-full rounded-xl border border-line bg-panel p-2.5 font-mono text-[12px] text-text focus:border-accent focus:outline-none"
              />
            </div>

            {/* Step 3: Paste Exercises 1, 2, N... */}
            <div className="space-y-2.5">
              <div className="flex items-center justify-between">
                <span className="text-[11px] font-semibold uppercase tracking-wider text-faint">
                  3. Pega aquí los ejercicios ({exercises.length})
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
                      onChange={(e) => updateExercise(ex.id, { mode: e.target.value as PastedExercise["mode"] })}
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
                    placeholder={`Pega aquí el enunciado del ejercicio ${idx + 1}...`}
                    className="w-full rounded-lg border border-line bg-panel p-2.5 text-[12px] text-text focus:border-accent focus:outline-none"
                  />
                  <textarea
                    value={ex.solution}
                    onChange={(e) => updateExercise(ex.id, { solution: e.target.value })}
                    rows={2}
                    placeholder="(Opcional) Pega aquí la solución de referencia..."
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
            <PrimaryButton disabled={saving} onClick={() => void handleSaveManual()}>
              {saving ? <Loader2 size={13} className="animate-spin" /> : <Save size={13} />}
              Guardar Átomo y Ejercicios
            </PrimaryButton>
          ) : (
            <PrimaryButton onClick={() => void copyPrompt(agentPrompt, "Prompt para Agente")}>
              <Copy size={13} /> Copiar Prompt Agente
            </PrimaryButton>
          )}
        </div>
      </div>
    </div>
  );
}
