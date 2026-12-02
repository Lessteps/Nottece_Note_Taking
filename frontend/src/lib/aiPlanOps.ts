// Motor declarativo y ultra-rápido para que cualquier IA (o el usuario pegando un JSON) pueda
// inspeccionar, verificar y modificar planes/temarios de NoteVault en un solo paso sin manipular
// miles de líneas de JSON crudo. Módulo PURO: sin disco, sin red ni DOM.

import { planNeedsOrganize } from "./planOrganize.js";
import { weekRangesOf } from "./planTime.js";
import {
  applyScopePlanReview,
  isValidTopicFolder,
  type ScopeApplyPlan,
  type ScopeApplySubplan,
  type ScopeApplyTopic,
} from "./scopePlanApply.js";

export type AiPlanOp =
  | {
      op: "add";
      subplanId: string;
      groupId?: string;
      folder: string;
      title?: string;
      estMinutes?: number;
      after?: string;
      before?: string;
      atStart?: boolean;
      atEnd?: boolean;
    }
  | {
      op: "move";
      subplanId: string;
      folder: string;
      toGroup?: string;
      after?: string;
      before?: string;
      atStart?: boolean;
      atEnd?: boolean;
    }
  | {
      op: "reorder";
      subplanId: string;
      groupId?: string;
      folders: string[];
    }
  | {
      op: "remove";
      subplanId: string;
      folder: string;
    }
  | {
      op: "setRoute";
      subplanId: string;
      folder: string;
      route: "core" | "optional" | "skipped";
    }
  | {
      op: "rename";
      subplanId: string;
      folder: string;
      title: string;
    }
  | {
      op: "redistributeWeeks";
      subplanId?: string;
      clearPinned?: boolean;
    }
  | {
      op: "applyScopeReview";
      subplanId: string;
      groupId?: string;
      planReview: string;
    };

export interface AiPlanPatch {
  label?: string;
  ops: AiPlanOp[];
}

export interface AiPlanIssue {
  severity: "error" | "warn";
  code: string;
  subplanId?: string;
  message: string;
}

export interface AiPlanVerification {
  ok: boolean;
  totalTopics: number;
  uncreatedCount?: number;
  needsOrganize: boolean;
  issues: AiPlanIssue[];
}

export interface AiPlanBriefGroup {
  id: string;
  title: string;
  kind: string;
  order: number;
  count: number;
  weeks: [number, number] | null;
  topics?: Array<{ i: number; w: number; folder: string; title: string; route?: string; exists?: boolean }>;
}

export interface AiPlanBriefArea {
  id: string;
  area: string;
  objective?: string;
  phase?: { fromWeek: number; toWeek: number };
  total: number;
  groups: AiPlanBriefGroup[];
}

export interface AiPlanBrief {
  planId: string;
  name?: string;
  start: string;
  end: string;
  totalTopics: number;
  areas: AiPlanBriefArea[];
}

export interface AiPlanPatchResult<P extends ScopeApplyPlan> {
  plan: P;
  changed: boolean;
  appliedCount: number;
  added: string[];
  removed: string[];
  moved: string[];
  warnings: string[];
  summary: string;
  verification: AiPlanVerification;
}

const normPath = (raw: string): string =>
  raw
    .trim()
    .replace(/\\/g, "/")
    .replace(/^\/+|\/+$/g, "")
    .replace(/\/+/g, "/");

function slug(raw: string): string {
  return raw
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "");
}

function makeTopicId(areaId: string | undefined, folder: string): string {
  const base = folder.split("/").pop() ?? folder;
  const prefix = areaId ? slug(areaId) : "topic";
  return `${prefix}.${slug(base)}`;
}

