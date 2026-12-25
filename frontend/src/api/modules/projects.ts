// Ported from notevault_app/webapp/modules/projects.py
// Proyectos: the bridge over core/projectManager (a single-user Jira).

import * as fs from "node:fs";
import * as path from "node:path";
import { ApiError } from "../../core/errors.js";
import {
  PALETTE,
  PROJECT_STATUS_COLORS,
  PROJECT_STATUSES,
  T_GOAL,
  T_STORY,
  TYPE_COLOURS,
  TYPE_ICONS,
  type Issue,
  type Project,
  ProjectStats,
} from "../../core/projectManager.js";
import { commentsOf, removeComment, saveComment } from "../../core/projectComments.js";
import { releaseVersion, removeVersion, saveVersion, type Version, versionsOf } from "../../core/projectVersions.js";
import { cardsOf, CYCLE_WEEKS, type Cycle, cyclePace, cyclesOf, pointsOf, pointsPace, rollCycles, saveCycle, startCycles, stopCycles } from "../../core/projectCycles.js";
import { historyOf, startsOf } from "../../core/projectHistory.js";
import { me, peopleOf, removePerson, saveMe, savePerson } from "../../core/projectPeople.js";
import { AIConfig } from "../../core/aiClient.js";
import { askStructured } from "../../core/aiStructured.js";
import { importProject } from "../../core/projectImport.js";
import { changeMany, saveTypes } from "../../core/projectOwn.js";
import { followOverdue, saveRules } from "../../core/projectRules.js";
import { workOf } from "../../core/projectWork.js";
import { Recurrence } from "../../core/recurrence.js";
import { newId, toTrash, writeText } from "../../core/store.js";
import { DEFAULT_COLUMNS, ISSUE_TYPES } from "../../core/vaultFormat.js";
import { type EpicIdea, epicPrompt, readEpic } from "../../lib/epicIdea.js";
import { IMPORT_COLUMNS, type ImportColumns, type ImportPlan, planImport } from "../../lib/projectImport.js";
import { parseFilters, readFilter, used } from "../../lib/projectFilter.js";
import { FIELD_KINDS, MAX_OWN, NO_COLOUR, NO_ICON, parseFields, parseValues, readValue } from "../../lib/projectOwn.js";
import { MAX_RULES, parseRules, ruleProblem, type RuleWorld } from "../../lib/projectRules.js";
import { projectKind, stepDates } from "../../lib/projectKinds.js";
import { dumpCriteria, isSoftware, MAX_POINTS, parseCriteria, PROJECT_MODES, SEVERITIES, storyText } from "../../lib/projectSoftware.js";
import type { Criterion, CycleRetro, OwnField, OwnType, ProjectRule } from "../../lib/types.js";
import { AppConfig } from "../appConfig.js";
import type { AppState } from "../appState.js";
import {
  clampInt,
  isoDate,
  isoDt,
  oneLine,
  optDate,
  optDatetime,
  optTime,
} from "../common.js";
import { checkRef } from "./files.js";

const todayDate = (): Date => {
  const d = new Date();
  return new Date(d.getFullYear(), d.getMonth(), d.getDate());
};

const _HEX_RE = /^#[0-9a-fA-F]{6}$/;
const _PERSON_RE = /^u\d{8}-[0-9a-z]{6}$/;
const _KEY_RE = /^[A-Z0-9]{1,8}$/;
/** What can be decided of something in the inbox. */
const DECIDED = ["title", "status", "priority", "assignee", "cycle", "version", "parent", "type", "due"];
/** What makes sense to put in several tasks at once. */
const MANY = ["status", "priority", "assignee", "cycle", "version", "parent", "type", "due"];
const MAX_IMPORT_CHARS = 30_000_000;
export const MAX_NOTE_BYTES = 5 * 1024 * 1024;

function listItem(value: unknown, maxLen = 60): string {
  // Lists are stored comma-separated: a comma would split the item.
  return oneLine(value, maxLen).replace(/,/g, " ").trim();
}

export function issueDict(i: Issue, today: Date, types: OwnType[]): Record<string, unknown> {
  const own = types.find((t) => t.name === i.type);
  const extra = i.extra || {};
  let notes = extra.linked_notes || [];
  if (typeof notes === "string") {
    notes = [notes];
  }
  const cleanNotes = (Array.isArray(notes) ? notes : [])
    .filter((n): n is string => typeof n === "string")
    .map(String);

  return {
    id: i.id,
    number: i.number,
    key: i.key,
    type: i.type,
    icon: TYPE_ICONS[i.type] || own?.icon || "",
    type_colour: TYPE_COLOURS[i.type] || own?.colour || NO_COLOUR,
    parent: i.parent,
    title: i.title,
    status: i.status,
    priority: i.priority,
    order: i.order,
    estimate_min: i.estimate_min,
    labels: [...(i.labels || [])],
    created: isoDate(i.created),
    start: isoDate(i.start),
    due: isoDate(i.due),
    due_time: i.due_time,
    repeat: i.repeat,
    repeat_until: isoDate(i.repeat_until),
    in_calendar: i.in_calendar,
    reminder: isoDt(i.reminder),
    done_at: isoDate(i.done_at),
    attachments: [...(i.attachments || [])],
    updated: isoDt(i.updated),
    cycle: i.card?.cycle ?? "",
    carried: i.carried ?? 0,
    card: i.card === i,
    assignee: i.assignee,
    blocked: i.is_blocked,
    blocked_by: i.blockers.map((b) => b.id),
    points: i.points,
    severity: i.severity,
    colour: i.colour,
    criteria: parseCriteria(extra.criteria),
    version: i.version,
    fields: parseValues(extra.fields),
    description: i.description,
    children: (i.children || []).map((c) => c.id),
    done: i.is_done,
    overdue: i.is_overdue(today),
    linked_folder: String(extra.linked_folder || ""),
    linked_notes: cleanNotes,
  };
}

const inboxDict = (i: Issue): Record<string, unknown> => ({ id: i.id, key: i.key, title: i.title, description: i.description, created: isoDate(i.created) });

