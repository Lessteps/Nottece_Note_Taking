import { useEffect, useState } from "react";
import { api } from "../../lib/bridge";
import { copyText } from "../../lib/clipboard";
import { useApp } from "../../store/app";
import { useMentor } from "../../store/mentor";
import { GhostButton, Modal } from "../common/forms";
import { askText } from "../ui";
import type { MentorPlan } from "../../lib/types";
import type { ScopeTopic } from "../../lib/methodologyScope";
import type { AreaTopicRow } from "../../lib/planAreaTopics";
import { FileText, FolderOpen, Network, Dumbbell } from "lucide-react";
import { openTopic, openTopicCanvas, openTopicNote } from "./openTopic";
import { scopePlanDiagnostics } from "../../lib/scopePlanDiagnostics";
import { buildAiFastRoutePrompt, buildAiPlanBrief, type AiPlanOp, type AiPlanVerification } from "../../lib/aiPlanOps";
import { buildPlanReviewBatches, reviewBatchPrompt, reviewCallCount, reviewCombinePrompt, reviewSynthesisPrompt } from "../../lib/reviewPlanBatches";
import { timeTagOf, type TopicTime } from "../../lib/planTopicTime";
import { TimeChip } from "./PlanBoard";

export function ScopePlanReview({ planId, subplanId, groupId, title, objective, topics, plan, rows = [], times, today = "", started = false, onAddTopics, onSetRoute, onMove, onPlanUpdated }: { planId: string; subplanId: string; groupId?: string; title: string; objective: string; topics: readonly ScopeTopic[]; plan: MentorPlan; rows?: readonly AreaTopicRow[]; times?: ReadonlyMap<string, TopicTime>; today?: string; started?: boolean; onAddTopics?: () => void; onSetRoute?: (folder: string, route: "core" | "skipped") => Promise<void>; onMove?: (folder: string, direction: "up" | "down") => Promise<void>; onPlanUpdated?: () => void }) {
  const [review, setReview] = useState("");
  const [draft, setDraft] = useState("");
  const [planDraft, setPlanDraft] = useState("");
  const [open, setOpen] = useState(false);
  const [busy, setBusy] = useState(false);
  const [editing, setEditing] = useState(false);
  const [reviewProgress, setReviewProgress] = useState("");
  const [tab, setTab] = useState<"creacion" | "verificacion" | "ia-rapida">("creacion");
  const [patchDraft, setPatchDraft] = useState("");
  const [patchReport, setPatchReport] = useState<string>("");
  const [aiVerify, setAiVerify] = useState<AiPlanVerification | null>(null);
  const toast = useApp((s) => s.toast);
  useEffect(() => {
    let alive = true;
    setReview(""); setDraft(""); setPlanDraft("");
    api.mentorScopeReview({ planId, subplanId, groupId }).then((r) => { if (alive) { setReview(r.methodology ?? ""); setDraft(r.methodology ?? ""); setPlanDraft(r.planReview ?? ""); } }).catch((e: Error) => { if (alive) toast("error", e.message); });
    return () => { alive = false; };
  }, [planId, subplanId, groupId, toast]);
  const save = async () => {
    setBusy(true);
    try { const r = await api.mentorScopeReview({ planId, subplanId, groupId, methodology: draft }); setReview(r.methodology ?? ""); toast("info", "Metodología guardada para esta materia."); }
    catch (e) { toast("error", (e as Error).message); } finally { setBusy(false); }
  };
  const notifyApplied = (applied: { changed: boolean; reordered: number; added: string[]; total: number } | undefined, fallback: string) => {
    if (applied?.changed) {
      const parts: string[] = [];
      if (applied.reordered > 0) parts.push(`${applied.reordered} reordenados`);
      if (applied.added.length > 0) parts.push(`${applied.added.length} nuevos añadidos al plan (aunque no estén creados aún)`);
      toast("info", parts.length ? `Plan aplicado automáticamente: ${parts.join(" · ")}.` : "Plan aplicado automáticamente.");
      useMentor.setState((s) => ({ planVersion: s.planVersion + 1 }));
      onPlanUpdated?.();
    } else {
      toast("info", fallback);
    }
  };
  const savePlan = async () => {
    setBusy(true);
    try {
      const r = await api.mentorScopeReview({ planId, subplanId, groupId, planReview: planDraft, applyPlanReview: true });
      notifyApplied(r.applied, "Plan revisado guardado para esta materia (el orden y los temas ya coincidían).");
    }
    catch (e) { toast("error", (e as Error).message); } finally { setBusy(false); }
  };
  const applySavedPlan = async () => {
    setBusy(true);
    try {
      const r = await api.mentorScopeReview({ planId, subplanId, groupId, applyPlanReview: true });
      notifyApplied(r.applied, "El temario del plan ya coincide con el plan guardado.");
    }
    catch (e) { toast("error", (e as Error).message); } finally { setBusy(false); }
  };
  const parsePatchInput = (raw: string): { label?: string; ops: AiPlanOp[] } => {
    const cleaned = raw.trim().replace(/^```(?:json)?\s*/i, "").replace(/\s*```$/i, "").trim();
    const parsed = JSON.parse(cleaned) as { label?: string; ops?: AiPlanOp[] } | AiPlanOp[];
    const ops = Array.isArray(parsed) ? parsed : Array.isArray(parsed?.ops) ? parsed.ops : [];
    if (!ops.length) throw new Error("El JSON debe incluir un array «ops» con al menos una operación.");
    return { label: Array.isArray(parsed) ? undefined : parsed.label, ops };
  };
  const runAiVerify = async () => {
    setBusy(true);
    try {
      const r = await api.mentorPlanAiInspect({ planId, subplanId, groupId });
      setAiVerify(r.verification);
      toast(r.verification.ok ? "info" : "error", r.verification.ok ? `Plan válido: ${r.verification.totalTopics} temas (${r.verification.uncreatedCount ?? 0} sin crear en disco).` : `Se encontraron ${r.verification.issues.length} hallazgo(s).`);
    } catch (e) { toast("error", (e as Error).message); } finally { setBusy(false); }
  };
  const runAiPatch = async (dryRun: boolean) => {
    setBusy(true);
    try {
      const parsed = parsePatchInput(patchDraft);
      const r = await api.mentorPlanAiPatch({ planId, label: parsed.label, ops: parsed.ops, dryRun });
      setAiVerify(r.verification);
      const details = [
        `${dryRun ? "[SIMULACIÓN] " : ""}${r.summary}`,
        ...(r.added.length ? [`Añadidos (${r.added.length}): ${r.added.map((f) => f.split("/").pop()).join(", ")}`] : []),
        ...(r.moved.length ? [`Movidos (${r.moved.length}): ${r.moved.map((f) => f.split("/").pop()).join(", ")}`] : []),
        ...(r.removed.length ? [`Quitados (${r.removed.length}): ${r.removed.map((f) => f.split("/").pop()).join(", ")}`] : []),
        ...(r.warnings.length ? [`Avisos: ${r.warnings.join(" · ")}`] : []),
      ].join("\n");
      setPatchReport(details);
      if (!dryRun && r.changed) {
        useMentor.setState((s) => ({ planVersion: s.planVersion + 1 }));
        onPlanUpdated?.();
      }
      toast("info", dryRun ? "Simulación completada (no se guardó nada)." : r.summary);
    } catch (e) { toast("error", (e as Error).message); } finally { setBusy(false); }
  };
  const copyFastAiPrompt = () => {
    const brief = plan?.subplans?.length ? buildAiPlanBrief(plan as never, { subplanId, groupId, includeTopics: true }) : null;
    const prompt = buildAiFastRoutePrompt({
      planId,
      planName: plan?.name,
      subplanId,
      groupId,
      scopeTitle: title,
      briefJson: brief ? JSON.stringify(brief, null, 2) : undefined,
    });
    void copyText(prompt).then((ok) => toast(ok ? "info" : "error", ok ? "Prompt de ruta rápida IA copiado (listo para pegar)." : "No se pudo copiar."));
  };
  const keyBytes = new TextEncoder().encode(`${subplanId}\0${groupId ?? ""}`);
  const key = btoa(String.fromCharCode(...keyBytes)).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
  const file = `.notevault/mentor/scope-reviews/${planId}/${key}.json`;
  const pre = plan?.preconditions;
  const diagnostics = scopePlanDiagnostics(plan, subplanId, groupId);
  const reviewBatchCount = (() => { try { return buildPlanReviewBatches(plan).length; } catch { return null; } })();
  const runReview = async () => {
    setBusy(true);
    try {
      const batches = buildPlanReviewBatches(plan);
      const scope = topics.map((t) => `${t.title} (${t.folder})${t.route === "skipped" ? " [excluido]" : ""}`).join("\n");
      // Preflight antes de gastar llamadas: nunca recortar el temario en silencio.
      reviewSynthesisPrompt(title, scope, diagnostics, []);
      const answers: string[] = [];
      for (const [i, batch] of batches.entries()) {
        setReviewProgress(`Revisando bloque ${i + 1} de ${batches.length}…`);
        const result = await api.mentorMethodologyReview({ prompt: reviewBatchPrompt(batch, i, batches.length, title) });
        if (!result.aiConfigured) { toast("info", "Configura una IA en Ajustes o usa el prompt externo para revisar el plan."); return; }
        if (!result.text?.trim()) throw new Error(`La IA no devolvió resultados para el bloque ${i + 1}.`);
        if (result.text.length > 4_000) throw new Error(`La respuesta del bloque ${i + 1} es demasiado extensa para verificar el plan sin recortes.`);
        answers.push(result.text);
      }
      let parts = answers;
      while (parts.length > 8) {
        const combined: string[] = [];
        for (let i = 0; i < parts.length; i += 8) {
          setReviewProgress(`Integrando informes ${i + 1}–${Math.min(i + 8, parts.length)} de ${parts.length}…`);
          const result = await api.mentorMethodologyReview({ prompt: reviewCombinePrompt(parts.slice(i, i + 8)) });
          if (!result.aiConfigured || !result.text?.trim()) throw new Error("No se pudo integrar un grupo de informes.");
          if (result.text.length > 4_000) throw new Error("Un informe integrado es demasiado extenso para continuar sin recortes.");
          combined.push(result.text);
        }
        parts = combined;
      }
      setReviewProgress("Integrando los resultados…");
      const result = await api.mentorMethodologyReview({ prompt: reviewSynthesisPrompt(title, scope, diagnostics, parts) });
      if (!result.aiConfigured || !result.text?.trim()) throw new Error("No se pudo integrar la revisión completa.");
      const saved = await api.mentorScopeReview({ planId, subplanId, groupId, methodology: result.text });
      setReview(saved.methodology ?? result.text); setDraft(saved.methodology ?? result.text);
      toast("info", "Revisión del plan guardada.");
    } catch (e) { toast("error", (e as Error).message); }
    finally { setReviewProgress(""); setBusy(false); }
  };
  const branches = Object.entries(pre?.branches ?? {}).flatMap(([subject, items]) => items.map((item) => `${subject}: ${item}`));
  const area = (plan?.subplans ?? []).find((item) => item.id === subplanId);
  const context = `Plan: ${plan?.name ?? plan?.id ?? "Plan de estudio"}\nObjetivo general declarado: ${pre?.freeObjective || "No declarado"}\nObjetivo del área: ${objective || "No declarado"}\nMateria: ${title}\nStack y ramas incluidas: ${branches.join("; ") || "No especificado en el plan"}\nRamas excluidas: ${pre?.branchExcluded?.join(", ") || "No especificadas"}\nNivel declarado: ${Object.entries(pre?.levels ?? {}).map(([name, level]) => `${name}: ${level}`).join(", ") || "No declarado"}\nAlcance y preferencias: ${[pre?.notes, area?.notes, plan?.rationale].filter(Boolean).join(" ") || "No especificado"}\nPeriodo y dedicación: ${plan?.start ?? ""} a ${plan?.end ?? ""}; ${plan?.hoursPerWeek ?? "no especificadas"} horas por semana\nTemario actual:\n${topics.map((t, i) => `${i + 1}. ${t.title} (${t.folder})${t.route === "skipped" ? " [excluido]" : ""}`).join("\n") || "Sin temas"}`;
  const otherAreas = (plan?.subplans ?? []).map((sub) => `- ${sub.area}: ${sub.objective}; asignaturas: ${(sub.groups ?? []).map((group) => group.title).join(", ") || "sin grupos"}`).join("\n");
  const relatedContext = `\n\n## Resto de la ruta y fuentes obligatorias\n${otherAreas}\nLee el plan completo en .notevault/mentor/plans/${planId}.json, incluidos los temas activos, grupos, objetivos, prerrequisitos y temas omitidos; inspecciona también los documentos disponibles en .notevault/mentor/scope-reviews/${planId}/ y relaciona cada propuesta con sus áreas y asignaturas. Si no tienes acceso a estos archivos, dilo y solicita su contenido: no supongas que un tema no existe. Distingue lo que ya está cubierto, los vacíos reales y el contenido que pertenece mejor a otra asignatura. Identifica los prerequisitos entre rutas y el punto apropiado para estudiar cada tema. No limites la revisión a los títulos actuales: propone los fundamentos necesarios para cumplir el objetivo, pero evita duplicados y temas fuera del alcance. Consulta fuentes técnicas primarias actuales cuando dispongas de búsqueda y cita las que uses.`;
  const createPrompt = `Crea un plan completo desde cero para este alcance. ${context}${relatedContext}\nDiseña la secuencia empezando desde cero absoluto (sin asumir conocimientos previos) e incluyendo TODOS los temas necesarios, incluso los que todavía no existen en la bóveda. Escribe cada tema en formato de lista \`- **Título** — \`Espacio/Área/Carpeta\`\` (en el orden exacto de aprendizaje) y explica brevemente qué es, por qué está en esa posición y sus prerrequisitos. Guarda el resultado como planReview en ${file}, preservando las demás propiedades JSON y usando planUpdatedAt con la fecha actual. Al guardar o aplicar el plan en NoteVault, la app reorganiza los temas automáticamente e incluye también los temas nuevos aunque sus carpetas no se hayan creado todavía. Usa el contexto disponible y no supongas frameworks ni nivel no declarados; pregunta solo si falta información imprescindible.`;
  const verifyPrompt = `Audita la cobertura, el orden y la metodología de este plan de estudio, desde el nivel inicial declarado hasta el objetivo final. ${context}${relatedContext}\n\nDiagnóstico de capacidad disponible:\n${diagnostics.join("\n") || "Sin sobrecargas detectadas en el alcance con los datos disponibles."}\n\nPlan actual:\n${planDraft || "No existe un plan revisado; indícalo."}\n\nMetodología existente:\n${review || "No especificada"}\nUsa conocimiento disponible, fuentes web fiables cuando tengas acceso y materiales del usuario. Revisa todos los temas del alcance y sus dependencias frente al objetivo y al plan completo. Identifica vacíos, duplicados y temas prematuros; distingue lo que ya se enseña en otras asignaturas. Para Python comprueba explícitamente ejecución y fundamentos desde cero, datos, funciones, módulos, pruebas, archivos, backend y APIs y una progresión avanzada cuando el objetivo lo requiera. Propón un orden por etapas, actividades y criterios verificables, distinguiendo lo necesario para el plazo del plan de lo que requiere estudio posterior. Evalúa cómo se enseña, practica, repasa y comprueba cada concepto; explica las limitaciones y mejoras. Distingue hechos comprobados de recomendaciones, cita las fuentes consultadas y pregunta cuando falte contexto. Guarda la evaluación en la propiedad methodology de ${file}, preservando los demás campos y actualizando updatedAt. No alteres los temas ni el orden.`;
  const topicDescription = (topic: ScopeTopic) => {
    const lines = planDraft.split("\n");
    const i = lines.findIndex((line) => line.includes(topic.title));
    return i < 0 ? "Sin justificación guardada todavía." : lines[i]!.replace(/^\s*\d+[.)]\s*/, "").replace(/\*\*/g, "");
  };
  const changeFolder = async (folder: string, kind: "rename" | "move") => {
    const name = folder.split("/").pop() ?? folder;
    const target = kind === "rename" ? await askText("Nuevo nombre de la carpeta", name, "Renombrar") : await askText("Carpeta de destino relativa a la bóveda", folder.split("/").slice(0, -1).join("/"), "Mover");
    if (target === null || (kind === "rename" && !target.trim())) return;
    setBusy(true);
    try {
      const result = kind === "rename" ? await api.rename(folder, target.trim()) : await api.move(folder, target.trim());
      if (result.path !== folder) {
        useApp.getState().pathRenamed(folder, result.path);
        useApp.getState().refreshTree();
        useMentor.setState((s) => ({ planVersion: s.planVersion + 1 }));
        toast("info", "Carpeta y referencias del plan actualizadas.");
      } else toast("info", "La carpeta no cambió.");
    } catch (e) { toast("error", (e as Error).message); }
    finally { setBusy(false); }
  };
  return <><GhostButton large="md" onClick={() => setOpen(true)}>Verificar plan</GhostButton>{open && <Modal title={`Plan · ${title}`} onClose={() => setOpen(false)} width={1100}>
    <div className="space-y-4">{diagnostics.length > 0 && <div role="status" className="rounded-lg border border-warn/40 bg-panel p-3 text-sm text-warn"><strong>Distribución a revisar</strong>{diagnostics.map((message) => <p key={message}>{message}</p>)}</div>}<div><p className="text-xs uppercase tracking-wider text-accent-text">Plan de estudio / {title}</p><p className="mt-1 text-sm text-dim">Objetivo: {objective || "Sin objetivo definido"}</p></div>
    <div role="tablist" aria-label="Plan de estudio" className="flex flex-wrap gap-2 border-b border-line pb-2"><button type="button" role="tab" aria-selected={tab === "creacion"} onClick={() => setTab("creacion")} className={tab === "creacion" ? "rounded-lg bg-accent-soft px-3 py-2 text-accent-text" : "px-3 py-2 text-dim"}>Creación del plan</button><button type="button" role="tab" aria-selected={tab === "verificacion"} onClick={() => setTab("verificacion")} className={tab === "verificacion" ? "rounded-lg bg-accent-soft px-3 py-2 text-accent-text" : "px-3 py-2 text-dim"}>Verificación</button><button type="button" role="tab" aria-selected={tab === "ia-rapida"} onClick={() => setTab("ia-rapida")} className={tab === "ia-rapida" ? "rounded-lg bg-accent-soft px-3 py-2 text-accent-text" : "px-3 py-2 text-dim"}>Ruta rápida IA</button></div>
    {tab === "creacion" ? <section className="space-y-3" role="tabpanel"><div className="flex flex-wrap items-center justify-between gap-2"><h3 className="font-semibold text-text">Temario actual · {topics.filter((t) => t.route !== "skipped").length} temas</h3><div className="flex flex-wrap gap-2"><GhostButton onClick={() => void copyText(createPrompt).then((ok) => toast(ok ? "info" : "error", ok ? "Prompt de creación copiado." : "No se pudo copiar."))}>Copiar prompt para crear plan</GhostButton>{planDraft.trim() && <GhostButton disabled={busy} onClick={() => void applySavedPlan()}>Sincronizar orden y temas</GhostButton>}<GhostButton onClick={() => setEditing((v) => !v)}>{editing ? "Terminar edición" : "Modificar plan"}</GhostButton>{editing && onAddTopics && <GhostButton onClick={() => { setOpen(false); onAddTopics(); }}>Añadir temas</GhostButton>}</div></div><ol className="max-h-[45vh] space-y-2 overflow-auto">{topics.filter((t) => editing || t.route !== "skipped").map((t, i) => <li key={t.folder} className="rounded-lg border border-line bg-panel p-3"><p className="font-semibold text-text">{i + 1}. {t.title}</p><p className="mt-1 break-words text-xs text-dim">{topicDescription(t)}</p>{(() => { const tag = timeTagOf(times?.get(t.folder), rows.find((r) => r.folder === t.folder)?.completed ?? false, today, started); return tag && <div className="mt-2"><TimeChip time={tag} /></div>; })()}<TopicArtifacts topic={t} row={rows.find((r) => r.folder === t.folder)} />{editing && rows.find((r) => r.folder === t.folder)?.exists && <div className="mt-2 flex flex-wrap gap-2"><GhostButton disabled={busy} onClick={() => void changeFolder(t.folder, "rename")}>Renombrar carpeta</GhostButton><GhostButton disabled={busy} onClick={() => void changeFolder(t.folder, "move")}>Mover carpeta</GhostButton></div>}{editing && onMove && (["up", "down"] as const).map((direction) => <button key={direction} type="button" disabled={busy} aria-label={`${direction === "up" ? "Subir" : "Bajar"} ${t.title}`} onClick={() => { setBusy(true); void onMove(t.folder, direction).catch((e: Error) => toast("error", e.message)).finally(() => setBusy(false)); }} className="mr-2 mt-2 rounded border border-line px-2 py-1">{direction === "up" ? "↑" : "↓"}</button>)}{editing && onSetRoute && <GhostButton disabled={busy} onClick={() => { setBusy(true); void onSetRoute(t.folder, t.route === "skipped" ? "core" : "skipped").catch((e: Error) => toast("error", e.message)).finally(() => setBusy(false)); }}>{t.route === "skipped" ? "Restaurar a la ruta" : "Quitar de la ruta"}</GhostButton>}</li>)}</ol><details className="rounded-lg border border-line p-3"><summary className="cursor-pointer text-sm text-dim">Ver o editar el resultado guardado</summary><p className="mt-2 text-xs text-faint">Al guardar, la app reorganiza los temas de esta asignatura e incluye los temas nuevos aunque sus carpetas no existan todavía.</p><label className="block text-sm text-dim">Plan y justificaciones<textarea className="mt-2 w-full rounded-lg border border-line bg-panel p-3 font-mono text-xs text-text" rows={7} value={planDraft} onChange={(e) => setPlanDraft(e.target.value)} /></label><div className="mt-2 flex flex-wrap gap-2"><GhostButton disabled={busy || !planDraft.trim()} onClick={() => void savePlan()}>Guardar y aplicar plan</GhostButton></div></details></section> : tab === "verificacion" ? <section className="space-y-3" role="tabpanel"><h3 className="font-semibold text-text">Justificación de plan</h3><p className="text-sm text-dim">Evalúa la cobertura, el orden, los prerrequisitos y la metodología del plan. Un agente puede guardar el resultado en la bóveda.</p><div className="flex flex-wrap gap-2"><GhostButton onClick={() => void runReview()} disabled={busy}>Revisar plan con IA</GhostButton><GhostButton onClick={() => void copyText(verifyPrompt).then((ok) => toast(ok ? "info" : "error", ok ? "Prompt de verificación copiado." : "No se pudo copiar."))}>Copiar prompt de verificación</GhostButton></div><p className="text-xs text-dim">La revisión con IA analiza todos los títulos y rutas en bloques; no lee el contenido de las notas ni consulta fuentes externas. Requiere una IA configurada y {reviewBatchCount === null ? "varias llamadas" : `${reviewCallCount(reviewBatchCount)} llamadas en total`}.</p>{reviewProgress && <p role="status" className="text-xs text-dim">{reviewProgress}</p>}<label className="block text-sm text-dim">Resultado de la verificación<textarea className="mt-2 w-full rounded-lg border border-line bg-panel p-3 font-mono text-xs text-text" rows={12} value={draft} onChange={(e) => setDraft(e.target.value)} /></label><GhostButton onClick={() => void save()} disabled={busy || !draft.trim()}>Guardar justificación</GhostButton></section> : <section className="space-y-3" role="tabpanel"><h3 className="font-semibold text-text">Ruta rápida para IAs (verificar y editar en segundos)</h3><p className="text-sm text-dim">Copia el prompt compacto para cualquier IA (ChatGPT, Claude, Antigravity, Codex) o pega aquí el parche JSON que te devuelva. Aplica cambios atómicos con respaldo automático, permite temas sin crear y sincroniza el temario maestro.</p><div className="flex flex-wrap gap-2"><GhostButton onClick={copyFastAiPrompt} disabled={busy}>Copiar prompt rápido IA</GhostButton><GhostButton onClick={() => void runAiVerify()} disabled={busy}>Verificar invariantes ahora</GhostButton></div>{aiVerify && <div role="status" className={`rounded-lg border p-3 text-xs ${aiVerify.ok ? "border-line bg-panel text-text" : "border-warn/40 bg-panel text-warn"}`}><p className="font-semibold">{aiVerify.ok ? "✓ Plan consistente" : "⚠ Hallazgos detectados"} · {aiVerify.totalTopics} temas{aiVerify.uncreatedCount !== undefined ? ` · ${aiVerify.uncreatedCount} sin crear en disco` : ""}</p>{aiVerify.issues.length > 0 && <ul className="mt-1 list-disc pl-4">{aiVerify.issues.map((it, idx) => <li key={idx}>[{it.code}] {it.message}</li>)}</ul>}</div>}<label className="block text-sm text-dim">Parche JSON de la IA (<code>{"{ \"ops\": [...] }"}</code>)<textarea className="mt-2 w-full rounded-lg border border-line bg-panel p-3 font-mono text-xs text-text" rows={10} placeholder={'{\n  "label": "Añadir tema desde cero",\n  "ops": [\n    { "op": "add", "subplanId": "' + subplanId + '", "groupId": "' + (groupId ?? "core") + '", "folder": "Programación/...", "after": "..." }\n  ]\n}'} value={patchDraft} onChange={(e) => setPatchDraft(e.target.value)} /></label><div className="flex flex-wrap gap-2"><GhostButton onClick={() => void runAiPatch(true)} disabled={busy || !patchDraft.trim()}>Simular cambios</GhostButton><GhostButton onClick={() => void runAiPatch(false)} disabled={busy || !patchDraft.trim()}>Aplicar parche IA</GhostButton></div>{patchReport && <pre className="whitespace-pre-wrap rounded-lg border border-line bg-panel p-3 text-xs text-dim">{patchReport}</pre>}</section>}</div>
  </Modal>}</>;
}

function TopicArtifacts({ topic, row }: { topic: ScopeTopic; row?: AreaTopicRow }) {
  if (!row) return <p className="mt-2 text-xs text-faint">Estado de archivos no disponible.</p>;
  const action = (label: string, exists: boolean, Icon: typeof FileText, onClick: () => void) => <button type="button" disabled={!exists} onClick={onClick} title={exists ? `Abrir ${label}` : `${label}: no creado`} aria-label={`${label}: ${exists ? "creado" : "pendiente"}`} className="inline-flex items-center gap-1 rounded border border-line px-2 py-1 text-xs disabled:opacity-50"><Icon size={14} aria-hidden />{label}: {exists ? "creado" : "pendiente"}</button>;
  return <div className="mt-2 flex flex-wrap items-center gap-2">
    {action("Teoría", row.theory, FileText, () => void openTopicNote(topic.folder))}
    {action("Canvas", row.canvas, Network, () => void openTopicCanvas(topic.folder))}
    {action("Práctica", row.manifest, Dumbbell, () => void openTopic(topic.folder))}
    <span className="text-xs text-dim">Ejercicios: {row.exercises}</span>
    {action("Carpeta", row.exists, FolderOpen, () => useApp.getState().showFolder(topic.folder))}
  </div>;
}