function rebuildWeeks(plan: Pick<ScopeApplyPlan, "start" | "end">, sub: ScopeApplySubplan): ScopeApplySubplan["weeks"] {
  const ranges = weekRangesOf(plan.start, plan.end);
  if (!ranges.length) return sub.weeks;
  return ranges.map((r) => {
    const inWeek = sub.topics.filter(
      (t) => t.route !== "skipped" && Math.min(ranges.length, Math.max(1, Math.round(t.targetWeek) || 1)) === r.week,
    );
    const prev = sub.weeks.find((w) => w.week === r.week);
    return {
      week: r.week,
      start: r.start,
      end: r.end,
      topics: inWeek.map((t) => t.folder),
      minutes: inWeek.reduce((n, t) => n + (Number(t.estMinutes) || 0), 0),
      capacityMinutes: prev?.capacityMinutes ?? 0,
    };
  });
}

function distributeSubplanWeeks(
  plan: Pick<ScopeApplyPlan, "start" | "end">,
  sub: ScopeApplySubplan,
  clearPinned = true,
): ScopeApplySubplan {
  const totalWeeks = Math.max(1, weekRangesOf(plan.start, plan.end).length);
  const fromW = Math.max(1, Math.min(totalWeeks, sub.phase?.fromWeek ?? 1));
  const toW = Math.max(fromW, Math.min(totalWeeks, sub.phase?.toWeek ?? totalWeeks));
  const span = Math.max(1, toW - fromW + 1);
  // Ordenar por grupo primero para garantizar monotonía entre asignaturas
  const groups = [...(sub.groups ?? [])].sort((a, b) => a.order - b.order);
  const groupOrder = new Map(groups.map((g, idx) => [g.id, idx]));
  const ordered = groups.length
    ? [...sub.topics].sort((a, b) => {
        const ga = groupOrder.get(a.group ?? "") ?? 999;
        const gb = groupOrder.get(b.group ?? "") ?? 999;
        return ga - gb;
      })
    : [...sub.topics];
  const n = ordered.length;
  const nextTopics: ScopeApplyTopic[] = ordered.map((t, i) => {
    const w = n > 0 ? Math.max(fromW, Math.min(toW, fromW + Math.floor((i * span) / n))) : fromW;
    const next: ScopeApplyTopic = { ...t, targetWeek: w };
    if (clearPinned && next.pinned) delete next.pinned;
    return next;
  });
  const base: ScopeApplySubplan = { ...sub, topics: nextTopics };
  return { ...base, weeks: rebuildWeeks(plan, base) };
}

function findTopicIndex(topics: readonly ScopeApplyTopic[], query: string): number {
  const q = normPath(query).toLowerCase();
  if (!q) return -1;
  const exact = topics.findIndex((t) => normPath(t.folder).toLowerCase() === q);
  if (exact >= 0) return exact;
  return topics.findIndex((t) => {
    const f = normPath(t.folder).toLowerCase();
    const base = f.split("/").pop() ?? f;
    return base === q || f.includes(q) || t.title.toLowerCase() === q;
  });
}

