/**
 * Wizard modal to link a Mentor Plan (or a specific Area -> Phase) to Goals.
 * - Mode 1 ("representative"): 1 Representative Goal for the whole Mentor Plan
 *   (Areas as parent submetas, Phases as child submetas with live `topic_links`).
 * - Mode 2 ("per_phase"): Converts each Phase of a chosen Area into its own Goal.
 * - Submeta mode (`targetGoalId`): Connects a new submeta inside an existing Goal
 *   directly to a Mentor `Area -> Phase` so it auto-completes at 100% mastery.
 */

import { CheckCircle2, GraduationCap, Layers, Loader2, Sparkles, X } from "lucide-react";
import { useEffect, useMemo, useState } from "react";
import { api } from "../../lib/bridge";
import {
  buildPerPhaseGoals,
  buildRepresentativePlanGoal,
  extractMentorPlanStructure,
  type MentorLinkDraftGoal,
} from "../../lib/mentorGoalSync";
import type { MentorPlan, MentorPlanListRow } from "../../lib/types";
import { useApp } from "../../store/app";
import { useGoals } from "../../store/goals";
import { GhostButton, inputBase, PrimaryButton } from "../common/forms";
import { cn, DialogBox } from "../ui";

interface LinkMentorPlanDialogProps {
  open: boolean;
  onClose: () => void;
  /** If provided, adds a single phase-linked submeta inside this Goal instead of creating a new Goal */
  targetGoalId?: string;
  targetParentId?: string;
}

