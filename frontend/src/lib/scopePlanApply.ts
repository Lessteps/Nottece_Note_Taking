// Sincronización automática entre un «plan revisado» (`planReview` en `.notevault/mentor/scope-reviews/<planId>/<key>.json`)
// y los temas reales del plan (`subplan.topics`): reorganiza los temas existentes en el orden pedagógico indicado e incluye
// automáticamente los temas nuevos propuestos aunque sus carpetas/notas todavía no existan en la bóveda.
// Módulo PURO: sin disco, sin red ni DOM.

import { weekRangesOf } from "./planTime.js";

export interface ScopeApplyTopic {
  folder: string;
  title: string;
  estMinutes: number;
  targetWeek: number;
  group?: string;
  route?: "optional" | "skipped";
  pinned?: boolean;
  completedAt?: string;
  revisionAddedAt?: string;
  topicId?: string;
}

export interface ScopeApplySubplan {
  id: string;
  area: string;
  areaId?: string;
  groups?: ReadonlyArray<{ id: string; title: string; kind: string; order: number }>;
  topics: ScopeApplyTopic[];
  weeks: Array<{ week: number; start: string; end: string; topics: string[]; minutes: number; capacityMinutes: number }>;
  phase?: { fromWeek: number; toWeek: number };
}

export interface ScopeApplyPlan {
  id: string;
  start: string;
  end: string;
  updatedAt: string;
  subplans: ScopeApplySubplan[];
}

export interface ParsedPlanTopic {
  title: string;
  folder: string;
}

export interface ApplyScopeReviewResult<P extends ScopeApplyPlan> {
  plan: P;
  changed: boolean;
  reordered: number;
  added: string[];
  total: number;
}

const normPath = (raw: string): string =>
  raw
    .trim()
    .replace(/\\/g, "/")
    .replace(/^\/+|\/+$/g, "")
    .replace(/\/+/g, "/");

const normTitle = (raw: string): string =>
  raw
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .replace(/\s+/g, " ")
    .trim();