/** Verifica todas las invariantes críticas de un plan en <5ms. */
export function verifyPlanInvariants(
  plan: ScopeApplyPlan & { rationale?: string },
  opts: { existsOnDisk?: (folder: string) => boolean } = {},
): AiPlanVerification {
  const issues: AiPlanIssue[] = [];
  const seen = new Map<string, string>();
  let totalTopics = 0;
  let uncreatedCount = 0;

  if (plan.rationale && plan.rationale.length > 600) {
    issues.push({ severity: "warn", code: "rationale-too-long", message: `rationale tiene ${plan.rationale.length} caracteres (máximo recomendado: 600).` });
  }

  const needsOrganize = planNeedsOrganize(plan as never);
  if (needsOrganize) {
    issues.push({ severity: "error", code: "needs-organize", message: "planNeedsOrganize(plan) devolvió true: el plan dispararía auto-organización." });
  }

  for (const sub of plan.subplans) {
    const groupIds = new Set((sub.groups ?? []).map((g) => g.id));
    const groupOrder = new Map([...(sub.groups ?? [])].sort((a, b) => a.order - b.order).map((g, i) => [g.id, i]));
    let maxGroupIdx = -1;
    let groupOutOfOrder = 0;
    let weekInversions = 0;
    let prevWeek = -1;

    for (const t of sub.topics) {
      totalTopics++;
      const key = normPath(t.folder).toLowerCase();
      if (seen.has(key)) {
        issues.push({ severity: "error", code: "duplicate-topic", subplanId: sub.id, message: `Tema duplicado: ${t.folder} (ya estaba en ${seen.get(key)}).` });
      } else {
        seen.set(key, sub.id);
      }
      if (!isValidTopicFolder(t.folder)) {
        issues.push({ severity: "error", code: "invalid-folder", subplanId: sub.id, message: `Ruta de tema inválida: ${t.folder}.` });
      }
      if (groupIds.size && t.group && !groupIds.has(t.group)) {
        issues.push({ severity: "error", code: "invalid-group", subplanId: sub.id, message: `Grupo inexistente «${t.group}» en ${t.folder}.` });
      }
      if (groupOrder.size && t.group && groupOrder.has(t.group)) {
        const gi = groupOrder.get(t.group)!;
        if (gi < maxGroupIdx) groupOutOfOrder++;
        else maxGroupIdx = gi;
      }
      if (t.route !== "skipped") {
        if (prevWeek >= 0 && t.targetWeek < prevWeek) weekInversions++;
        prevWeek = t.targetWeek;
      }
      if (opts.existsOnDisk && !opts.existsOnDisk(t.folder)) uncreatedCount++;
    }

    if (groupOutOfOrder > 0) {
      issues.push({ severity: "error", code: "group-order-broken", subplanId: sub.id, message: `${sub.area}: ${groupOutOfOrder} tema(s) están fuera del bloque de su asignatura.` });
    }
    if (weekInversions > 0) {
      issues.push({ severity: "warn", code: "week-inversions", subplanId: sub.id, message: `${sub.area}: ${weekInversions} inversión(es) de targetWeek respecto al orden pedagógico.` });
    }
  }

  return {
    ok: !issues.some((i) => i.severity === "error"),
    totalTopics,
    ...(opts.existsOnDisk ? { uncreatedCount } : {}),
    needsOrganize,
    issues,
  };
}

/** Construye una vista compacta (sin arrays gigantes de `weeks`) ideal para que una IA audite un plan o asignatura. */
export function buildAiPlanBrief(
  plan: ScopeApplyPlan & { name?: string },
  opts: { subplanId?: string; groupId?: string; includeTopics?: boolean; existsOnDisk?: (folder: string) => boolean } = {},
): AiPlanBrief {
  const subs = opts.subplanId ? plan.subplans.filter((s) => s.id === opts.subplanId) : plan.subplans;
  const includeTopics = opts.includeTopics ?? Boolean(opts.subplanId || opts.groupId);
  const areas: AiPlanBriefArea[] = subs.map((s) => {
    const groupsSorted = [...(s.groups ?? [])].sort((a, b) => a.order - b.order);
    const defs = groupsSorted.length ? groupsSorted : [{ id: "core", title: s.area, kind: "knowledge", order: 100 }];
    const wantedDefs = opts.groupId ? defs.filter((g) => g.id === opts.groupId) : defs;
    const groups: AiPlanBriefGroup[] = wantedDefs.map((g) => {
      const items = s.topics.filter((t) => (!s.groups?.length ? true : (t.group ?? defs[0]!.id) === g.id));
      const weeks: [number, number] | null = items.length
        ? [Math.min(...items.map((t) => t.targetWeek)), Math.max(...items.map((t) => t.targetWeek))]
        : null;
      return {
        id: g.id,
        title: g.title,
        kind: g.kind,
        order: g.order,
        count: items.length,
        weeks,
        ...(includeTopics
          ? {
              topics: items.map((t, i) => ({
                i: i + 1,
                w: t.targetWeek,
                folder: t.folder,
                title: t.title,
                ...(t.route ? { route: t.route } : {}),
                ...(opts.existsOnDisk ? { exists: opts.existsOnDisk(t.folder) } : {}),
              })),
            }
          : {}),
      };
    });
    return {
      id: s.id,
      area: s.area,
      ...(typeof (s as { objective?: unknown }).objective === "string" ? { objective: (s as { objective?: string }).objective } : {}),
      ...(s.phase ? { phase: s.phase } : {}),
      total: s.topics.length,
      groups,
    };
  });
  return {
    planId: plan.id,
    ...(plan.name ? { name: plan.name } : {}),
    start: plan.start,
    end: plan.end,
    totalTopics: plan.subplans.reduce((n, s) => n + s.topics.length, 0),
    areas,
  };
}