export function LinkMentorPlanDialog({
  open,
  onClose,
  targetGoalId,
  targetParentId = "",
}: LinkMentorPlanDialogProps) {
  const toast = useApp((s) => s.toast);
  const loadAll = useGoals((s) => s.loadAll);
  const openGoal = useGoals((s) => s.open);
  const refreshAfterWrite = useGoals((s) => s.refreshAfterWrite);
  const areas = useGoals((s) => s.areas);

  const [plans, setPlans] = useState<MentorPlanListRow[]>([]);
  const [selectedPlanId, setSelectedPlanId] = useState<string>("");
  const [plan, setPlan] = useState<MentorPlan | null>(null);
  const [loading, setLoading] = useState(false);
  const [saving, setSaving] = useState(false);

  const [mode, setMode] = useState<"representative" | "per_phase">("representative");
  const [selectedSubplanId, setSelectedSubplanId] = useState<string>("");
  const [selectedPhaseKey, setSelectedPhaseKey] = useState<string>("");
  const [goalAreaId, setGoalAreaId] = useState<string>("");

  useEffect(() => {
    if (!open) return;
    let alive = true;
    setLoading(true);
    void api
      .mentorPlanList()
      .then((list) => {
        if (!alive) return;
        const active = list.filter((p) => !p.archived);
        setPlans(active);
        const firstId = active[0]?.id ?? "";
        setSelectedPlanId(firstId);
      })
      .catch((err) => {
        if (alive) toast("error", (err as Error).message);
      })
      .finally(() => {
        if (alive) setLoading(false);
      });
    return () => {
      alive = false;
    };
  }, [open, toast]);

  useEffect(() => {
    if (!open || !selectedPlanId) {
      setPlan(null);
      return;
    }
    let alive = true;
    setLoading(true);
    void api
      .mentorPlanGet(selectedPlanId)
      .then((res) => {
        if (!alive) return;
        const p = (res as { plan?: MentorPlan } | MentorPlan);
        const resolved = "plan" in p && p.plan ? p.plan : (p as MentorPlan);
        setPlan(resolved);
        const extracted = extractMentorPlanStructure(resolved);
        const firstSub = extracted[0]?.subplanId ?? "";
        setSelectedSubplanId(firstSub);
        setSelectedPhaseKey(extracted[0]?.phases[0]?.key ?? "");
      })
      .catch((err) => {
        if (alive) toast("error", (err as Error).message);
      })
      .finally(() => {
        if (alive) setLoading(false);
      });
    return () => {
      alive = false;
    };
  }, [open, selectedPlanId, toast]);

  const extractedAreas = useMemo(() => (plan ? extractMentorPlanStructure(plan) : []), [plan]);
  const activeArea = useMemo(
    () => extractedAreas.find((a) => a.subplanId === selectedSubplanId) ?? extractedAreas[0],
    [extractedAreas, selectedSubplanId],
  );
  const activePhase = useMemo(
    () => activeArea?.phases.find((p) => p.key === selectedPhaseKey) ?? activeArea?.phases[0],
    [activeArea, selectedPhaseKey],
  );

  if (!open) return null;

  const persistDraftGoal = async (draft: MentorLinkDraftGoal): Promise<string> => {
    const created = await api.goalsCreate({
      name: draft.name,
      description: draft.description,
      area: goalAreaId,
      start: draft.start,
      end: draft.end,
      icon: draft.icon,
      colour: draft.colour,
    });
    const gid = created.id;
    for (const item of draft.items) {
      const parentItem = await api.goalItemCreate(gid, item.name, "", {
        category: item.category,
        topic_links: item.topic_links,
        notes: item.notes,
        repeat: item.repeat,
        due_time: item.due_time,
        duration_min: item.duration_min,
      });
      if (item.children && item.children.length > 0) {
        for (const child of item.children) {
          await api.goalItemCreate(gid, child.name, parentItem.id, {
            category: child.category,
            topic_links: child.topic_links,
            notes: child.notes,
            repeat: child.repeat,
            due_time: child.due_time,
            duration_min: child.duration_min,
          });
        }
      }
    }
    return gid;
  };

  const handleConfirm = async () => {
    if (!plan) return;
    setSaving(true);
    try {
      if (targetGoalId) {
        if (!activePhase) {
          toast("error", "Selecciona una fase válida de Mentor.");
          return;
        }
        await api.goalItemCreate(
          targetGoalId,
          `${activePhase.areaName} · ${activePhase.phaseName}`,
          targetParentId,
          {
            category: activePhase.areaName,
            topic_links: activePhase.topicFolders,
            notes: `Conectada a Mentor (${activePhase.topics.length} temas). Se autocompleta al cumplir el 100% de requisitos en Mentor.`,
          },
        );
        await refreshAfterWrite();
        toast("info", `Submeta vinculada a «${activePhase.areaName} · ${activePhase.phaseName}».`);
        onClose();
        return;
      }

      if (mode === "representative") {
        const draft = buildRepresentativePlanGoal(plan);
        const gid = await persistDraftGoal(draft);
        await loadAll();
        toast("info", `Meta representativa «${draft.name}» creada y vinculada a Mentor.`);
        onClose();
        void openGoal(gid);
      } else {
        if (!activeArea) return;
        const drafts = buildPerPhaseGoals(plan, activeArea.subplanId);
        let firstId = "";
        for (const d of drafts) {
          const gid = await persistDraftGoal(d);
          if (!firstId) firstId = gid;
        }
        await loadAll();
        toast("info", `${drafts.length} metas creadas para las fases de «${activeArea.areaName}».`);
        onClose();
        if (firstId) void openGoal(firstId);
      }
    } catch (err) {
      toast("error", (err as Error).message);
    } finally {
      setSaving(false);
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 p-4 backdrop-blur-[2px]"
      onMouseDown={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <DialogBox aria-label={targetGoalId ? "Conectar submeta con fase de Mentor" : "Vincular plan de Mentor"} onEscape={onClose}
        data-testid="link-mentor-plan-dialog"
        className="w-full max-w-xl rounded-2xl border border-line bg-panel shadow-2xl"
      >
        <div className="flex items-center justify-between border-b border-line px-5 py-3.5">
          <div className="flex items-center gap-2">
            <GraduationCap size={17} className="text-accent-text" />
            <h2 className="text-[15px] font-semibold text-text">
              {targetGoalId ? "Conectar submeta con fase de Mentor" : "Vincular plan de Mentor"}
            </h2>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="rounded-md p-1 text-dim hover:bg-hover hover:text-text"
          >
            <X size={16} />
          </button>
        </div>

        <div className="space-y-4 p-5 text-[12.5px]">
          {loading && !plan ? (
            <div className="flex items-center gap-2 py-8 justify-center text-dim">
              <Loader2 size={15} className="animate-spin" /> Cargando planes de Mentor…
            </div>
          ) : plans.length === 0 ? (
            <p className="rounded-xl border border-line bg-card p-4 text-dim">
              Aún no tienes un plan creado en Mentor. Crea primero tu plan en el módulo <strong>Mentor</strong> y luego vincúlalo aquí.
            </p>
          ) : (
            <>
              <label className="block space-y-1">
                <span className="text-[11px] font-semibold uppercase tracking-wider text-faint">Plan de Mentor</span>
                <select
                  value={selectedPlanId}
                  onChange={(e) => setSelectedPlanId(e.target.value)}
                  className={cn(inputBase, "w-full")}
                >
                  {plans.map((p) => (
                    <option key={p.id} value={p.id}>
                      {p.name || p.id} ({p.start} → {p.end})
                    </option>
                  ))}
                </select>
              </label>

              {!targetGoalId && (
                <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2">
                  <button
                    type="button"
                    onClick={() => setMode("representative")}
                    className={cn(
                      "rounded-xl border p-3 text-left transition-colors",
                      mode === "representative"
                        ? "border-accent bg-accent/10 text-text"
                        : "border-line bg-card text-dim hover:border-line-strong",
                    )}
                  >
                    <div className="flex items-center gap-1.5 font-semibold text-text">
                      <Sparkles size={13} className="text-accent-text" /> Meta representativa
                    </div>
                    <p className="mt-1 text-[11.5px] leading-snug text-dim">
                      1 Meta del plan completo con sus áreas y fases como submetas sincronizadas.
                    </p>
                  </button>

                  <button
                    type="button"
                    onClick={() => setMode("per_phase")}
                    className={cn(
                      "rounded-xl border p-3 text-left transition-colors",
                      mode === "per_phase"
                        ? "border-accent bg-accent/10 text-text"
                        : "border-line bg-card text-dim hover:border-line-strong",
                    )}
                  >
                    <div className="flex items-center gap-1.5 font-semibold text-text">
                      <Layers size={13} className="text-accent-text" /> 1 Meta por fase
                    </div>
                    <p className="mt-1 text-[11.5px] leading-snug text-dim">
                      Convierte cada fase de un área en una meta independiente con sus temas.
                    </p>
                  </button>
                </div>
              )}

              {(targetGoalId || mode === "per_phase") && extractedAreas.length > 0 && (
                <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                  <label className="block space-y-1">
                    <span className="text-[11px] font-semibold uppercase tracking-wider text-faint">Área de Mentor</span>
                    <select
                      value={activeArea?.subplanId ?? ""}
                      onChange={(e) => {
                        setSelectedSubplanId(e.target.value);
                        const next = extractedAreas.find((a) => a.subplanId === e.target.value);
                        setSelectedPhaseKey(next?.phases[0]?.key ?? "");
                      }}
                      className={cn(inputBase, "w-full")}
                    >
                      {extractedAreas.map((a) => (
                        <option key={a.subplanId} value={a.subplanId}>
                          {a.areaName} ({a.phases.length} fases)
                        </option>
                      ))}
                    </select>
                  </label>

                  {targetGoalId && activeArea && (
                    <label className="block space-y-1">
                      <span className="text-[11px] font-semibold uppercase tracking-wider text-faint">Fase a conectar</span>
                      <select
                        value={activePhase?.key ?? ""}
                        onChange={(e) => setSelectedPhaseKey(e.target.value)}
                        className={cn(inputBase, "w-full")}
                      >
                        {activeArea.phases.map((ph) => (
                          <option key={ph.key} value={ph.key}>
                            {ph.phaseName} ({ph.topics.length} temas)
                          </option>
                        ))}
                      </select>
                    </label>
                  )}
                </div>
              )}

              {!targetGoalId && areas.length > 0 && (
                <label className="block space-y-1">
                  <span className="text-[11px] font-semibold uppercase tracking-wider text-faint">Guardar en Área de Metas (opcional)</span>
                  <select
                    value={goalAreaId}
                    onChange={(e) => setGoalAreaId(e.target.value)}
                    className={cn(inputBase, "w-full")}
                  >
                    <option value="">Sin área</option>
                    {areas.map((a) => (
                      <option key={a.id} value={a.id}>
                        {a.icon} {a.name}
                      </option>
                    ))}
                  </select>
                </label>
              )}

              {/* Live auto-completion explanation */}
              <div className="flex items-start gap-2 rounded-xl border border-emerald-500/30 bg-emerald-500/10 px-3.5 py-2.5 text-[11.5px] text-emerald-100">
                <CheckCircle2 size={14} className="mt-0.5 shrink-0 text-emerald-400" />
                <span>
                  <strong>Autocompletado automático:</strong> cada submeta vinculada calcula su progreso real desde Mentor y se marca como completada automáticamente al dominar el 100% de sus temas y aprobar su examen.
                </span>
              </div>
            </>
          )}
        </div>

        <div className="flex items-center justify-end gap-2 border-t border-line px-5 py-3">
          <GhostButton onClick={onClose}>Cancelar</GhostButton>
          <PrimaryButton
            disabled={saving || !plan || plans.length === 0}
            onClick={() => void handleConfirm()}
          >
            {saving ? <Loader2 size={13} className="animate-spin" /> : <GraduationCap size={14} />}
            {targetGoalId ? "Conectar fase" : mode === "representative" ? "Crear meta representativa" : "Crear metas por fase"}
          </PrimaryButton>
        </div>
      </DialogBox>
    </div>
  );
}