/** Ruta relativa segura dentro de la bóveda para un tema (`Espacio/Área/Tema`). */
export function isValidTopicFolder(raw: string): boolean {
  const f = normPath(raw);
  if (!f || f.startsWith("/") || /^[A-Za-z]:/.test(f)) return false;
  const parts = f.split("/");
  if (parts.length < 3) return false;
  if (parts.some((p) => !p || p === "." || p === ".." || /[<>:"|?*]/.test(p))) return false;
  // Evitar rutas a archivos concretos sin espacios (`nota.md`, `plan.json`), sin rechazar títulos de tema como «... requirements.txt» o «... __init__.py»
  if (parts[0]!.startsWith(".")) return false;
  const last = parts[parts.length - 1]!;
  if (/^[^\s]+\.(md|json|canvas|ts|tsx|js|py|txt)$/i.test(last) || /\.(md|canvas)$/i.test(last)) return false;
  return true;
}

/** Extrae entradas ordenadas `(title, folder)` desde el Markdown de `planReview`. */
export function parseScopePlanReview(
  markdown: string,
  existing: ReadonlyArray<{ folder: string; title: string }>,
): ParsedPlanTopic[] {
  if (!markdown.trim()) return [];
  const byFolder = new Map<string, { folder: string; title: string }>();
  const byBase = new Map<string, { folder: string; title: string }>();
  const byTitle = new Map<string, { folder: string; title: string }>();
  for (const t of existing) {
    const nf = normPath(t.folder);
    byFolder.set(nf.toLowerCase(), { folder: nf, title: t.title });
    const base = nf.split("/").pop() ?? nf;
    if (!byBase.has(base.toLowerCase())) byBase.set(base.toLowerCase(), { folder: nf, title: t.title });
    const nt = normTitle(t.title);
    if (!byTitle.has(nt)) byTitle.set(nt, { folder: nf, title: t.title });
  }

  const out: ParsedPlanTopic[] = [];
  const seen = new Set<string>();
  const push = (folderRaw: string, titleRaw?: string): void => {
    const folder = normPath(folderRaw);
    if (!isValidTopicFolder(folder)) return;
    const key = folder.toLowerCase();
    if (seen.has(key)) return;
    seen.add(key);
    const hit = byFolder.get(key);
    const cleanTitle = (titleRaw ?? "")
      .replace(/\*\*/g, "")
      .replace(/\[excluido\]/gi, "")
      .replace(/^\s*[-*•]\s+/, "")
      .replace(/^\s*\d+[.)]\s+/, "")
      .replace(/\s*[—–-]\s*$/, "")
      .trim();
    const fallbackTitle = folder.split("/").pop() ?? folder;
    out.push({ folder: hit?.folder ?? folder, title: hit?.title ?? (cleanTitle || fallbackTitle) });
  };

  for (const rawLine of markdown.split(/\r?\n/)) {
    const line = rawLine.trim();
    if (!line || line.startsWith("#")) continue;
    // Ignorar listas de fuentes externas (URLs) o encabezados de tablas
    if (/^[-*•]\s.*https?:\/\//i.test(line) || line.startsWith("|")) continue;
    // Solo líneas de lista (`- ...`, `* ...`, `1. ...`, `1) ...`)
    if (!/^([-*•]|\d+[.)])\s+/.test(line)) continue;

    // 1. Formato con ruta entre backticks: `- **2.1.0 Title** — \`Programación/2.1 Python/2.1.0 Title\``
    const backtickPaths = [...line.matchAll(/`([^`\n]+)`/g)].map((m) => m[1]!).filter(isValidTopicFolder);
    if (backtickPaths.length > 0) {
      const folder = backtickPaths[0]!;
      const before = line.slice(0, line.indexOf("`" + folder + "`"));
      const bold = /\*\*([^*]+)\*\*/.exec(before)?.[1];
      push(folder, bold ?? before);
      continue;
    }

    // 2. Formato con ruta entre paréntesis: `1. 2.1.0 Title (Programación/2.1 Python/2.1.0 Title)`
    const parenMatches = [...line.matchAll(/\(([^()\n]+)\)/g)].map((m) => m[1]!).filter(isValidTopicFolder);
    if (parenMatches.length > 0) {
      const folder = parenMatches[0]!;
      const before = line.slice(0, line.indexOf("(" + folder + ")"));
      const bold = /\*\*([^*]+)\*\*/.exec(before)?.[1];
      push(folder, bold ?? before);
      continue;
    }

    // 3. Formato wikilink: `- [[2.1.0 Getting started with Python]]`
    const wiki = /\[\[([^\]|]+)(?:\|[^\]]+)?\]\]/.exec(line)?.[1]?.trim();
    if (wiki) {
      const hit = byBase.get(wiki.toLowerCase()) ?? byTitle.get(normTitle(wiki));
      if (hit) {
        push(hit.folder, hit.title);
        continue;
      }
    }

    // 4. Coincidencia exacta por título en negrita o antes de un separador `—` / `:`
    const bold = /\*\*([^*]+)\*\*/.exec(line)?.[1]?.trim();
    if (bold) {
      const hit = byTitle.get(normTitle(bold)) ?? byBase.get(bold.toLowerCase());
      if (hit) {
        push(hit.folder, hit.title);
        continue;
      }
    }
    const stripped = line.replace(/^([-*•]|\d+[.)])\s+/, "").replace(/\s*[—–:].*$/, "").trim();
    const hit = byTitle.get(normTitle(stripped)) ?? byBase.get(stripped.toLowerCase());
    if (hit) push(hit.folder, hit.title);
  }

  return out;
}

function canonicalSlug(raw: string): string {
  return raw
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "");
}

function makeTopicId(areaId: string | undefined, folder: string): string {
  const base = folder.split("/").pop() ?? folder;
  const prefix = areaId ? canonicalSlug(areaId) : "topic";
  return `${prefix}.${canonicalSlug(base)}`;
}

function rebuildWeeks(plan: Pick<ScopeApplyPlan, "start" | "end">, sub: ScopeApplySubplan): ScopeApplySubplan["weeks"] {
  const ranges = weekRangesOf(plan.start, plan.end);
  if (!ranges.length) return sub.weeks;
  return ranges.map((r) => {
    const inWeek = sub.topics.filter((t) => t.route !== "skipped" && Math.min(ranges.length, Math.max(1, Math.round(t.targetWeek) || 1)) === r.week);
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

/**
 * Reorganiza los temas de un alcance (`subplanId` + opcional `groupId`) según el orden de `planReview` e incorpora
 * automáticamente los temas nuevos propuestos aunque todavía no existan en la bóveda. Idempotente y puro.
 */
export function applyScopePlanReview<P extends ScopeApplyPlan>(
  plan: P,
  opts: { subplanId: string; groupId?: string; planReview: string; today?: string; defaultEstMinutes?: number },
): ApplyScopeReviewResult<P> {
  const subIdx = plan.subplans.findIndex((s) => s.id === opts.subplanId);
  if (subIdx < 0) return { plan, changed: false, reordered: 0, added: [], total: 0 };
  const sub = plan.subplans[subIdx]!;
  const groupId = opts.groupId?.trim() || undefined;
  const inScope = (t: ScopeApplyTopic): boolean => !groupId || t.group === groupId;

  const scopeTopics = sub.topics.filter(inScope);
  const parsed = parseScopePlanReview(opts.planReview, scopeTopics);
  if (!parsed.length) return { plan, changed: false, reordered: 0, added: [], total: scopeTopics.length };

  const scopeByFolder = new Map(scopeTopics.map((t) => [normPath(t.folder).toLowerCase(), t] as const));
  const allPlanFolders = new Map<string, { subId: string; topic: ScopeApplyTopic }>();
  for (const s of plan.subplans) {
    for (const t of s.topics) {
      allPlanFolders.set(normPath(t.folder).toLowerCase(), { subId: s.id, topic: t });
    }
  }

  // Minutos estimados y semana por defecto tomados de los temas hermanos del alcance
  const siblingMinutes = scopeTopics.map((t) => t.estMinutes).filter((m) => Number.isFinite(m) && m > 0);
  const defaultMinutes = opts.defaultEstMinutes ?? (siblingMinutes.length ? siblingMinutes[Math.floor(siblingMinutes.length / 2)]! : 60);
  const defaultWeek = scopeTopics.length ? scopeTopics[0]!.targetWeek : (sub.phase?.fromWeek ?? 1);
  const today = opts.today ?? new Date().toISOString().slice(0, 10);

  const orderedScope: ScopeApplyTopic[] = [];
  const used = new Set<string>();
  const added: string[] = [];

  for (const entry of parsed) {
    const key = entry.folder.toLowerCase();
    if (used.has(key)) continue;
    const mine = scopeByFolder.get(key);
    if (mine) {
      used.add(key);
      orderedScope.push(mine);
      continue;
    }
    // No duplicar temas que ya pertenecen a otro subplan u otro grupo del plan
    if (allPlanFolders.has(key)) continue;
    used.add(key);
    const neighborWeek = orderedScope.length ? orderedScope[orderedScope.length - 1]!.targetWeek : defaultWeek;
    const fresh: ScopeApplyTopic = {
      folder: entry.folder,
      title: entry.title,
      estMinutes: defaultMinutes,
      targetWeek: neighborWeek,
      ...(groupId ? { group: groupId } : sub.groups?.[0]?.id ? { group: sub.groups[0].id } : {}),
      topicId: makeTopicId(sub.areaId ?? sub.id, entry.folder),
      revisionAddedAt: today,
    };
    orderedScope.push(fresh);
    added.push(entry.folder);
  }

  // Conservar al final cualquier tema existente del alcance que no apareció en el planReview (nunca borrar en silencio)
  for (const t of scopeTopics) {
    const key = normPath(t.folder).toLowerCase();
    if (!used.has(key)) {
      used.add(key);
      orderedScope.push(t);
    }
  }

  // Reasignar las semanas existentes del alcance (ordenadas de menor a mayor) siguiendo el nuevo orden pedagógico
  // para que la agenda (`buildFocusSchedule`) respete la nueva secuencia en lugar de contradecirla.
  const existingWeeks = scopeTopics.map((t) => t.targetWeek).sort((a, b) => a - b);
  const finalizedScope = orderedScope.map((t, i) => {
    const targetWeek = existingWeeks[i] ?? existingWeeks[existingWeeks.length - 1] ?? t.targetWeek;
    const nextTopic: ScopeApplyTopic = { ...t, targetWeek };
    // Quitar `pinned` heredado si contradice el nuevo orden del alcance
    if (nextTopic.pinned && targetWeek !== t.targetWeek) delete nextTopic.pinned;
    return nextTopic;
  });

  // Reensamblar `sub.topics`: si era un grupo concreto, sustituir sus temas en su bloque manteniendo el resto del área
  let nextTopics: ScopeApplyTopic[];
  if (!groupId) {
    nextTopics = finalizedScope;
  } else {
    const firstIdx = sub.topics.findIndex(inScope);
    const others = sub.topics.filter((t) => !inScope(t));
    if (firstIdx < 0) {
      nextTopics = [...others, ...finalizedScope];
    } else {
      const beforeCount = sub.topics.slice(0, firstIdx).filter((t) => !inScope(t)).length;
      nextTopics = [...others.slice(0, beforeCount), ...finalizedScope, ...others.slice(beforeCount)];
    }
  }

  const sameOrder =
    nextTopics.length === sub.topics.length &&
    nextTopics.every((t, i) => t.folder === sub.topics[i]!.folder && t.targetWeek === sub.topics[i]!.targetWeek);
  if (sameOrder) {
    return { plan, changed: false, reordered: 0, added: [], total: finalizedScope.length };
  }

  let reordered = 0;
  const oldIndex = new Map(scopeTopics.map((t, i) => [t.folder, i]));
  finalizedScope.forEach((t, i) => {
    const prev = oldIndex.get(t.folder);
    if (prev !== undefined && prev !== i) reordered++;
  });

  const nextSubBase: ScopeApplySubplan = { ...sub, topics: nextTopics };
  const nextSub: ScopeApplySubplan = { ...nextSubBase, weeks: rebuildWeeks(plan, nextSubBase) };
  const nextPlan: P = {
    ...plan,
    updatedAt: new Date().toISOString(),
    subplans: plan.subplans.map((s, i) => (i === subIdx ? nextSub : s)),
  };
  return { plan: nextPlan, changed: true, reordered, added, total: finalizedScope.length };
}