/** Aplica un parche declarativo de operaciones IA sobre un plan de forma atómica, pura e idempotente. */
export function applyAiPlanPatch<P extends ScopeApplyPlan>(
  plan: P,
  patch: AiPlanPatch,
  opts: { today?: string; existsOnDisk?: (folder: string) => boolean } = {},
): AiPlanPatchResult<P> {
  const ops = Array.isArray(patch?.ops) ? patch.ops : [];
  const today = opts.today ?? new Date().toISOString().slice(0, 10);
  const warnings: string[] = [];
  const added: string[] = [];
  const removed: string[] = [];
  const moved: string[] = [];
  let appliedCount = 0;

  let current: P = {
    ...plan,
    subplans: plan.subplans.map((s) => ({ ...s, topics: s.topics.map((t) => ({ ...t })) })),
  };
  const touchedSubs = new Set<string>();

  const findSub = (id: string): ScopeApplySubplan | undefined => current.subplans.find((s) => s.id === id || s.areaId === id);
  const hasFolderAnywhere = (folder: string): boolean => {
    const key = normPath(folder).toLowerCase();
    return current.subplans.some((s) => s.topics.some((t) => normPath(t.folder).toLowerCase() === key));
  };

  for (const op of ops) {
    if (!op || typeof op !== "object") continue;

    if (op.op === "add") {
      const sub = findSub(op.subplanId);
      if (!sub) { warnings.push(`add: subplan inexistente «${op.subplanId}».`); continue; }
      const folder = normPath(op.folder);
      if (!isValidTopicFolder(folder)) { warnings.push(`add: ruta inválida «${op.folder}».`); continue; }
      if (hasFolderAnywhere(folder)) { warnings.push(`add: «${folder}» ya está en el plan (omitido).`); continue; }
      const groupId = op.groupId?.trim() || sub.groups?.[0]?.id;
      if (groupId && sub.groups?.length && !sub.groups.some((g) => g.id === groupId)) {
        warnings.push(`add: grupo inexistente «${groupId}» en ${sub.id}.`);
        continue;
      }
      const title = op.title?.trim() || folder.split("/").pop() || folder;
      const groupTopics = groupId ? sub.topics.filter((t) => t.group === groupId) : sub.topics;
      const defaultWeek = groupTopics.length ? groupTopics[groupTopics.length - 1]!.targetWeek : (sub.phase?.fromWeek ?? 1);
      const fresh: ScopeApplyTopic = {
        folder,
        title,
        estMinutes: Number(op.estMinutes) > 0 ? Math.round(Number(op.estMinutes)) : 60,
        targetWeek: defaultWeek,
        ...(groupId ? { group: groupId } : {}),
        topicId: makeTopicId(sub.areaId ?? sub.id, folder),
        revisionAddedAt: today,
      };
      let insertIdx = -1;
      if (op.after) {
        const idx = findTopicIndex(sub.topics, op.after);
        if (idx >= 0) { insertIdx = idx + 1; fresh.targetWeek = sub.topics[idx]!.targetWeek; }
      } else if (op.before) {
        const idx = findTopicIndex(sub.topics, op.before);
        if (idx >= 0) { insertIdx = idx; fresh.targetWeek = sub.topics[idx]!.targetWeek; }
      } else if (op.atStart) {
        const firstIdx = groupId ? sub.topics.findIndex((t) => t.group === groupId) : 0;
        insertIdx = firstIdx >= 0 ? firstIdx : 0;
        if (sub.topics[insertIdx]) fresh.targetWeek = sub.topics[insertIdx]!.targetWeek;
      }
      if (insertIdx < 0) {
        if (groupId) {
          let last = -1;
          sub.topics.forEach((t, i) => { if (t.group === groupId) last = i; });
          insertIdx = last >= 0 ? last + 1 : sub.topics.length;
        } else {
          insertIdx = sub.topics.length;
        }
      }
      sub.topics.splice(insertIdx, 0, fresh);
      added.push(folder);
      touchedSubs.add(sub.id);
      appliedCount++;
      continue;
    }

    if (op.op === "move") {
      const sub = findSub(op.subplanId);
      if (!sub) { warnings.push(`move: subplan inexistente «${op.subplanId}».`); continue; }
      const idx = findTopicIndex(sub.topics, op.folder);
      if (idx < 0) { warnings.push(`move: tema no encontrado «${op.folder}» en ${sub.id}.`); continue; }
      const [item] = sub.topics.splice(idx, 1);
      if (op.toGroup) {
        if (sub.groups?.length && !sub.groups.some((g) => g.id === op.toGroup)) {
          sub.topics.splice(idx, 0, item!);
          warnings.push(`move: grupo inexistente «${op.toGroup}» en ${sub.id}.`);
          continue;
        }
        item!.group = op.toGroup;
      }
      let targetIdx = sub.topics.length;
      if (op.after) {
        const a = findTopicIndex(sub.topics, op.after);
        if (a >= 0) { targetIdx = a + 1; item!.targetWeek = sub.topics[a]!.targetWeek; }
      } else if (op.before) {
        const b = findTopicIndex(sub.topics, op.before);
        if (b >= 0) { targetIdx = b; item!.targetWeek = sub.topics[b]!.targetWeek; }
      } else if (op.atStart) {
        const first = item!.group ? sub.topics.findIndex((t) => t.group === item!.group) : 0;
        targetIdx = first >= 0 ? first : 0;
      } else if (op.atEnd && item!.group) {
        let last = -1;
        sub.topics.forEach((t, i) => { if (t.group === item!.group) last = i; });
        targetIdx = last >= 0 ? last + 1 : sub.topics.length;
      }
      sub.topics.splice(targetIdx, 0, item!);
      moved.push(item!.folder);
      touchedSubs.add(sub.id);
      appliedCount++;
      continue;
    }

    if (op.op === "reorder") {
      const sub = findSub(op.subplanId);
      if (!sub) { warnings.push(`reorder: subplan inexistente «${op.subplanId}».`); continue; }
      const inScope = (t: ScopeApplyTopic) => !op.groupId || t.group === op.groupId;
      const scope = sub.topics.filter(inScope);
      const byKey = new Map(scope.map((t) => [normPath(t.folder).toLowerCase(), t]));
      const ordered: ScopeApplyTopic[] = [];
      const used = new Set<string>();
      for (const raw of op.folders ?? []) {
        const k = normPath(raw).toLowerCase();
        const hit = byKey.get(k);
        if (hit && !used.has(k)) { used.add(k); ordered.push(hit); }
      }
      for (const t of scope) {
        const k = normPath(t.folder).toLowerCase();
        if (!used.has(k)) { used.add(k); ordered.push(t); }
      }
      const weeks = scope.map((t) => t.targetWeek).sort((a, b) => a - b);
      const finalized = ordered.map((t, i) => {
        const tw = weeks[i] ?? weeks[weeks.length - 1] ?? t.targetWeek;
        const next: ScopeApplyTopic = { ...t, targetWeek: tw };
        if (next.pinned && tw !== t.targetWeek) delete next.pinned;
        return next;
      });
      if (!op.groupId) {
        sub.topics = finalized;
      } else {
        const firstIdx = sub.topics.findIndex(inScope);
        const others = sub.topics.filter((t) => !inScope(t));
        const beforeCount = firstIdx < 0 ? others.length : sub.topics.slice(0, firstIdx).filter((t) => !inScope(t)).length;
        sub.topics = [...others.slice(0, beforeCount), ...finalized, ...others.slice(beforeCount)];
      }
      touchedSubs.add(sub.id);
      appliedCount++;
      continue;
    }

    if (op.op === "remove") {
      const sub = findSub(op.subplanId);
      if (!sub) { warnings.push(`remove: subplan inexistente «${op.subplanId}».`); continue; }
      const idx = findTopicIndex(sub.topics, op.folder);
      if (idx < 0) { warnings.push(`remove: tema no encontrado «${op.folder}» en ${sub.id}.`); continue; }
      const [del] = sub.topics.splice(idx, 1);
      removed.push(del!.folder);
      touchedSubs.add(sub.id);
      appliedCount++;
      continue;
    }

    if (op.op === "setRoute") {
      const sub = findSub(op.subplanId);
      if (!sub) { warnings.push(`setRoute: subplan inexistente «${op.subplanId}».`); continue; }
      const idx = findTopicIndex(sub.topics, op.folder);
      if (idx < 0) { warnings.push(`setRoute: tema no encontrado «${op.folder}» en ${sub.id}.`); continue; }
      const t = sub.topics[idx]!;
      if (op.route === "core") delete t.route;
      else t.route = op.route;
      touchedSubs.add(sub.id);
      appliedCount++;
      continue;
    }

    if (op.op === "rename") {
      const sub = findSub(op.subplanId);
      if (!sub) { warnings.push(`rename: subplan inexistente «${op.subplanId}».`); continue; }
      const idx = findTopicIndex(sub.topics, op.folder);
      if (idx < 0) { warnings.push(`rename: tema no encontrado «${op.folder}» en ${sub.id}.`); continue; }
      const title = op.title.trim();
      if (!title) { warnings.push(`rename: título vacío para «${op.folder}».`); continue; }
      sub.topics[idx]!.title = title;
      touchedSubs.add(sub.id);
      appliedCount++;
      continue;
    }

    if (op.op === "redistributeWeeks") {
      const targets = op.subplanId ? current.subplans.filter((s) => s.id === op.subplanId || s.areaId === op.subplanId) : current.subplans;
      const clearPinned = op.clearPinned !== false;
      current = {
        ...current,
        subplans: current.subplans.map((s) => (targets.some((t) => t.id === s.id) ? distributeSubplanWeeks(current, s, clearPinned) : s)),
      };
      for (const t of targets) touchedSubs.add(t.id);
      appliedCount++;
      continue;
    }

    if (op.op === "applyScopeReview") {
      const res = applyScopePlanReview(current, {
        subplanId: op.subplanId,
        ...(op.groupId ? { groupId: op.groupId } : {}),
        planReview: op.planReview,
        today,
      });
      if (res.changed) {
        current = res.plan;
        added.push(...res.added);
        touchedSubs.add(op.subplanId);
        appliedCount++;
      }
      continue;
    }
  }

  // Reconstruir `weeks` en todos los subplanes tocados
  if (touchedSubs.size > 0) {
    current = {
      ...current,
      updatedAt: new Date().toISOString(),
      subplans: current.subplans.map((s) => (touchedSubs.has(s.id) ? { ...s, weeks: rebuildWeeks(current, s) } : s)),
    };
  }

  const changed = appliedCount > 0;
  const verification = verifyPlanInvariants(current as ScopeApplyPlan & { rationale?: string }, opts);
  const parts: string[] = [];
  if (added.length) parts.push(`+${added.length} añadidos`);
  if (moved.length) parts.push(`${moved.length} movidos`);
  if (removed.length) parts.push(`-${removed.length} quitados`);
  const summary = changed
    ? `Parche IA aplicado (${appliedCount} ops${parts.length ? `: ${parts.join(", ")}` : ""}).`
    : "El parche IA no produjo cambios.";

  return { plan: changed ? current : plan, changed, appliedCount, added, removed, moved, warnings, summary, verification };
}