export function projectDict(p: Project, today: Date): Record<string, unknown> {
  return {
    id: p.id,
    key: p.key,
    name: p.name,
    status: p.status,
    status_colour: PROJECT_STATUS_COLORS[p.status] || "#8b8b96",
    area: p.area,
    colour: p.colour,
    icon: p.icon,
    created: isoDate(p.created),
    start: isoDate(p.start),
    deadline: isoDate(p.deadline),
    columns: [...p.columns],
    done_column: p.done_column,
    in_calendar: p.in_calendar,
    cycle_weeks: p.cycle_weeks,
    kind: p.kind,
    limits: { ...(p.extra.limits ?? {}) },
    types: p.types,
    fields: parseFields(p.extra.fields),
    filters: parseFilters(p.extra.filters),
    rules: parseRules(p.extra.rules),
    description: p.description,
    days_left: p.days_left(today),
    overdue: p.is_overdue(today),
    folders: (Array.isArray((p.extra as Record<string, unknown>)?.folders) ? (p.extra as Record<string, unknown>).folders as unknown[] : [])
      .filter((f): f is Record<string, unknown> => Boolean(f) && typeof f === "object")
      .map((f) => ({
        id: String(f.id || ""),
        path: String(f.path || ""),
        name: String(f.name || ""),
        target: Boolean(f.target),
      }))
      .filter((f) => f.id && f.path),
  };
}

function retroOf(raw: unknown): CycleRetro {
  const r = (raw && typeof raw === "object" ? raw : {}) as Record<string, unknown>;
  const text = (v: unknown): string => (typeof v === "string" ? v.trim().slice(0, 5000) : "");
  return { well: text(r.well), wrong: text(r.wrong), change: text(r.change) };
}

function versionDict(v: Version): Record<string, unknown> {
  return { id: v.id, name: v.name, date: isoDate(v.date), released: isoDate(v.released), description: v.description };
}

/** Only of columns that exist; without any, nothing is stored. */
function limitsOf(raw: unknown, columns: string[]): Record<string, number> | null {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) throw new ApiError("Límites inválidos.");
  const out: Record<string, number> = {};
  for (const [column, value] of Object.entries(raw)) {
    const n = Number(value || 0);
    if (!Number.isInteger(n) || n < 0 || n > 999) throw new ApiError("El límite de una columna es un número de tareas.");
    if (n && columns.includes(column)) out[column] = n;
  }
  return Object.keys(out).length ? out : null;
}

/** What a pure function says is wrong is said to the person as it is. */
function orApiError<T>(read: () => T): T {
  try {
    return read();
  } catch (e) {
    throw new ApiError((e as Error).message);
  }
}

function valuesOf(raw: Record<string, unknown>): Record<string, unknown> | null {
  const kept = Object.entries(raw).filter(([, v]) => v !== null);
  return kept.length ? Object.fromEntries(kept) : null;
}

/** At most `MAX_OWN`, each with a name that no other has. */
function named(raw: unknown, what: string, taken: string[] = []): Array<Record<string, unknown> & { name: string }> {
  if (!Array.isArray(raw) || raw.length > MAX_OWN || raw.some((x) => !x || typeof x !== "object")) throw new ApiError(`Un proyecto tiene como mucho ${MAX_OWN} ${what}.`);
  const seen = new Set(taken.map((t) => t.toLowerCase()));
  return raw.map((x) => {
    const name = oneLine(x.name, 40);
    if (!name) throw new ApiError(`Falta un nombre en ${what}.`);
    if (seen.has(name.toLowerCase())) throw new ApiError(`«${name}» ya existe: no puede haber dos con el mismo nombre.`);
    seen.add(name.toLowerCase());
    return { ...x, name };
  });
}

const ownTypes = (raw: unknown): Array<OwnType & { was?: string }> => named(raw, "tipos propios", [...ISSUE_TYPES, "Épica"]).map((t) => ({
  name: t.name, icon: oneLine(t.icon, 8) || NO_ICON, colour: _HEX_RE.test(String(t.colour)) ? String(t.colour) : NO_COLOUR, was: oneLine(t.was, 40),
}));

const ownFields = (raw: unknown): OwnField[] => named(raw, "campos propios").map((f) => {
  const kind = FIELD_KINDS.find(([k]) => k === f.kind)?.[0];
  if (!kind) throw new ApiError("Ese tipo de campo no existe.");
  const options = kind === "list" && Array.isArray(f.options) ? [...new Set(f.options.map((o) => oneLine(o, 60)).filter(Boolean))].slice(0, 100) : [];
  if (kind === "list" && !options.length) throw new ApiError(`La lista «${f.name}» necesita opciones.`);
  return { id: /^f\d{8}-[0-9a-z]{6}$/.test(String(f.id)) ? String(f.id) : newId("f"), name: f.name, kind, options, card: Boolean(f.card) };
});

const namedFilters = (raw: unknown): Array<Record<string, unknown>> => named(raw, "filtros").map((f) => ({
  id: /^q\d{8}-[0-9a-z]{6}$/.test(String(f.id)) ? f.id : newId("q"), name: f.name, filter: used(readFilter(f.filter)),
}));

function projectRules(raw: unknown, world: RuleWorld): ProjectRule[] {
  if (!Array.isArray(raw) || raw.length > MAX_RULES) throw new ApiError(`Un proyecto tiene como mucho ${MAX_RULES} reglas.`);
  return raw.map((r, n) => {
    const rule = { when: r?.when, of: r?.when === "enters" ? listItem(r.of, 40) : r?.when === "created" ? oneLine(r.of, 40) : "", then: r?.then, to: listItem(r?.to, 40) };
    const problem = ruleProblem(rule, world);
    if (problem) throw new ApiError(`La regla ${n + 1} ${problem}.`);
    return { id: /^r\d{8}-[0-9a-z]{6}$/.test(String(r.id)) ? String(r.id) : newId("r"), ...rule };
  });
}

const orNone = <T>(list: T[]): T[] | null => (list.length ? list : null);

function cycleDict(c: Cycle, issues: Issue[], today: string): Record<string, unknown> {
  const cards = cardsOf(issues, c.id);
  const [start, end] = [isoDate(c.start)!, isoDate(c.end)!];
  return {
    id: c.id, number: c.number, goal: c.goal, start, end,
    state: c.closed ? "cerrado" : start > today ? "próximo" : "actual",
    total: c.total ?? cards.length,
    finished: c.finished ?? cards.filter((i) => i.is_done).length,
    points: c.points ?? (c.closed ? 0 : pointsOf(cards)),
    points_done: c.points_done ?? (c.closed ? 0 : pointsOf(cards.filter((i) => i.is_done))),
    estimate_min: cards.reduce((n, i) => n + (i.estimate_min || 0), 0),
    days_left: Math.round((Date.parse(end) - Date.parse(today)) / 86_400_000),
    retro: retroOf(c.extra.retro),
  };
}

function cycleWeeks(value: unknown): number {
  const weeks = Number(value);
  if (!(CYCLE_WEEKS as readonly number[]).includes(weeks)) throw new ApiError("Un ciclo dura 1, 2 o 4 semanas.");
  return weeks;
}

function projectFields(fields: unknown): Record<string, any> {
  if (!fields || typeof fields !== "object" || Array.isArray(fields)) {
    throw new ApiError("Datos de proyecto inválidos.");
  }
  const f = fields as Record<string, any>;
  const out: Record<string, any> = {};

  if ("name" in f) {
    out.name = oneLine(f.name, 120) || "Nuevo proyecto";
  }
  if ("key" in f) {
    const key = oneLine(f.key, 8).toUpperCase();
    if (key && !_KEY_RE.test(key)) {
      throw new ApiError("La clave solo admite letras y números (máx. 8).");
    }
    if (key) {
      out.key = key;
    }
  }
  if ("kind" in f) {
    if (!(PROJECT_MODES as readonly unknown[]).includes(f.kind)) throw new ApiError("Tipo de proyecto inválido.");
    out.kind = f.kind;
  }
  if ("icon" in f) {
    out.icon = oneLine(f.icon, 8);
  }
  if ("status" in f) {
    if (!PROJECT_STATUSES.includes(f.status)) {
      throw new ApiError("Estado inválido.");
    }
    out.status = f.status;
  }
  if ("area" in f) {
    out.area = String(f.area || "")
      .replace(/[^a-z0-9-]/gi, "")
      .slice(0, 60);
  }
  if ("colour" in f) {
    const c = String(f.colour || "");
    if (!_HEX_RE.test(c)) {
      throw new ApiError("Color inválido.");
    }
    out.colour = c;
  }
  for (const k of ["start", "deadline"]) {
    if (k in f) {
      out[k] = optDate(f[k]);
    }
  }
  if ("in_calendar" in f) {
    out.in_calendar = Boolean(f.in_calendar);
  }
  if ("description" in f) {
    out.description = String(f.description || "").slice(0, 100_000);
  }
  return out;
}

function parseColumns(
  fields: Record<string, any>,
): [string[], string, Record<string, string>] | null {
  const cols = fields.columns;
  if (cols === undefined || cols === null) {
    return null;
  }
  if (!Array.isArray(cols)) {
    throw new ApiError("Columnas inválidas.");
  }
  const clean: string[] = [];
  for (const c of cols) {
    const item = listItem(c, 40);
    if (item && !clean.includes(item)) {
      clean.push(item);
    }
  }
  if (!clean.length) {
    throw new ApiError("El flujo necesita al menos una columna.");
  }
  const done = listItem(fields.done_column, 40);
  const rawRenames = fields.renames || {};
  if (typeof rawRenames !== "object" || Array.isArray(rawRenames)) {
    throw new ApiError("Datos inválidos.");
  }
  const renames: Record<string, string> = {};
  for (const [k, v] of Object.entries(rawRenames)) {
    renames[listItem(k, 40)] = listItem(v, 40);
  }
  return [clean, clean.includes(done) ? done : clean[clean.length - 1]!, renames];
}

function notesPath(root: string, rel: unknown, mustExist = true): string {
  const text = String(rel ?? "").trim().replace(/\\/g, "/");
  if (
    !text ||
    text.startsWith("/") ||
    text.includes("\0") ||
    text.includes(":")
  ) {
    throw new ApiError("Ruta inválida.");
  }
  const parts = text.split("/").filter((x) => x.length > 0);
  if (parts.some((x) => x === ".." || x === "." || x.startsWith("."))) {
    throw new ApiError("Ruta inválida.");
  }
  const resolvedRoot = path.resolve(root);
  const target = path.resolve(resolvedRoot, ...parts);
  const relPath = path.relative(resolvedRoot, target);
  if (relPath.startsWith("..") || path.isAbsolute(relPath) || relPath === "") {
    throw new ApiError("Ruta inválida.");
  }
  if (mustExist && !fs.existsSync(target)) {
    throw new ApiError("Ese documento ya no existe.");
  }
  return target;
}

function listNotes(root: string): Array<Record<string, unknown>> {
  if (!fs.existsSync(root)) return [];
  const out: Array<Record<string, unknown>> = [];

  function walk(current: string) {
    let entries: fs.Dirent[];
    try {
      entries = fs.readdirSync(current, { withFileTypes: true });
    } catch {
      return;
    }
    entries.sort((a, b) => a.name.localeCompare(b.name));
    for (const entry of entries) {
      if (entry.name.startsWith(".")) continue;
      const fullPath = path.join(current, entry.name);
      let stat: fs.Stats;
      try {
        stat = fs.lstatSync(fullPath);
      } catch {
        continue;
      }
      if (stat.isSymbolicLink()) continue;
      const relPosix = path.relative(root, fullPath).split(path.sep).join("/");
      if (stat.isDirectory()) {
        out.push({ path: relPosix, dir: true, name: entry.name });
        walk(fullPath);
      } else if (stat.isFile() && entry.name.toLowerCase().endsWith(".md")) {
        const stem = entry.name.slice(0, -3);
        out.push({
          path: relPosix,
          dir: false,
          name: stem,
          size: stat.size,
          modified: stat.mtimeMs / 1000,
        });
      }
    }
  }

  walk(root);
  out.sort((a, b) => String(a.path).localeCompare(String(b.path)));
  return out;
}