/** Genera un prompt ultra-directo para que cualquier IA verifique o modifique el plan usando el formato JSON de parche o la CLI `ai-plan.mjs`. */
export function buildAiFastRoutePrompt(opts: {
  planId: string;
  planName?: string;
  subplanId?: string;
  groupId?: string;
  scopeTitle?: string;
  briefJson?: string;
}): string {
  const scopeLine = opts.subplanId
    ? `Alcance: subplanId="${opts.subplanId}"${opts.groupId ? `, groupId="${opts.groupId}"` : ""}${opts.scopeTitle ? ` (${opts.scopeTitle})` : ""}.`
    : "Alcance: plan completo.";
  return [
    `# Ruta rápida IA — Verificar y editar plan de NoteVault (${opts.planName ?? opts.planId})`,
    "",
    scopeLine,
    "",
    "## Reglas obligatorias",
    "1. NO recortes ni excluyas temas por sobrecarga de calendario: conserva todos los temas activos.",
    "2. Todo temario debe empezar desde cero absoluto (sin asumir conocimientos previos) e incluir todos los temas necesarios.",
    "3. Puedes añadir temas cuyas carpetas/notas todavía NO existan en la bóveda (NO crees carpetas ni notas salvo que se pida explícitamente).",
    "",
    "## Modo 1 — Si tienes acceso a terminal / archivos (tarda < 1 segundo)",
    `Lee \`.notevault/mentor/AI_PLAN_ROUTE.md\` y usa la CLI rápida:`,
    `- Inspeccionar: \`node tools/ai-plan.mjs inspect --plan ${opts.planId}${opts.subplanId ? ` --area ${opts.subplanId}` : ""}${opts.groupId ? ` --group ${opts.groupId}` : ""}\``,
    `- Verificar invariantes: \`node tools/ai-plan.mjs verify --plan ${opts.planId}\``,
    `- Aplicar cambios atómicos (actualiza plan, semanas y 00 Master syllabus): \`node tools/ai-plan.mjs apply --plan ${opts.planId} --file patch.json\``,
    "",
    "## Modo 2 — Si NO tienes acceso a archivos (devuelve SOLO este JSON para pegar en NoteVault → Ruta rápida IA)",
    "```json",
    "{",
    '  "label": "Resumen breve del cambio",',
    '  "ops": [',
    `    { "op": "add", "subplanId": "${opts.subplanId ?? "s1-backend"}", "groupId": "${opts.groupId ?? "lang-python"}", "folder": "Espacio/Área/Código Título", "title": "Código Título", "after": "carpeta-o-título-ancla", "estMinutes": 60 },`,
    `    { "op": "move", "subplanId": "${opts.subplanId ?? "s1-backend"}", "folder": "carpeta-existente", "before": "otra-carpeta" },`,
    `    { "op": "reorder", "subplanId": "${opts.subplanId ?? "s1-backend"}", "groupId": "${opts.groupId ?? "lang-python"}", "folders": ["ruta-1", "ruta-2"] },`,
    `    { "op": "redistributeWeeks", "subplanId": "${opts.subplanId ?? "s1-backend"}", "clearPinned": true }`,
    "  ]",
    "}",
    "```",
    ...(opts.briefJson ? ["", "## Snapshot compacto actual", "```json", opts.briefJson, "```"] : []),
  ].join("\n");
}