export function projectsApi(app: AppState) {
  function pm() {
    return app.mgrs().projects;
  }

  function needProject(pid: unknown): Project {
    const p = pm().get(String(pid));
    if (!p) {
      throw new ApiError("Ese proyecto ya no existe.");
    }
    return p;
  }

  function needIssue(pid: string, xid: unknown): Issue {
    const i = pm().getIssue(pid, String(xid));
    if (!i) {
      throw new ApiError("Esa tarea ya no existe.");
    }
    return i;
  }

  /** Only what the person who uses this vault wrote can be changed. */
  function needComment(pid: string, xid: string, cid: unknown): string {
    const comment = commentsOf(pm(), pid, xid).find((c) => c.id === cid);
    if (!comment) throw new ApiError("Ese comentario ya no existe.");
    if (comment.by && comment.by !== me(pm())?.id) throw new ApiError("Solo quien escribió el comentario puede cambiarlo.");
    return comment.id;
  }

  function needSoftware(pid: string): Project {
    const p = needProject(pid);
    if (!isSoftware(p)) throw new ApiError("Solo los proyectos de software tienen épicas.");
    return p;
  }

  function needIssues(pid: string, ids: unknown): string[] {
    if (!Array.isArray(ids) || !ids.length) throw new ApiError("Elige al menos una tarea.");
    return [...new Set(ids.map((id) => needIssue(pid, String(id)).id))];
  }

  function needVersion(pid: string, id: unknown): Version {
    const version = versionsOf(pm(), pid).find((v) => v.id === id);
    if (!version) throw new ApiError("Esa versión ya no existe.");
    return version;
  }

  function issueFields(p: Project, fields: unknown): Record<string, any> {
    if (!fields || typeof fields !== "object" || Array.isArray(fields)) {
      throw new ApiError("Datos de la tarea inválidos.");
    }
    const f = fields as Record<string, any>;
    const out: Record<string, any> = {};

    if ("title" in f) {
      out.title = oneLine(f.title, 200) || "Nueva tarea";
    }
    if ("type" in f) {
      if (!ISSUE_TYPES.includes(f.type) && !p.types.some((t) => t.name === f.type)) {
        throw new ApiError("Tipo inválido.");
      }
      if (f.type === T_STORY && !isSoftware(p)) throw new ApiError("Las historias son de los proyectos de software.");
      out.type = f.type;
    }
    if ("status" in f) {
      if (!p.columns.includes(f.status)) {
        throw new ApiError("Estado inválido.");
      }
      out.status = f.status;
    }
    if ("priority" in f) {
      out.priority = clampInt(f.priority, 1, 4, 2);
    }
    if ("parent" in f) {
      const parent = String(f.parent || "");
      if (parent && !pm().issues(p.id).some((i) => i.id === parent)) {
        throw new ApiError("El padre ya no existe.");
      }
      out.parent = parent;
    }
    for (const k of ["start", "due", "repeat_until"]) {
      if (k in f) {
        out[k] = optDate(f[k]);
      }
    }
    if ("due_time" in f) {
      out.due_time = optTime(f.due_time) || "";
    }
    if ("estimate_min" in f) {
      const v = f.estimate_min;
      out.estimate_min =
        v === null || v === undefined || v === "" ? null : clampInt(v, 0, 100_000, 0) || null;
    }
    if ("reminder" in f) {
      out.reminder = optDatetime(f.reminder);
    }
    if ("in_calendar" in f) {
      out.in_calendar = Boolean(f.in_calendar);
    }
    if ("repeat" in f) {
      out.repeat = Recurrence.parse(oneLine(f.repeat, 60)).toString();
    }
    if ("labels" in f) {
      const labels = Array.isArray(f.labels)
        ? f.labels
        : String(f.labels || "").split(",");
      out.labels = labels
        .map((v: unknown) => listItem(v, 40))
        .filter(Boolean)
        .slice(0, 30);
    }
    if ("description" in f) {
      out.description = String(f.description || "").slice(0, 200_000);
    }
    if ("attachments" in f) {
      const refs = f.attachments || [];
      if (!Array.isArray(refs)) {
        throw new ApiError("Adjuntos inválidos.");
      }
      out.attachments = refs.map((r: unknown) => checkRef(r)).slice(0, 50);
    }
    if ("cycle" in f) {
      const cid = String(f.cycle || "");
      if (cid && !cyclesOf(pm(), p.id).some((c) => c.id === cid && !c.closed)) {
        throw new ApiError("Ese ciclo ya terminó o no existe.");
      }
      out.cycle = cid;
    }
    if ("version" in f) {
      if (f.version && needVersion(p.id, f.version).released) throw new ApiError("Esa versión ya está publicada.");
      out.version = f.version || "";
    }
    if ("assignee" in f) {
      const who = String(f.assignee || "");
      if (who && !peopleOf(pm(), p.id).some((x) => x.id === who)) {
        throw new ApiError("Esa persona ya no está en el proyecto.");
      }
      out.assignee = who;
    }
    if ("blocked_by" in f) {
      if (!Array.isArray(f.blocked_by)) {
        throw new ApiError("Bloqueos inválidos.");
      }
      const known = new Set(pm().issues(p.id).map((i) => i.id));
      out.blocked_by = [...new Set(f.blocked_by.map(String))].filter((id) => known.has(id));
    }
    if ("points" in f) {
      const points = f.points === null || f.points === "" ? 0 : Number(f.points);
      if (!Number.isInteger(points) || points < 0 || points > MAX_POINTS) throw new ApiError(`Los puntos van de 1 a ${MAX_POINTS}.`);
      out.points = points || null;
    }
    if ("severity" in f) {
      if (f.severity && !(SEVERITIES as readonly unknown[]).includes(f.severity)) throw new ApiError("Gravedad inválida.");
      out.severity = f.severity || "";
    }
    if ("colour" in f) {
      if (f.colour && !_HEX_RE.test(String(f.colour))) throw new ApiError("Color inválido.");
      out.colour = f.colour || "";
    }
    if ("linked_folder" in f || "linked_notes" in f || "criteria" in f || "fields" in f) {
      const extra: Record<string, any> = {};
      if ("fields" in f) {
        extra.fields = {};
        for (const field of parseFields(p.extra.fields)) {
          if (!(field.id in (f.fields ?? {}))) continue;
          const value = readValue(field, f.fields[field.id]);
          if (value === undefined) throw new ApiError(`«${field.name}» no admite ese valor.`);
          extra.fields[field.id] = value;
        }
      }
      if ("criteria" in f) {
        if (!Array.isArray(f.criteria)) throw new ApiError("Criterios inválidos.");
        extra.criteria = dumpCriteria(f.criteria.map((c: any) => ({ text: oneLine(c?.text, 300), done: Boolean(c?.done) })).filter((c: Criterion) => c.text).slice(0, 50));
      }
      if ("linked_folder" in f) {
        extra.linked_folder = oneLine(f.linked_folder, 400);
      }
      if ("linked_notes" in f) {
        const notes = f.linked_notes || [];
        if (!Array.isArray(notes)) {
          throw new ApiError("Notas vinculadas inválidas.");
        }
        extra.linked_notes = notes
          .map((n: unknown) => oneLine(n, 400))
          .filter(Boolean)
          .slice(0, 50);
      }
      out.extra = extra;
    }
    return out;
  }

  function notesRoot(pid: string): string {
    const p = needProject(pid);
    return path.resolve(pm().notesDir(p.id));
  }

  /** What time does by itself: cycles that end and what is overdue. */
  function upToDate(pid: string): void {
    rollCycles(pm(), pid);
    followOverdue(pm(), pid, todayDate());
  }

  return {
    projects_meta() {
      return {
        statuses: [...PROJECT_STATUSES],
        status_colours: PROJECT_STATUS_COLORS,
        types: [...ISSUE_TYPES],
        type_icons: TYPE_ICONS,
        type_colours: TYPE_COLOURS,
        palette: PALETTE,
        default_columns: [...DEFAULT_COLUMNS],
      };
    },

    projects_list() {
      const mgr = pm();
      const today = new Date();
      const out: Array<Record<string, unknown>> = [];
      for (const p of mgr.projects()) {
        upToDate(p.id);
        const stats = new ProjectStats(mgr, p, today);
        const s = stats.summary();
        const nxt = stats.next_due();
        const d = projectDict(p, today);
        d.summary = s;
        d.throughput = stats.throughput(8).map(([, n]) => n);
        d.next_due = nxt ? { key: nxt.key, title: nxt.title, due: isoDate(nxt.due) } : null;
        d.inbox = mgr.inbox(p.id).length;
        out.push(d);
      }
      return out;
    },

    projects_get(pid: string) {
      const mgr = pm();
      const p = needProject(pid);
      mgr.fixDuplicateNumbers(p.id);
      upToDate(p.id);
      const today = new Date();
      const stats = new ProjectStats(mgr, p, today);
      const [days, remaining, ideal] = stats.burndown();
      const sortedIssues = [...mgr.issues(p.id)].sort((a, b) => {
        if (a.order !== b.order) return a.order - b.order;
        return a.number - b.number;
      });
      const cycles = cyclesOf(mgr, p.id);

      return {
        project: projectDict(p, today),
        progress: mgr.progress(p),
        issues: sortedIssues.map((i) => issueDict(i, today, p.types)),
        inbox: mgr.inbox(p.id).map(inboxDict),
        cycles: cycles.map((c) => cycleDict(c, sortedIssues, isoDate(today)!)),
        pace: cyclePace(cycles),
        pace_points: pointsPace(cycles),
        versions: versionsOf(mgr, p.id).map(versionDict),
        people: peopleOf(mgr, p.id),
        me: me(mgr),
        stats: {
          summary: stats.summary(),
          by_status: stats.by_status(),
          by_priority: stats.by_priority(),
          by_type: stats.by_type(),
          submetas: stats.submetas().map(([g, s]) => ({ id: g.id, ...s })),
          burndown: {
            days: days.map((d) => isoDate(d)!),
            remaining,
            ideal,
          },
          throughput: stats.throughput(8).map(([d, n]) => [isoDate(d)!, n]),
          cycle_days: stats.cycle_days(),
        },
      };
    },

    projects_create(fields: Record<string, unknown>) {
      const f = projectFields(fields);
      const cols = parseColumns(fields as Record<string, any>);
      const mgr = pm();
      const name = f.name || "Nuevo proyecto";
      delete f.name;
      const existingKeys = new Set(mgr.projects().map((p) => p.key));
      if (f.key && existingKeys.has(f.key)) {
        throw new ApiError("Esa clave ya la usa otro proyecto.");
      }
      const kind = fields.template ? projectKind(fields.template) : undefined;
      if (fields.template && !kind) {
        throw new ApiError("Esa plantilla no existe.");
      }
      const weeks = fields.cycle_weeks ? cycleWeeks(fields.cycle_weeks) : 0;
      if (cols) {
        f.columns = cols[0];
        f.done_column = cols[1];
      } else if (kind) {
        f.columns = [...kind.columns];
        f.done_column = kind.columns.at(-1);
      }
      if (kind?.mode && !("kind" in f)) f.kind = kind.mode;
      // As when it is changed: all of it is checked before anything is written.
      const columns: string[] = f.columns ?? [...DEFAULT_COLUMNS];
      const types = "types" in fields ? ownTypes(fields.types) : [];
      const own = "fields" in fields ? ownFields(fields.fields) : [];
      const known = [...ISSUE_TYPES, ...types.map((t) => t.name)];
      const rules = "rules" in fields ? projectRules(fields.rules, { columns, types: known, people: [] }) : [];
      const limits = "limits" in fields ? limitsOf(fields.limits, columns) : null;
      const p = mgr.create(name, f);
      if (own.length || limits) mgr.update(p.id, { extra: { ...(own.length && { fields: own }), ...(limits && { limits }) } });
      if (types.length) saveTypes(mgr, p.id, types);
      if (kind && fields.with_tasks) {
        const made: string[] = [];
        const dates = stepDates(kind, isoDate(p.deadline) ?? "", isoDate(todayDate())!);
        for (const [n, t] of kind.tasks.entries()) {
          const parent = t.within === undefined ? undefined : made[t.within];
          made.push(mgr.createIssue(p.id, t.title, {
            priority: t.priority ?? 2, ...(t.type && known.includes(t.type) && { type: t.type }), ...(parent && { parent }), ...(dates[n] && { due: dates[n] }),
          })!.id);
        }
      }
      if (rules.length) saveRules(mgr, p.id, rules);
      if (weeks) startCycles(mgr, p.id, weeks, todayDate());
      return projectDict(needProject(p.id), new Date());
    },

    /** A new project with the tasks of a CSV. `columns` tells which headers each thing is read from. */
    projects_import(file: { text: string; columns: ImportColumns; name: string }) {
      const name = oneLine(file?.name, 120);
      if (!name) throw new ApiError("Escribe un nombre para el proyecto.");
      if (typeof file.text !== "string" || file.text.length > MAX_IMPORT_CHARS) throw new ApiError("El archivo es demasiado grande.");
      const columns = Object.fromEntries(IMPORT_COLUMNS.map(([id]) => {
        const headers: unknown = file.columns?.[id] ?? [];
        if (!Array.isArray(headers)) throw new ApiError("Columnas inválidas.");
        return [id, headers.map(String)];
      })) as ImportColumns;
      return projectDict(importProject(pm(), name, orApiError(() => planImport(file.text, columns)) as ImportPlan), new Date());
    },

    /** It only proposes: nothing is created until `projects_epic_create`. */
    async projects_epic_propose(pid: string, idea: string): Promise<EpicIdea> {
      const p = needSoftware(pid);
      const text = String(idea ?? "").trim().slice(0, 8000);
      if (!text) throw new ApiError("Escribe la idea.");
      const cfg = AIConfig.fromDict(AppConfig.get_ai_config());
      if (cfg.is_bridge) throw new ApiError("Tu IA no está conectada a la app. Usa «Copiar petición» y pega aquí su respuesta.");
      const epics = pm().issues(p.id).filter((i) => i.type === T_GOAL).map((i) => i.title);
      const fits = (reply: string): boolean => { try { return Boolean(readEpic(reply)); } catch { return false; } };
      try {
        return readEpic(await askStructured(cfg, [{ role: "user", content: epicPrompt(text, p, epics) }], fits));
      } catch (e) {
        throw new ApiError((e as Error).message);
      }
    },

    projects_epic_create(pid: string, idea: EpicIdea) {
      const p = needSoftware(pid);
      const { title, goal, stories } = orApiError(() => readEpic(idea && typeof idea === "object" ? idea : {}));
      const mgr = pm();
      const colour = PALETTE[mgr.issues(p.id).filter((i) => i.type === T_GOAL).length % PALETTE.length];
      const epic = mgr.createIssue(p.id, title, issueFields(p, { type: T_GOAL, description: goal, colour }))!;
      for (const s of stories) {
        mgr.createIssue(p.id, s.title, issueFields(p, {
          type: T_STORY, parent: epic.id, description: storyText(s), points: s.points, priority: s.priority, criteria: s.criteria.map((text) => ({ text, done: false })),
        }));
      }
      return issueDict(needIssue(p.id, epic.id), new Date(), p.types);
    },

    projects_update(pid: string, fields: Record<string, unknown>) {
      const p = needProject(pid);
      const f = projectFields(fields);
      const cols = parseColumns(fields as Record<string, any>);
      const mgr = pm();
      if (f.key && f.key !== p.key && mgr.projects().some((o) => o.key === f.key)) {
        throw new ApiError("Esa clave ya la usa otro proyecto.");
      }
      // All of it is checked before anything is written.
      const types = "types" in fields ? ownTypes(fields.types) : null;
      const own = "fields" in fields ? ownFields(fields.fields) : null;
      const filters = "filters" in fields ? namedFilters(fields.filters) : null;
      const rules = "rules" in fields ? projectRules(fields.rules, {
        columns: cols?.[0] ?? p.columns, types: [...ISSUE_TYPES, ...(types ?? p.types).map((t) => t.name)], people: peopleOf(mgr, p.id).map((x) => x.id),
      }) : null;
      mgr.update(p.id, f);
      if (cols) {
        const [cleanCols, doneCol, renames] = cols;
        const colsChanged =
          cleanCols.length !== p.columns.length ||
          cleanCols.some((c, idx) => c !== p.columns[idx]);
        if (colsChanged || doneCol !== p.done_column || Object.keys(renames).length > 0) {
          mgr.setColumns(p.id, cleanCols, doneCol, renames);
        }
      }
      if ("limits" in fields) {
        mgr.update(p.id, { extra: { limits: limitsOf(fields.limits, (mgr.get(p.id) ?? p).columns) } });
      }
      if (types) saveTypes(mgr, p.id, types);
      if (rules) saveRules(mgr, p.id, rules);
      if (own || filters) mgr.update(p.id, { extra: { ...(own && { fields: orNone(own) }), ...(filters && { filters: orNone(filters) }) } });
      const updated = mgr.get(p.id) || p;
      return projectDict(updated, new Date());
    },

    projects_delete(pid: string) {
      const p = needProject(pid);
      pm().delete(p.id);
      return { ok: true };
    },

    /** From today, unless told another day. With cycles already on, it only changes how long the next ones last. */
    projects_cycles_start(pid: string, weeks: number, start?: string | null) {
      const p = needProject(pid);
      startCycles(pm(), p.id, cycleWeeks(weeks), optDate(start) ?? todayDate());
      return { ok: true };
    },

    projects_cycles_stop(pid: string) {
      stopCycles(pm(), needProject(pid).id);
      return { ok: true };
    },

    projects_cycle_update(pid: string, cid: string, fields: Record<string, unknown>) {
      const p = needProject(pid);
      const cycle = cyclesOf(pm(), p.id).find((c) => c.id === cid);
      if (!cycle) throw new ApiError("Ese ciclo ya no existe.");
      const extra = { ...cycle.extra };
      if ("retro" in fields) {
        const retro = retroOf(fields.retro);
        extra.retro = Object.values(retro).some(Boolean) ? retro : null;
      }
      saveCycle(pm(), p.id, { ...cycle, ...("goal" in fields && { goal: oneLine(fields.goal, 300) }), extra });
      return { ok: true };
    },

    /** Creates a version (without an id) or changes it; `released: null` opens it again. */
    projects_version_save(pid: string, id: string, fields: Record<string, unknown>) {
      const p = needProject(pid);
      const old = id ? needVersion(p.id, id) : null;
      const name = "name" in fields || !old ? oneLine(fields.name, 60) : old.name;
      if (!name) throw new ApiError("La versión necesita un nombre.");
      if (versionsOf(pm(), p.id).some((v) => v.id !== id && v.name === name)) throw new ApiError(`Ya hay una versión ${name}.`);
      return versionDict(saveVersion(pm(), p.id, {
        id: old?.id, name, date: "date" in fields ? optDate(fields.date) : old?.date ?? null,
        released: fields.released === null ? null : old?.released ?? null,
        description: "description" in fields ? String(fields.description ?? "").trim().slice(0, 20_000) : old?.description ?? "",
      }));
    },

    projects_version_release(pid: string, id: string, to: string) {
      const p = needProject(pid);
      const version = needVersion(p.id, id);
      if (version.released || (to && needVersion(p.id, to).released)) throw new ApiError("Esa versión ya está publicada.");
      releaseVersion(pm(), p.id, version, todayDate(), to === id ? "" : to || "");
      return { ok: true };
    },

    projects_version_remove(pid: string, id: string) {
      const p = needProject(pid);
      removeVersion(pm(), p.id, needVersion(p.id, id).id);
      return { ok: true };
    },

    /** Of the tasks that are finished, the oldest first. Without a history, since they were created. */
    projects_times(pid: string) {
      const p = needProject(pid);
      const starts = startsOf(pm(), p.id, p.columns[0]!);
      const day = (d: Date): number => Date.UTC(d.getFullYear(), d.getMonth(), d.getDate());
      return pm().issues(p.id).filter((i) => i.done_at && i.card === i)
        .sort((a, b) => a.done_at!.getTime() - b.done_at!.getTime() || a.number - b.number)
        .map((i) => ({
          id: i.id, key: i.key, title: i.title, done_at: isoDate(i.done_at),
          days: Math.max(0, Math.round((day(i.done_at!) - day(starts.get(i.id) ?? i.created ?? i.done_at!)) / 86_400_000)),
        }));
    },

    projects_issue_create(pid: string, fields: Record<string, unknown>) {
      const p = needProject(pid);
      const f = issueFields(p, fields);
      const title = String(f.title || "Nueva tarea");
      delete f.title;
      const mgr = pm();
      if (f.extra?.fields) f.extra.fields = valuesOf(f.extra.fields);
      const i = mgr.createIssue(p.id, title, f);
      if (!i) {
        throw new ApiError("No se pudo crear la tarea.");
      }
      return issueDict(mgr.getIssue(p.id, i.id) || i, new Date(), p.types);
    },

    /** Something quick to write down: it is not a task until it is accepted. */
    projects_inbox_add(pid: string, title: string, description = "") {
      const p = needProject(pid);
      const text = oneLine(title, 200);
      if (!text) throw new ApiError("Escribe qué quieres anotar.");
      return inboxDict(pm().createIssue(p.id, text, { inbox: true, description: String(description ?? "").trim().slice(0, 200_000) })!);
    },

    /** To the backlog, or to the cycle that `fields` tells. To discard it, it is deleted as any other. */
    projects_inbox_accept(pid: string, xid: string, fields: Record<string, unknown> = {}) {
      const p = needProject(pid);
      const item = needIssue(p.id, xid);
      if (!item.inbox) throw new ApiError("Esa tarea ya no está en la bandeja.");
      if (Object.keys(fields).some((k) => !DECIDED.includes(k))) throw new ApiError("Eso se cambia con la tarea ya aceptada.");
      pm().accept(p.id, item.id, issueFields(p, fields));
      return issueDict(needIssue(p.id, item.id), new Date(), p.types);
    },

    projects_issue_update(pid: string, xid: string, fields: Record<string, unknown>) {
      const p = needProject(pid);
      const issue = needIssue(p.id, xid);
      const f = issueFields(p, fields);
      if (f.repeat && !(f.due ?? issue.due)) {
        throw new ApiError("Una tarea que se repite necesita una fecha de vencimiento.");
      }
      if (f.cycle && issue.card !== issue) {
        throw new ApiError("Una subtarea va en el ciclo de su tarea.");
      }
      const wait = (f.blocked_by as string[] | undefined)?.find((id) => pm().waitsFor(p.id, id, issue.id));
      if (wait) {
        throw new ApiError(wait === issue.id ? "Una tarea no puede esperarse a sí misma." : `${needIssue(p.id, wait).key} ya espera a ${issue.key}: se bloquearían entre ellas.`);
      }
      const parent = "parent" in f ? f.parent : undefined;
      delete f.parent;
      if ("extra" in f) {
        const merged = { ...(issue.extra || {}), ...f.extra };
        // A value that is put as null is taken away; the ones that are not sent stay.
        if (f.extra.fields) merged.fields = valuesOf({ ...parseValues(issue.extra?.fields), ...f.extra.fields });
        f.extra = merged;
      }
      const mgr = pm();
      mgr.updateIssue(p.id, issue.id, f);
      if (parent !== undefined && parent !== issue.parent) {
        mgr.reparent(p.id, issue.id, parent || null);
      }
      return issueDict(needIssue(p.id, issue.id), new Date(), p.types);
    },

    /** Everything is checked first: either it can be done in all of them or nothing changes. */
    projects_issues_update(pid: string, ids: string[], fields: Record<string, unknown>) {
      const p = needProject(pid);
      const chosen = needIssues(p.id, ids);
      const { add_labels, remove_labels, ...rest } = fields ?? {};
      const alien = Object.keys(rest).find((k) => !MANY.includes(k));
      if (alien) throw new ApiError("Eso se cambia tarea por tarea.");
      const labels = (raw: unknown): string[] => (Array.isArray(raw) ? raw.map((l) => listItem(l, 40)).filter(Boolean) : []);
      return changeMany(pm(), p.id, chosen, issueFields(p, rest), { add: labels(add_labels), remove: labels(remove_labels) });
    },

    projects_issues_delete(pid: string, ids: string[]) {
      const p = needProject(pid);
      const chosen = needIssues(p.id, ids);
      for (const id of chosen) pm().deleteIssue(p.id, id);
      return { changed: chosen.length };
    },

    projects_issue_move(pid: string, xid: string, status: string, index: number) {
      const p = needProject(pid);
      needIssue(p.id, xid);
      if (!p.columns.includes(status)) {
        throw new ApiError("Columna inválida.");
      }
      pm().move(p.id, String(xid), status, clampInt(index, 0, 10 ** 6, 0));
      return { ok: true };
    },

    projects_issue_delete(pid: string, xid: string) {
      const p = needProject(pid);
      needIssue(p.id, xid);
      pm().deleteIssue(p.id, String(xid));
      return { ok: true };
    },

    /** Mine and what nobody has; `all`, also what others do. */
    projects_my_work(all = false) {
      const mgr = pm();
      const today = new Date();
      for (const p of mgr.projects()) upToDate(p.id);
      return {
        groups: workOf(mgr, Boolean(all)).map(([name, rows]) => ({
          name,
          tasks: rows.map(([p, i]) => ({
            project: { id: p.id, name: p.name, icon: p.icon, colour: p.colour, done_column: p.done_column },
            ...issueDict(i, today, p.types),
            person: peopleOf(mgr, p.id).find((x) => x.id === i.assignee) ?? null,
            waits_for: i.blockers.filter((b) => !b.is_done).map((b) => b.key),
          })),
        })),
        shared: mgr.projects().some((p) => peopleOf(mgr, p.id).length > 0),
      };
    },

    /** The name of who uses this vault. */
    projects_me_save(name: string) {
      const clean = oneLine(name, 60);
      if (!clean) throw new ApiError("Escribe tu nombre.");
      return saveMe(pm(), clean);
    },

    projects_person_save(pid: string, fields: { id?: string; name: string; colour?: string }) {
      const p = needProject(pid);
      const name = oneLine(fields?.name, 60);
      const id = String(fields?.id ?? "");
      if (!name) throw new ApiError("Escribe el nombre de la persona.");
      if (id && !_PERSON_RE.test(id)) throw new ApiError("Persona inválida.");
      if (fields.colour && !_HEX_RE.test(fields.colour)) throw new ApiError("Color inválido.");
      const people = peopleOf(pm(), p.id);
      if (people.some((x) => x.id !== id && x.name.toLowerCase() === name.toLowerCase())) throw new ApiError(`Ya hay alguien que se llama «${name}» en el proyecto.`);
      return savePerson(pm(), p.id, { name, ...(id && { id }), ...(fields.colour && { colour: fields.colour }) });
    },

    projects_person_remove(pid: string, id: string) {
      const p = needProject(pid);
      if (!peopleOf(pm(), p.id).some((x) => x.id === id)) throw new ApiError("Esa persona ya no está en el proyecto.");
      removePerson(pm(), p.id, id);
      return { ok: true };
    },

    projects_issue_activity(pid: string, xid: string) {
      const p = needProject(pid);
      const issue = needIssue(p.id, xid);
      return { comments: commentsOf(pm(), p.id, issue.id), history: historyOf(pm(), p.id, issue.id) };
    },

    projects_comment_save(pid: string, xid: string, fields: { id?: string; text: string }) {
      const p = needProject(pid);
      const issue = needIssue(p.id, xid);
      const text = String(fields?.text ?? "").trim().slice(0, 20_000);
      if (!text) throw new ApiError("El comentario está vacío.");
      const id = fields.id ? needComment(p.id, issue.id, fields.id) : undefined;
      return saveComment(pm(), p.id, issue.id, { text, ...(id && { id }) });
    },

    projects_comment_delete(pid: string, xid: string, cid: string) {
      const p = needProject(pid);
      const issue = needIssue(p.id, xid);
      removeComment(pm(), p.id, issue.id, needComment(p.id, issue.id, cid));
      return { ok: true };
    },

    projects_notes_list(pid: string) {
      const root = notesRoot(pid);
      return listNotes(root);
    },

    projects_note_read(pid: string, rel: string) {
      const root = notesRoot(pid);
      const target = notesPath(root, rel, true);
      const stat = fs.statSync(target);
      if (!target.toLowerCase().endsWith(".md") || !stat.isFile()) {
        throw new ApiError("Solo notas .md.");
      }
      const raw = fs.readFileSync(target, "utf-8");
      return { path: rel, raw, modified: stat.mtimeMs / 1000 };
    },

    projects_note_write(pid: string, rel: string, raw: string) {
      const root = notesRoot(pid);
      const target = notesPath(root, rel, false);
      if (!target.toLowerCase().endsWith(".md")) {
        throw new ApiError("Solo notas .md.");
      }
      const data = String(raw ?? "");
      if (Buffer.byteLength(data, "utf-8") > MAX_NOTE_BYTES) {
        throw new ApiError("La nota es demasiado grande.");
      }
      writeText(target, data);
      const stat = fs.statSync(target);
      return { ok: true, modified: stat.mtimeMs / 1000 };
    },

    projects_note_create(pid: string, folder: string, name: string, is_folder = false) {
      const root = notesRoot(pid);
      const clean = String(name || "")
        .replace(/[\\/:*?"<>|\x00-\x1f]+/g, " ")
        .trim()
        .replace(/^\.+|\.+$/g, "")
        .slice(0, 120);
      if (!clean) {
        throw new ApiError("Falta el nombre.");
      }
      const base = folder ? notesPath(root, folder, true) : root;
      if (!fs.statSync(base).isDirectory()) {
        throw new ApiError("Carpeta inválida.");
      }
      const target = path.join(base, is_folder ? clean : `${clean}.md`);
      if (fs.existsSync(target)) {
        throw new ApiError("Ya existe uno con ese nombre.");
      }
      if (is_folder) {
        fs.mkdirSync(target, { recursive: true });
      } else {
        fs.writeFileSync(target, `# ${clean}\n\n`, "utf-8");
      }
      const relPosix = path.relative(root, target).split(path.sep).join("/");
      return { path: relPosix };
    },

    projects_note_delete(pid: string, rel: string) {
      const root = notesRoot(pid);
      const target = notesPath(root, rel, true);
      toTrash(app.root, target, `proyectos/${pid}/notas`);
      return { ok: true };
    },
  };
}
